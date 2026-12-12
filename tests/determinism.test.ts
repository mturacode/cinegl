import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { renderStills } from '../src/render/render.js';
import { Clip } from '../src/scene/schema.js';
import { arch, exampleText, sceneOf, tiny } from './fixtures.js';

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

// Real headless Chrome + WebGL. No mocks: if the browser cannot start, these fail.
describe('determinism (real browser)', () => {
  it('renders the same frame to identical bytes, in one page and across browser sessions', async () => {
    const scene = sceneOf(exampleText);
    // frame 300 is mid-typing; frame 30 is mid-enter transition; 300 again after moving the clock elsewhere
    const [a, b, a2] = await renderStills(scene, [300, 30, 300], { scale: 0.5 });
    const [fresh] = await renderStills(scene, [300], { scale: 0.5 });

    expect(a!.length).toBeGreaterThan(10_000); // a real image, not an empty canvas
    expect(sha(a!)).toBe(sha(a2!)); // scrubbing away and back gives the same pixels
    expect(sha(a!)).toBe(sha(fresh!)); // a new browser gives the same pixels
    expect(sha(a!)).not.toBe(sha(b!)); // and different frames actually differ
  });

  it('is deterministic for every clip type', async () => {
    const scene = tiny();
    const [x, y] = await renderStills(scene, [20, 20]);
    const [z] = await renderStills(scene, [20]);
    expect(sha(x!)).toBe(sha(y!));
    expect(sha(x!)).toBe(sha(z!));
  });

  it('covers every clip type between the tiny and architecture fixtures', () => {
    const used = new Set([...tiny().clips, ...arch().clips].map((c) => c.type));
    expect([...used].sort()).toEqual([...Clip.options.map((o) => o.shape.type.value)].sort());
  });

  it('renders flowing architecture particles identically: scrubbed, repeated and in a fresh browser', async () => {
    const scene = arch();
    // 45 and 52 are both after every edge has drawn, so only particle positions differ between them
    const [a, b, a2] = await renderStills(scene, [45, 52, 45]);
    const [fresh] = await renderStills(scene, [45]);
    expect(sha(a!)).toBe(sha(a2!));
    expect(sha(a!)).toBe(sha(fresh!));
    expect(sha(a!)).not.toBe(sha(b!));
  });
});
