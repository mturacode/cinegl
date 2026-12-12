import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { formatErrors, frameCount, parseScene } from '../src/scene/schema.js';

const skill = readFileSync(new URL('../skill/SKILL.md', import.meta.url), 'utf8');

describe('skill/SKILL.md', () => {
  it('has agent-skill front matter', () => {
    expect(skill).toMatch(/^---\nname: cinegl\ndescription: .+\n---\n/);
  });

  it('ships a full example that actually validates', () => {
    const blocks = [...skill.matchAll(/```yaml\n([\s\S]*?)```/g)].map((m) => m[1]!);
    expect(blocks).toHaveLength(1);
    const r = parseScene(blocks[0]!);
    if (!r.ok) throw new Error(formatErrors(r.errors));
    expect(frameCount(r.scene)).toBe(720);
  });
});
