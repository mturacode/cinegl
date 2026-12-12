import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { tinyText } from './fixtures.js';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const example = fileURLToPath(new URL('../examples/launch.cine.yaml', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'cinegl-cli-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const run = (...args: string[]) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', timeout: 120_000 });

describe('cinegl CLI (built dist/cli.js)', () => {
  it('validate: ok summary and exit 0', () => {
    const r = run('validate', example);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('1920x1080 @ 60fps, 12s, 720 frames, 3 clips');
  });

  it('validate: path-precise errors and exit 1', () => {
    const bad = join(dir, 'bad.cine.yaml');
    writeFileSync(bad, 'meta: { duration: -1 }\nclips: []\n');
    const r = run('validate', bad);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('meta.duration');
    expect(r.stderr).toContain('clips');
  });

  it('rejects unknown commands and a missing scene', () => {
    expect(run('explode', example).status).toBe(1);
    expect(run('render').stderr).toContain('missing scene file');
  });

  it('keyframes writes PNGs and prints their paths', () => {
    const scene = join(dir, 'tiny.cine.yaml');
    writeFileSync(scene, tinyText);
    const r = run('keyframes', scene, '--at', '0.2,0.8', '--scale', '0.5', '-o', join(dir, 'kf'));
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.trim().split('\n').map((l) => l.split('/').at(-1))).toEqual(['frame-00006.png', 'frame-00024.png']);
  });

  it('render writes a video and reports frames/s', () => {
    const scene = join(dir, 'tiny.cine.yaml');
    writeFileSync(scene, tinyText);
    const r = run('render', scene, '-o', join(dir, 'tiny.mp4'), '--scale', '0.5');
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toMatch(/320x180 @ 30fps, 30 frames in [\d.]+s \([\d.]+ frames\/s\)/);
  });
});
