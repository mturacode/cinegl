import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { ffmpegArgs, formatFromPath, renderStills, renderVideo, resolveAt, writeKeyframes } from '../src/render/render.js';
import { arch, exampleText, sceneOf, tiny } from './fixtures.js';

const dir = mkdtempSync(join(tmpdir(), 'cinegl-render-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function probe(file: string) {
  const out = execFileSync('ffprobe', [
    '-v', 'error', '-select_streams', 'v:0', '-count_frames',
    '-show_entries', 'stream=codec_name,width,height,r_frame_rate,nb_read_frames,pix_fmt',
    '-of', 'json', file,
  ]).toString();
  return JSON.parse(out).streams[0] as Record<string, string | number>;
}

describe('resolveAt', () => {
  const scene = sceneOf(exampleText); // 12s @ 60fps, 720 frames
  it('reads fractions of the duration and seconds', () => {
    expect(resolveAt(scene, ['0.1', '0.5', '2.5s', '0s'])).toEqual([72, 360, 150, 0]);
  });
  it('clamps to the last frame', () => {
    expect(resolveAt(scene, ['1', '99s'])).toEqual([719, 719]);
  });
  it('rejects garbage with a usable message', () => {
    expect(() => resolveAt(scene, ['half'])).toThrow(/fraction like 0.5 or seconds like 2.5s/);
    expect(() => resolveAt(scene, ['-1s'])).toThrow(/bad --at/);
  });
});

describe('ffmpeg arguments', () => {
  it('picks the format from the extension', () => {
    expect(formatFromPath('a/b.WEBM')).toBe('webm');
    expect(formatFromPath('a/b.mp4')).toBe('mp4');
    expect(formatFromPath('a/b')).toBe('mp4');
  });
  it('encodes H.264 yuv420p with BT.709 tags, mjpeg or png input', () => {
    const a = ffmpegArgs({ fps: 60, format: 'mp4', crf: 20, lossless: false, out: 'x.mp4' });
    expect(a.join(' ')).toContain('-c:v mjpeg -i -');
    expect(a.join(' ')).toContain('-c:v libx264');
    expect(a.join(' ')).toContain('format=yuv420p');
    expect(a.join(' ')).toContain('-colorspace bt709');
    expect(ffmpegArgs({ fps: 30, format: 'webm', crf: 30, lossless: true, out: 'x.webm' }).join(' ')).toMatch(/-c:v png -i - .*-c:v libvpx-vp9/);
  });
});

describe('renderVideo (real browser + ffmpeg)', () => {
  it('writes an mp4 with exactly one frame per scene frame', async () => {
    const out = join(dir, 'tiny.mp4');
    const seen: number[] = [];
    const r = await renderVideo(tiny(), { out, workers: 3, onProgress: (d) => seen.push(d) });
    expect(r.frames).toBe(30);
    expect(seen.at(-1)).toBe(30);
    expect(seen).toEqual([...seen].sort((x, y) => x - y)); // progress is monotonic: frames reach ffmpeg in order
    expect(r.renderFps).toBeGreaterThan(0);
    const s = probe(out);
    expect(s).toMatchObject({ codec_name: 'h264', width: 640, height: 360, pix_fmt: 'yuv420p', r_frame_rate: '30/1' });
    expect(Number(s.nb_read_frames)).toBe(30);
  });

  it('writes webm and honours --scale', async () => {
    const out = join(dir, 'tiny.webm');
    await renderVideo(tiny(), { out, scale: 0.5, to: 10 });
    expect(probe(out)).toMatchObject({ codec_name: 'vp9', width: 320, height: 180 });
    expect(Number(probe(out).nb_read_frames)).toBe(10);
  });

  it('4 parallel workers produce the same decoded frames as 1 worker (order and determinism end to end)', async () => {
    const one = join(dir, 'w1.mp4');
    const four = join(dir, 'w4.mp4');
    await renderVideo(tiny(), { out: one, workers: 1 });
    await renderVideo(tiny(), { out: four, workers: 4 });
    const md5s = (f: string) =>
      execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-f', 'framemd5', '-'])
        .toString()
        .split('\n')
        .filter((l) => l && !l.startsWith('#'))
        .map((l) => l.split(',').at(-1)!.trim());
    const a = md5s(one);
    expect(a).toHaveLength(30);
    expect(new Set(a).size).toBeGreaterThan(20); // frames really change over time
    expect(md5s(four)).toEqual(a);
  });
});

/** Decode a PNG to 8-bit grey with ffmpeg (already a hard dependency) and count pixels above `level`. */
function litPixels(png: Buffer, level: number): { lit: number; total: number } {
  const grey = execFileSync('ffmpeg', ['-v', 'error', '-f', 'png_pipe', '-i', 'pipe:0', '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'], {
    input: png,
    maxBuffer: 64 << 20,
  });
  let lit = 0;
  for (const v of grey) if (v > level) lit++;
  return { lit, total: grey.length };
}

describe('architecture clip (real browser)', () => {
  it('draws nothing before the first node and a lit diagram mid-clip', async () => {
    const [before, mid] = await renderStills(arch(), [0, 30]);
    const empty = litPixels(before!, 24);
    const full = litPixels(mid!, 24);
    expect(full.total).toBe(640 * 360);
    expect(empty.lit).toBe(0); // black background, nothing revealed yet
    // three cards, two edges and their glow: well over 2% of the frame, and not a blown-out white sheet
    expect(full.lit / full.total).toBeGreaterThan(0.02);
    expect(litPixels(mid!, 250).lit / full.total).toBeLessThan(0.05);
  });
});

describe('writeKeyframes', () => {
  it('writes one PNG per requested time', async () => {
    const files = await writeKeyframes(tiny(), ['0.1', '0.5', '0.9'], join(dir, 'kf'), { scale: 0.5 });
    expect(files.map((f) => f.split('/').at(-1))).toEqual(['frame-00003.png', 'frame-00015.png', 'frame-00027.png']);
    for (const f of files) {
      expect(existsSync(f)).toBe(true);
      expect(readFileSync(f).subarray(1, 4).toString()).toBe('PNG');
    }
  });
});
