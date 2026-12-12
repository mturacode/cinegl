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

  it('accepts an architecture clip and fills its defaults', () => {
    const r = parseScene(`meta: { duration: 4 }
clips:
  - type: architecture
    start: 0
    duration: 4
    nodes:
      - { id: agent, label: Agent }
      - { id: mcp, label: MCP server, sublabel: stdio, color: "#7ee787" }
    edges:
      - { from: agent, to: mcp, label: tools/call }
`);
    if (!r.ok) throw new Error(formatErrors(r.errors));
    const clip = r.scene.clips[0]!;
    if (clip.type !== 'architecture') throw new Error('type');
    expect(clip.layout).toBe('auto');
    expect(clip.edges).toEqual([{ from: 'agent', to: 'mcp', label: 'tools/call' }]);
    expect(clip.particles).toBe(3);
    expect(clip.nodes[1]!.at).toBeUndefined();
  });

  it('rejects an edge to an unknown node id at the edge line, listing the known ids', () => {
    const errs = errorsOf(`meta: { duration: 4 }
clips:
  - type: architecture
    start: 0
    duration: 4
    nodes:
      - { id: agent, label: Agent }
      - { id: mcp, label: MCP }
    edges:
      - { from: agent, to: mcp }
      - from: mcp
        to: chrome
`);
    expect(errs).toHaveLength(1);
    expect(errs[0]).toMatchObject({ path: 'clips[0].edges[1].to', line: 12 });
    expect(errs[0]!.message).toContain('unknown node id "chrome"');
    expect(errs[0]!.message).toContain('agent, mcp');
  });

  it('rejects a duplicate node id at the second declaration', () => {
    const errs = errorsOf(`meta: { duration: 4 }
clips:
  - type: architecture
    start: 0
    duration: 4
    nodes:
      - { id: a, label: A }
      - { id: b, label: B }
      - { id: a, label: Again }
`);
    expect(errs).toHaveLength(1);
    expect(errs[0]).toMatchObject({ path: 'clips[0].nodes[2].id', line: 9 });
    expect(errs[0]!.message).toContain('duplicate node id "a"');
  });

  it('rejects self-loops and manual layout without positions', () => {
    const errs = errorsOf(`meta: { duration: 4 }
clips:
  - type: architecture
    start: 0
    duration: 4
    layout: manual
    nodes:
      - { id: a, label: A, at: [0, 0, 0] }
      - { id: b, label: B }
    edges:
      - { from: a, to: a }
`);
    expect(errs.map((e) => e.path).sort()).toEqual(['clips[0].edges[0]', 'clips[0].nodes[1]']);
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
