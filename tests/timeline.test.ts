import { describe, expect, it } from 'vitest';
import { EASES, EASE_NAMES, ease } from '../src/scene/easing.js';
import {
  clipPose,
  clipTiming,
  cursorOn,
  diffTokens,
  drift,
  morphLayout,
  sampleCamera,
  tokenize,
  typingState,
} from '../src/scene/timeline.js';

const tr = (type: 'rise' | 'fade' | 'none', duration = 1) => ({ type, duration, ease: 'linear' as const });

describe('easing', () => {
  it('every ease maps 0→0 and 1→1', () => {
    for (const name of EASE_NAMES) {
      expect(ease(name, 0)).toBeCloseTo(0, 6);
      expect(ease(name, 1)).toBeCloseTo(1, 6);
    }
  });
  it('clamps input outside [0,1]', () => {
    expect(ease('easeOutCubic', -3)).toBe(0);
    expect(ease('easeOutCubic', 9)).toBe(1);
    expect(EASES.easeInOutCubic(0.5)).toBeCloseTo(0.5, 9);
  });
});

describe('sampleCamera', () => {
  const kfs = [
    { t: 0, position: [0, 0, 10] as [number, number, number], lookAt: [0, 0, 0] as [number, number, number], ease: 'linear' as const },
    { t: 2, position: [2, 0, 6] as [number, number, number], lookAt: [0, 1, 0] as [number, number, number], ease: 'linear' as const, fov: 50 },
  ];
  it('holds the ends and interpolates with the target keyframe ease', () => {
    expect(sampleCamera(kfs, -1, 35).position).toEqual([0, 0, 10]);
    expect(sampleCamera(kfs, 5, 35)).toEqual({ position: [2, 0, 6], lookAt: [0, 1, 0], fov: 50 });
    const mid = sampleCamera(kfs, 1, 35);
    expect(mid.position).toEqual([1, 0, 8]);
    expect(mid.lookAt).toEqual([0, 0.5, 0]);
    expect(mid.fov).toBe(42.5);
  });
});

describe('drift', () => {
  it('is pure, bounded and seed dependent', () => {
    expect(drift(1.234, 7, 0.05)).toEqual(drift(1.234, 7, 0.05));
    expect(drift(1.234, 7, 0.05)).not.toEqual(drift(1.234, 8, 0.05));
    for (let t = 0; t < 30; t += 0.37) for (const v of drift(t, 3, 0.05)) expect(Math.abs(v)).toBeLessThanOrEqual(0.05 + 1e-9);
    expect(drift(4, 1, 0)).toEqual([0, 0, 0]);
  });
});

describe('clip timing and pose', () => {
  const clip = { start: 1, duration: 4, enter: tr('rise', 1), exit: tr('fade', 1) };
  it('is hidden outside its window', () => {
    expect(clipTiming(clip, 0.99).visibility).toBe(0);
    expect(clipTiming(clip, 5).visibility).toBe(0);
  });
  it('ramps in, holds, ramps out', () => {
    expect(clipTiming(clip, 1.5).visibility).toBeCloseTo(0.5);
    expect(clipTiming(clip, 3).visibility).toBe(1);
    expect(clipTiming(clip, 4.5).visibility).toBeCloseTo(0.5);
  });
  it('uses the enter pose while entering and exit pose while leaving', () => {
    expect(clipPose(clip, 1.5)).toMatchObject({ alpha: 0.5, dy: -0.225 });
    expect(clipPose(clip, 4.5)).toMatchObject({ alpha: 0.5, dy: 0 });
  });
  it('exit "none" keeps the clip visible until its last frame', () => {
    const c = { start: 0, duration: 2, enter: tr('none', 0.7), exit: tr('none', 0.7) };
    expect(clipTiming(c, 1.99).visibility).toBe(1);
    expect(clipTiming(c, 0).visibility).toBe(1);
  });
});

describe('typing', () => {
  const lines = [
    { text: 'abcd', delay: 1, speed: 4, instant: false },
    { text: 'out', delay: 0.5, speed: 10, instant: true },
  ];
  it('types char by char after the delay, then shows instant lines whole', () => {
    expect(typingState(lines, 0.5).lines[0]!.visible).toBe(0);
    expect(typingState(lines, 0.5).cursorLine).toBe(-1);
    expect(typingState(lines, 1.5).lines[0]!.visible).toBe(2);
    expect(typingState(lines, 2.0).lines[0]).toMatchObject({ visible: 4, done: true });
    expect(typingState(lines, 2.4).lines[1]!.visible).toBe(0);
    const s = typingState(lines, 2.5);
    expect(s.lines[1]).toMatchObject({ visible: 3, done: true });
    expect(s.cursorLine).toBe(1);
  });
  it('counts code points, not UTF-16 units', () => {
    const s = typingState([{ text: '✓ ok 🚀', delay: 0, speed: 1, instant: false }], 100);
    expect(s.lines[0]!.total).toBe(6);
  });
  it('keeps the cursor solid while typing and blinks when idle', () => {
    expect(cursorOn(typingState(lines, 1.6), 1.6)).toBe(true);
    const idle = [0.1, 0.4, 0.7].map((t) => cursorOn(typingState(lines, 10 + t), 10 + t));
    expect(new Set(idle).size).toBe(2);
  });
});

describe('codeMorph', () => {
  const a = tokenize('const x = 1;\nreturn x;');
  const b = tokenize('const x = await load();\nreturn x;');
  it('tokenizes with kinds and positions', () => {
    expect(a.map((t) => t.text)).toEqual(['const', 'x', '=', '1', ';', 'return', 'x', ';']);
    expect(a[0]).toMatchObject({ kind: 'keyword', line: 0, col: 0 });
    expect(a[3]).toMatchObject({ kind: 'number', col: 10 });
    expect(a[5]).toMatchObject({ line: 1, col: 0 });
  });
  it('diffs tokens with an LCS', () => {
    const d = diffTokens(a, b);
    expect(d.kept.length).toBe(7);
    expect(d.removed.map((i) => a[i]!.text)).toEqual(['1']);
    expect(d.added.map((j) => b[j]!.text)).toEqual(['await', 'load', '(', ')']);
  });
  it('starts at the source layout and ends at the target layout', () => {
    const d = diffTokens(a, b);
    const start = morphLayout(a, b, d, 0).filter((g) => g.alpha > 0.001);
    const end = morphLayout(a, b, d, 1).filter((g) => g.alpha > 0.001);
    const key = (g: { text: string; line: number; col: number }) => `${g.text}@${g.line}:${g.col}`;
    expect(start.map(key).sort()).toEqual(a.map(key).sort());
    expect(end.map(key).sort()).toEqual(b.map(key).sort());
  });
});
