import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { formatErrors, frameCount, parseScene } from '../src/scene/schema.js';

const example = readFileSync(new URL('../examples/launch.cine.yaml', import.meta.url), 'utf8');

function errorsOf(text: string) {
  const r = parseScene(text);
  if (r.ok) throw new Error('expected errors');
  return r.errors;
}

describe('parseScene', () => {
  it('accepts the launch example and fills defaults', () => {
    const r = parseScene(example);
    if (!r.ok) throw new Error(formatErrors(r.errors));
    expect(frameCount(r.scene)).toBe(720);
    expect(r.scene.clips.map((c) => c.type)).toEqual(['terminal3d', 'title', 'badge']);
    const term = r.scene.clips[0]!;
    if (term.type !== 'terminal3d') throw new Error('type');
    expect(term.theme.accent).toBe('#a78bfa');
    expect(term.lines[0]!.prompt).toBe(true);
    expect(term.lines[1]!.speed).toBe(26);
  });

  it('reports a wrong value type at its exact path and line', () => {
    const errs = errorsOf(`meta: { duration: 4 }
clips:
  - type: terminal3d
    start: 0
    duration: 3
    lines:
      - text: hi
      - text: there
        speed: fast
`);
    expect(errs).toHaveLength(1);
    expect(errs[0]!.path).toBe('clips[0].lines[1].speed');
    expect(errs[0]!.line).toBe(9);
  });

  it('reports an unknown clip type under the clip path', () => {
    const errs = errorsOf(`meta: { duration: 4 }
clips:
  - { type: title, start: 0, duration: 2, text: Hello }
  - { type: hologram, start: 0, duration: 2 }
`);
    expect(errs[0]!.path).toMatch(/^clips\[1\](\.type)?$/);
    expect(errs[0]!.line).toBe(4);
  });

  it('reports a clip running past meta.duration with the fix', () => {
    const errs = errorsOf(`meta: { duration: 5 }
clips:
  - type: title
    start: 3
    duration: 4
    text: Late
`);
    expect(errs[0]).toMatchObject({ path: 'clips[0].duration', line: 5 });
    expect(errs[0]!.message).toContain('shorten to 2');
  });

  it('rejects unknown keys and bad colors so typos never pass silently', () => {
    const errs = errorsOf(`meta: { duration: 5 }
clips:
  - { type: title, start: 0, duration: 2, text: Hi, colour: "#fff" }
  - { type: title, start: 0, duration: 2, text: Hi, color: red }
`);
    const paths = errs.map((e) => e.path);
    expect(paths).toContain('clips[0]');
    expect(paths).toContain('clips[1].color');
  });

  it('reports YAML syntax errors with a line number', () => {
    const errs = errorsOf('meta: { duration: 5\nclips: [\n');
    expect(errs[0]!.path).toBe('(yaml)');
    expect(errs[0]!.line).toBeGreaterThan(0);
  });

  it('requires camera keyframes in increasing time order', () => {
    const errs = errorsOf(`meta: { duration: 5 }
camera:
  keyframes:
    - { t: 2, position: [0, 0, 10] }
    - { t: 1, position: [0, 0, 8] }
clips:
  - { type: title, start: 0, duration: 2, text: Hi }
`);
    expect(errs[0]).toMatchObject({ path: 'camera.keyframes[1].t', line: 5 });
  });
});
