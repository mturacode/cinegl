import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { formatErrors, frameCount, parseScene } from '../src/scene/schema.js';

const skill = readFileSync(new URL('../skill/SKILL.md', import.meta.url), 'utf8');

describe('skill/SKILL.md', () => {
  it('has agent-skill front matter', () => {
    expect(skill).toMatch(/^---\nname: cinegl\ndescription: .+\n---\n/);
  });

  it('ships examples that actually validate: the 12 s launch video and the 8 s architecture diagram', () => {
    const blocks = [...skill.matchAll(/```yaml\n([\s\S]*?)```/g)].map((m) => m[1]!);
    expect(blocks).toHaveLength(2);
    const frames = blocks.map((b) => {
      const r = parseScene(b);
      if (!r.ok) throw new Error(formatErrors(r.errors));
      return [frameCount(r.scene), r.scene.clips.map((c) => c.type).join(',')];
    });
    expect(frames[0]![0]).toBe(720);
    expect(frames[1]).toEqual([480, 'architecture']);
  });
});
