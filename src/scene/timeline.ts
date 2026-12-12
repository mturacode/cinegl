import { clamp01, ease, lerp } from './easing.js';
import type { CameraKeyframeSpec, ClipSpec, TerminalLineSpec, TransitionSpec } from './schema.js';

export type Vec3 = [number, number, number];

export interface CameraState {
  position: Vec3;
  lookAt: Vec3;
  fov: number;
}

export function lerpVec3(a: readonly number[], b: readonly number[], t: number): Vec3 {
  return [lerp(a[0]!, b[0]!, t), lerp(a[1]!, b[1]!, t), lerp(a[2]!, b[2]!, t)];
}

export function sampleCamera(keyframes: readonly CameraKeyframeSpec[], t: number, defaultFov: number): CameraState {
  const first = keyframes[0]!;
  const last = keyframes[keyframes.length - 1]!;
  const fovOf = (k: CameraKeyframeSpec) => k.fov ?? defaultFov;
  if (t <= first.t) return { position: [...first.position], lookAt: [...first.lookAt], fov: fovOf(first) };
  if (t >= last.t) return { position: [...last.position], lookAt: [...last.lookAt], fov: fovOf(last) };
  let i = 0;
  while (i < keyframes.length - 2 && keyframes[i + 1]!.t <= t) i++;
  const a = keyframes[i]!;
  const b = keyframes[i + 1]!;
  const p = ease(b.ease, (t - a.t) / (b.t - a.t));
  return { position: lerpVec3(a.position, b.position, p), lookAt: lerpVec3(a.lookAt, b.lookAt, p), fov: lerp(fovOf(a), fovOf(b), p) };
}

/** Smooth, seeded, bounded wobble: sum of sines with seed-derived phases. Pure in (t, seed). */
export function drift(t: number, seed: number, amount: number): Vec3 {
  if (amount === 0) return [0, 0, 0];
  const ph = (k: number) => fract(Math.sin((seed + 1) * 12.9898 + k * 78.233) * 43758.5453) * Math.PI * 2;
  const s = (f1: number, f2: number, k: number) => 0.6 * Math.sin(t * f1 + ph(k)) + 0.4 * Math.sin(t * f2 + ph(k + 7));
  return [s(0.31, 0.53, 1) * amount, s(0.27, 0.61, 2) * amount * 0.6, s(0.19, 0.43, 3) * amount * 0.8];
}

export function fract(x: number): number {
  return x - Math.floor(x);
}

export interface ClipTiming {
  /** seconds since the clip started (may be negative or past duration) */
  local: number;
  active: boolean;
  /** 0 = hidden, 1 = fully shown; combines enter and exit */
  visibility: number;
  enter: number;
  exit: number;
}

export function clipTiming(clip: Pick<ClipSpec, 'start' | 'duration' | 'enter' | 'exit'>, t: number): ClipTiming {
  const local = t - clip.start;
  const active = local >= 0 && local < clip.duration;
  const enter = progress(clip.enter, local);
  const exitDur = clip.exit.type === 'none' ? 0 : clip.exit.duration;
  const exit = progress(clip.exit, local - (clip.duration - exitDur));
  return { local, active, enter, exit, visibility: active ? Math.min(enter, 1 - exit) : 0 };
}

function progress(tr: TransitionSpec, local: number): number {
  if (tr.type === 'none' || tr.duration === 0) return local >= 0 ? 1 : 0;
  return ease(tr.ease, local / tr.duration);
}

export interface TransitionPose {
  alpha: number;
  dx: number;
  dy: number;
  scale: number;
}

/** Pose for a transition of `type` at visibility v (0 hidden, 1 shown). Offsets in world units. */
export function transitionPose(type: TransitionSpec['type'], v: number): TransitionPose {
  const h = 1 - v;
  switch (type) {
    case 'none':
      return { alpha: v > 0 ? 1 : 0, dx: 0, dy: 0, scale: 1 };
    case 'fade':
      return { alpha: v, dx: 0, dy: 0, scale: 1 };
    case 'rise':
      return { alpha: v, dx: 0, dy: -0.45 * h, scale: 1 };
    case 'drop':
      return { alpha: v, dx: 0, dy: 0.45 * h, scale: 1 };
    case 'scale':
      return { alpha: v, dx: 0, dy: 0, scale: 0.88 + 0.12 * v };
    case 'slide-left':
      return { alpha: v, dx: 0.9 * h, dy: 0, scale: 1 };
    case 'slide-right':
      return { alpha: v, dx: -0.9 * h, dy: 0, scale: 1 };
  }
}

/** While entering use the enter transition's pose, while exiting the exit one's. */
export function clipPose(clip: Pick<ClipSpec, 'start' | 'duration' | 'enter' | 'exit'>, t: number): TransitionPose & ClipTiming {
  const timing = clipTiming(clip, t);
  if (!timing.active) return { ...timing, alpha: 0, dx: 0, dy: 0, scale: 1 };
  const exiting = timing.exit > 0;
  const pose = exiting ? transitionPose(clip.exit.type, 1 - timing.exit) : transitionPose(clip.enter.type, timing.enter);
  return { ...timing, ...pose };
}

export interface TypedLine {
  /** code points visible */
  visible: number;
  total: number;
  started: boolean;
  done: boolean;
  start: number;
  end: number;
}

export interface TypingState {
  lines: TypedLine[];
  /** index of the line the cursor sits on, -1 before anything starts */
  cursorLine: number;
  /** seconds since the last character appeared (Infinity if none) */
  sinceLastChar: number;
}

export function typingSchedule(lines: readonly Pick<TerminalLineSpec, 'text' | 'delay' | 'speed' | 'instant'>[]): { start: number; end: number; total: number }[] {
  let cursor = 0;
  return lines.map((l) => {
    const total = Array.from(l.text).length;
    const start = cursor + l.delay;
    const end = l.instant ? start : start + total / l.speed;
    cursor = end;
    return { start, end, total };
  });
}

export function typingState(lines: readonly Pick<TerminalLineSpec, 'text' | 'delay' | 'speed' | 'instant'>[], local: number): TypingState {
  const schedule = typingSchedule(lines);
  let cursorLine = -1;
  let lastCharAt = -Infinity;
  const out = schedule.map((s, i) => {
    const line = lines[i]!;
    const started = local >= s.start;
    let visible = 0;
    if (started) {
      visible = line.instant ? s.total : Math.min(s.total, Math.floor((local - s.start) * line.speed + 1e-9));
      cursorLine = i;
      const charTime = line.instant ? s.start : s.start + visible / line.speed;
      if (visible > 0 || line.instant) lastCharAt = Math.max(lastCharAt, Math.min(charTime, local));
    }
    return { visible, total: s.total, started, done: started && visible >= s.total, start: s.start, end: s.end };
  });
  return { lines: out, cursorLine, sinceLastChar: local - lastCharAt };
}

/** Classic terminal blink, but solid while characters are arriving. */
export function cursorOn(state: TypingState, local: number): boolean {
  if (state.sinceLastChar < 0.45) return true;
  return Math.floor(local * 1.9) % 2 === 0;
}

// ---------- codeMorph ----------

export type TokenKind = 'ws' | 'keyword' | 'ident' | 'number' | 'string' | 'comment' | 'punct' | 'type';

export interface Token {
  text: string;
  kind: TokenKind;
  line: number;
  col: number;
}

const KEYWORDS = new Set(
  'const let var function return if else for while do switch case break continue new class extends import export from default async await yield try catch finally throw typeof instanceof in of interface type enum implements public private protected readonly static def fn pub use mod struct impl match let mut self true false null undefined None True False nil'.split(
    ' ',
  ),
);

const TOKEN_RE = /(\s+)|(\/\/[^\n]*|#[^\n]*)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`[^`]*`)|(\d+(?:\.\d+)?)|([A-Za-z_$][\w$]*)|(.)/gu;

export function tokenize(code: string): Token[] {
  const out: Token[] = [];
  let line = 0;
  let col = 0;
  for (const m of code.matchAll(TOKEN_RE)) {
    const text = m[0];
    let kind: TokenKind;
    if (m[1]) kind = 'ws';
    else if (m[2]) kind = 'comment';
    else if (m[3]) kind = 'string';
    else if (m[4]) kind = 'number';
    else if (m[5]) kind = KEYWORDS.has(text) ? 'keyword' : /^[A-Z]/.test(text) ? 'type' : 'ident';
    else kind = 'punct';
    if (kind !== 'ws') out.push({ text, kind, line, col });
    for (const ch of text) {
      if (ch === '\n') {
        line++;
        col = 0;
      } else col++;
    }
  }
  return out;
}

export interface TokenDiff {
  /** pairs [fromIndex, toIndex] of tokens kept across the morph */
  kept: [number, number][];
  removed: number[];
  added: number[];
}

/** LCS over token text; deterministic tie-breaking. */
export function diffTokens(a: readonly Token[], b: readonly Token[]): TokenDiff {
  const n = a.length;
  const m = b.length;
  const dp: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i]![j] = a[i]!.text === b[j]!.text ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }
  const kept: [number, number][] = [];
  const removed: number[] = [];
  const added: number[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i]!.text === b[j]!.text) {
      kept.push([i, j]);
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) removed.push(i++);
    else added.push(j++);
  }
  while (i < n) removed.push(i++);
  while (j < m) added.push(j++);
  return { kept, removed, added };
}

export interface MorphGlyph {
  text: string;
  kind: TokenKind;
  line: number;
  col: number;
  alpha: number;
}

/** Layout of the morph at progress p in [0,1]: kept tokens glide, removed fade out first, added fade in last. */
export function morphLayout(a: readonly Token[], b: readonly Token[], diff: TokenDiff, p: number): MorphGlyph[] {
  const q = clamp01(p);
  const glide = ease('easeInOutCubic', clamp01((q - 0.15) / 0.7));
  const out: MorphGlyph[] = [];
  for (const i of diff.removed) {
    const t = a[i]!;
    out.push({ text: t.text, kind: t.kind, line: t.line, col: t.col - 0.6 * ease('easeInCubic', clamp01(q / 0.4)), alpha: 1 - clamp01(q / 0.35) });
  }
  for (const [i, j] of diff.kept) {
    const s = a[i]!;
    const d = b[j]!;
    out.push({ text: d.text, kind: d.kind, line: lerp(s.line, d.line, glide), col: lerp(s.col, d.col, glide), alpha: 1 });
  }
  for (const j of diff.added) {
    const t = b[j]!;
    const f = clamp01((q - 0.6) / 0.4);
    out.push({ text: t.text, kind: t.kind, line: t.line, col: t.col + 0.6 * (1 - ease('easeOutCubic', f)), alpha: f });
  }
  return out;
}
