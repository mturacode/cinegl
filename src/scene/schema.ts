import { z } from 'zod';
import { isMap, isScalar, isSeq, LineCounter, parseDocument, type Node as YamlNode } from 'yaml';
import { EASE_NAMES } from './easing.js';

const Vec2 = z.tuple([z.number(), z.number()]);
const Vec3 = z.tuple([z.number(), z.number(), z.number()]);
const Color = z
  .string()
  .regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/, 'Expected a hex color like "#0b1020" or "#ffffffcc"');
const Ease = z.enum(EASE_NAMES);

export const TRANSITION_TYPES = ['none', 'fade', 'rise', 'drop', 'scale', 'slide-left', 'slide-right'] as const;
const TransitionType = z.enum(TRANSITION_TYPES);

const TransitionObject = z.strictObject({
  type: TransitionType.default('rise'),
  duration: z.number().min(0).max(10).default(0.7),
  ease: Ease.default('easeOutCubic'),
});

const Transition = z
  .union([TransitionType, TransitionObject])
  .transform((v) => (typeof v === 'string' ? { type: v, duration: 0.7, ease: 'easeOutCubic' as const } : v));

const clipBase = {
  start: z.number().min(0),
  duration: z.number().positive(),
  position: Vec3.default([0, 0, 0]),
  rotation: Vec3.default([0, 0, 0]).describe('Euler degrees [x, y, z]'),
  scale: z.number().positive().default(1),
  opacity: z.number().min(0).max(1).default(1),
  enter: Transition.default({ type: 'rise', duration: 0.7, ease: 'easeOutCubic' }),
  exit: Transition.default({ type: 'fade', duration: 0.5, ease: 'easeInOutCubic' }),
};

const TerminalLine = z.strictObject({
  text: z.string(),
  prompt: z.boolean().default(false),
  delay: z.number().min(0).default(0.25),
  speed: z.number().positive().default(26).describe('characters per second'),
  instant: z.boolean().default(false),
  color: Color.optional(),
});

const TerminalTheme = z.strictObject({
  background: Color.default('#0b0f17bf'),
  foreground: Color.default('#e6edf3'),
  dim: Color.default('#7d8590'),
  accent: Color.default('#a78bfa'),
  success: Color.default('#7ee787'),
});

const Terminal3D = z.strictObject({
  type: z.literal('terminal3d'),
  ...clipBase,
  title: z.string().default('zsh'),
  size: Vec2.default([6.4, 3.8]),
  fontSize: z.number().positive().default(0.2),
  prompt: z.string().default('❯'),
  cursor: z.boolean().default(true),
  glow: z.number().min(0).max(4).default(1),
  theme: TerminalTheme.default(TerminalTheme.parse({})),
  lines: z.array(TerminalLine).min(1),
});

const Title = z.strictObject({
  type: z.literal('title'),
  ...clipBase,
  text: z.string().min(1),
  subtitle: z.string().optional(),
  size: z.number().positive().default(0.85).describe('cap height in world units'),
  subtitleSize: z.number().positive().default(0.26),
  weight: z.number().min(100).max(900).default(680),
  color: Color.default('#f5f7fb'),
  gradient: z.tuple([Color, Color]).optional(),
  subtitleColor: Color.default('#9aa4b2'),
  align: z.enum(['center', 'left']).default('center'),
  stagger: z.number().min(0).max(0.3).default(0.035).describe('seconds between characters on enter'),
  glow: z.number().min(0).max(1).default(0.35),
});

const CodeMorph = z.strictObject({
  type: z.literal('codeMorph'),
  ...clipBase,
  title: z.string().optional(),
  from: z.string().min(1),
  to: z.string().min(1),
  morphAt: z.number().min(0).default(1.2).describe('seconds after clip start'),
  morphDuration: z.number().positive().default(1.4),
  size: Vec2.default([6.4, 3.8]),
  fontSize: z.number().positive().default(0.2),
  panel: z.boolean().default(true),
});

const Badge = z.strictObject({
  type: z.literal('badge'),
  ...clipBase,
  text: z.string().min(1),
  icon: z.string().optional(),
  size: z.number().positive().default(0.22),
  color: Color.default('#e6edf3'),
  accent: Color.default('#a78bfa'),
});

const ArchNode = z.strictObject({
  id: z.string().min(1),
  label: z.string().min(1),
  sublabel: z.string().optional(),
  at: Vec3.optional().describe('clip-local position; omit to let the auto layout place the node'),
  color: Color.optional(),
});

const ArchEdge = z.strictObject({
  from: z.string().min(1),
  to: z.string().min(1),
  label: z.string().optional(),
});

const Architecture = z.strictObject({
  type: z.literal('architecture'),
  ...clipBase,
  nodes: z.array(ArchNode).min(1).max(32),
  edges: z.array(ArchEdge).max(64).default([]),
  layout: z.enum(['auto', 'manual']).default('auto'),
  gap: Vec2.default([0.8, 0.5]).describe('space between cards in the auto layout [x, y]'),
  labelSize: z.number().positive().default(0.2),
  accent: Color.default('#a78bfa'),
  card: Color.default('#0b0f17bf'),
  revealAt: z.number().min(0).default(0.3).describe('seconds after clip start when the first node appears'),
  edgeDuration: z.number().positive().max(5).default(0.6),
  particles: z.number().int().min(0).max(12).default(3).describe('particles flowing along each edge'),
  flowSpeed: z.number().min(0).max(10).default(1.4).describe('particle speed in world units per second'),
  glow: z.number().min(0).max(2).default(1),
});

export const Clip = z.discriminatedUnion('type', [Terminal3D, Title, CodeMorph, Badge, Architecture]);

const CameraKeyframe = z.strictObject({
  t: z.number().min(0),
  position: Vec3,
  lookAt: Vec3.default([0, 0, 0]),
  fov: z.number().min(5).max(120).optional(),
  ease: Ease.default('easeInOutCubic'),
});

const Meta = z.strictObject({
  width: z.number().int().min(16).max(7680).default(1920),
  height: z.number().int().min(16).max(4320).default(1080),
  fps: z.number().int().min(1).max(120).default(60),
  duration: z.number().positive().max(600),
  seed: z.number().int().default(1),
});

const Background = z.strictObject({
  base: Color.default('#05060a'),
  colors: z.array(Color).min(1).max(6).default(['#1d1b4b', '#3a1f6e', '#0c4a6e', '#5b1f4a']),
  speed: z.number().min(0).max(4).default(0.12),
  intensity: z.number().min(0).max(2).default(0.75),
  grain: z.number().min(0).max(1).default(0.045),
  vignette: z.number().min(0).max(1).default(0.55),
  particles: z.number().int().min(0).max(4000).default(140),
});

const Camera = z.strictObject({
  fov: z.number().min(5).max(120).default(35),
  drift: z.number().min(0).max(1).default(0.04),
  keyframes: z.array(CameraKeyframe).min(1),
});

const Bloom = z.strictObject({
  strength: z.number().min(0).max(3).default(0.7),
  radius: z.number().min(0).max(1).default(0.55),
  threshold: z.number().min(0).max(4).default(0.95),
});

export const SceneSchema = z
  .strictObject({
    meta: Meta,
    background: Background.default(Background.parse({})),
    camera: Camera.default({ fov: 35, drift: 0.04, keyframes: [{ t: 0, position: [0, 0, 11], lookAt: [0, 0, 0], ease: 'easeInOutCubic' }] }),
    bloom: z.union([Bloom, z.literal(false)]).default(Bloom.parse({})),
    clips: z.array(Clip).min(1),
  })
  .superRefine((scene, ctx) => {
    const dur = scene.meta.duration;
    scene.clips.forEach((clip, i) => {
      if (clip.start >= dur) {
        ctx.addIssue({ code: 'custom', path: ['clips', i, 'start'], message: `starts at ${clip.start}s but meta.duration is ${dur}s` });
      } else if (clip.start + clip.duration > dur + 1e-6) {
        ctx.addIssue({
          code: 'custom',
          path: ['clips', i, 'duration'],
          message: `clip ends at ${round(clip.start + clip.duration)}s, past meta.duration ${dur}s; shorten to ${round(dur - clip.start)}`,
        });
      }
      if (clip.enter.duration + clip.exit.duration > clip.duration + 1e-6) {
        ctx.addIssue({ code: 'custom', path: ['clips', i, 'enter'], message: 'enter.duration + exit.duration is longer than the clip itself' });
      }
      if (clip.type === 'architecture') checkGraph(clip, i, ctx);
    });
    let prev = -Infinity;
    scene.camera.keyframes.forEach((kf, i) => {
      if (kf.t <= prev) ctx.addIssue({ code: 'custom', path: ['camera', 'keyframes', i, 't'], message: 'keyframe times must strictly increase' });
      if (kf.t > dur) ctx.addIssue({ code: 'custom', path: ['camera', 'keyframes', i, 't'], message: `t=${kf.t} is past meta.duration ${dur}` });
      prev = kf.t;
    });
  });

type ArchitectureOut = z.output<typeof Architecture>;

/** Edges must name declared nodes, ids must be unique, manual layout needs every position. */
function checkGraph(clip: ArchitectureOut, i: number, ctx: z.RefinementCtx): void {
  const first = new Map<string, number>();
  clip.nodes.forEach((n, k) => {
    const prev = first.get(n.id);
    if (prev !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['clips', i, 'nodes', k, 'id'], message: `duplicate node id "${n.id}" (already used by nodes[${prev}])` });
    } else first.set(n.id, k);
    if (clip.layout === 'manual' && !n.at) {
      ctx.addIssue({ code: 'custom', path: ['clips', i, 'nodes', k], message: 'layout: manual needs `at: [x, y, z]` on every node' });
    }
  });
  const known = [...first.keys()].join(', ');
  clip.edges.forEach((e, k) => {
    for (const end of ['from', 'to'] as const) {
      if (!first.has(e[end])) {
        ctx.addIssue({ code: 'custom', path: ['clips', i, 'edges', k, end], message: `unknown node id "${e[end]}"; known ids: ${known}` });
      }
    }
    if (e.from === e.to) ctx.addIssue({ code: 'custom', path: ['clips', i, 'edges', k], message: 'an edge cannot connect a node to itself' });
  });
}

export type Scene = z.output<typeof SceneSchema>;
export type ClipSpec = z.output<typeof Clip>;
export type TerminalClip = Extract<ClipSpec, { type: 'terminal3d' }>;
export type TitleClip = Extract<ClipSpec, { type: 'title' }>;
export type CodeMorphClip = Extract<ClipSpec, { type: 'codeMorph' }>;
export type BadgeClip = Extract<ClipSpec, { type: 'badge' }>;
export type ArchitectureClip = Extract<ClipSpec, { type: 'architecture' }>;
export type ArchNodeSpec = ArchitectureClip['nodes'][number];
export type ArchEdgeSpec = ArchitectureClip['edges'][number];
export type TerminalLineSpec = TerminalClip['lines'][number];
export type CameraKeyframeSpec = Scene['camera']['keyframes'][number];
export type TransitionSpec = TerminalClip['enter'];

export interface SceneError {
  path: string;
  line?: number;
  message: string;
}

export type ParseResult = { ok: true; scene: Scene } | { ok: false; errors: SceneError[] };

export function formatPath(path: readonly PropertyKey[]): string {
  let out = '';
  for (const seg of path) {
    if (typeof seg === 'number') out += `[${seg}]`;
    else out += out ? `.${String(seg)}` : String(seg);
  }
  return out || '(root)';
}

export function validateScene(input: unknown): ParseResult {
  const r = SceneSchema.safeParse(input);
  if (r.success) return { ok: true, scene: r.data };
  return { ok: false, errors: r.error.issues.map((i) => ({ path: formatPath(i.path), message: i.message })) };
}

export function parseScene(text: string): ParseResult {
  const lineCounter = new LineCounter();
  const doc = parseDocument(text, { lineCounter, prettyErrors: false });
  if (doc.errors.length > 0) {
    return {
      ok: false,
      errors: doc.errors.map((e) => ({
        path: '(yaml)',
        line: lineCounter.linePos(e.pos[0]).line,
        message: e.message.split('\n')[0] ?? e.message,
      })),
    };
  }
  const r = SceneSchema.safeParse(doc.toJS());
  if (r.success) return { ok: true, scene: r.data };
  return {
    ok: false,
    errors: r.error.issues.map((issue) => {
      const line = lineOf(doc.contents, issue.path, lineCounter);
      return { path: formatPath(issue.path), ...(line !== undefined ? { line } : {}), message: issue.message };
    }),
  };
}

function lineOf(root: unknown, path: readonly PropertyKey[], lc: LineCounter): number | undefined {
  let node = root as YamlNode | null | undefined;
  let best: number | undefined = rangeLine(node, lc);
  for (const seg of path) {
    let next: unknown;
    if (isMap(node)) {
      const pair = node.items.find((p) => isScalar(p.key) && p.key.value === seg);
      if (!pair) break;
      const keyLine = rangeLine(pair.key as YamlNode, lc);
      if (keyLine !== undefined) best = keyLine;
      next = pair.value;
    } else if (isSeq(node) && typeof seg === 'number') {
      next = node.items[seg];
    } else break;
    const l = rangeLine(next as YamlNode, lc);
    if (l !== undefined) best = l;
    node = next as YamlNode;
  }
  return best;
}

function rangeLine(node: YamlNode | null | undefined, lc: LineCounter): number | undefined {
  const start = node && 'range' in node ? node.range?.[0] : undefined;
  return start === undefined ? undefined : lc.linePos(start).line;
}

export function formatErrors(errors: SceneError[]): string {
  return errors.map((e) => `${e.line !== undefined ? `line ${e.line}: ` : ''}${e.path}: ${e.message}`).join('\n');
}

export function frameCount(scene: Scene): number {
  return Math.round(scene.meta.duration * scene.meta.fps);
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}
