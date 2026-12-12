import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { Page } from 'playwright-core';
import { frameCount, type Scene } from '../scene/schema.js';
import { startStaticServer } from '../server/static.js';
import { launchBrowser, openScene } from './browser.js';

export type VideoFormat = 'mp4' | 'webm';

export interface RenderOptions {
  out: string;
  scale?: number;
  format?: VideoFormat;
  /** browser pages rendering in parallel; frame n goes to worker n % workers */
  workers?: number;
  /** H.264 CRF (mp4) or VP9 CRF (webm) */
  crf?: number;
  /** capture frames as PNG instead of JPEG q0.95 (about 5x slower capture) */
  lossless?: boolean;
  /** render only [from, to) */
  from?: number;
  to?: number;
  onProgress?: (done: number, total: number) => void;
}

export interface RenderResult {
  out: string;
  frames: number;
  width: number;
  height: number;
  fps: number;
  seconds: number;
  /** frames rendered per wall-clock second */
  renderFps: number;
}

export function formatFromPath(path: string): VideoFormat {
  return path.toLowerCase().endsWith('.webm') ? 'webm' : 'mp4';
}

export function ffmpegArgs(o: { fps: number; format: VideoFormat; crf: number; lossless: boolean; out: string }): string[] {
  const input = ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(o.fps), '-c:v', o.lossless ? 'png' : 'mjpeg', '-i', '-'];
  // canvas pixels are sRGB; encode with an explicit BT.709 matrix and tag it so players don't shift colours
  const color = ['-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'];
  if (o.format === 'webm') {
    return [...input, ...color, '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', String(o.crf), '-row-mt', '1', '-deadline', 'good', '-cpu-used', '2', '-r', String(o.fps), o.out];
  }
  return [...input, ...color, '-c:v', 'libx264', '-preset', 'medium', '-crf', String(o.crf), '-tune', 'film', '-r', String(o.fps), '-movflags', '+faststart', o.out];
}

async function captureFrame(page: Page, n: number, lossless: boolean): Promise<Buffer> {
  const url = await page.evaluate(
    ([frame, png]) => window.__cinegl!.capture(frame, png ? 'image/png' : 'image/jpeg', png ? undefined : 0.95),
    [n, lossless] as const,
  );
  return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
}

export async function renderVideo(scene: Scene, opts: RenderOptions): Promise<RenderResult> {
  const scale = opts.scale ?? 1;
  const format = opts.format ?? formatFromPath(opts.out);
  const lossless = opts.lossless ?? false;
  const crf = opts.crf ?? (format === 'webm' ? 30 : 20);
  const total = frameCount(scene);
  const from = Math.max(0, opts.from ?? 0);
  const to = Math.min(total, opts.to ?? total);
  const count = to - from;
  if (count <= 0) throw new Error(`empty frame range [${from}, ${to})`);
  const workers = Math.max(1, Math.min(opts.workers ?? 4, count));
  const out = resolve(opts.out);
  mkdirSync(dirname(out), { recursive: true });

  const server = await startStaticServer();
  const browser = await launchBrowser();
  const started = Date.now();
  try {
    const pages = await Promise.all(Array.from({ length: workers }, () => openScene(browser, server.url, scene, scale)));
    const { width, height } = await pages[0]!.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));

    const ff = spawn('ffmpeg', ffmpegArgs({ fps: scene.meta.fps, format, crf, lossless, out }), { stdio: ['pipe', 'ignore', 'pipe'] });
    let ffErr = '';
    ff.stderr.on('data', (d: Buffer) => (ffErr += d.toString()));
    const ffDone = new Promise<void>((ok, fail) => {
      ff.on('error', (e) => fail(new Error(`could not start ffmpeg (is it on PATH?): ${e.message}`)));
      ff.on('close', (code) => (code === 0 ? ok() : fail(new Error(`ffmpeg exited ${code}: ${ffErr.trim()}`))));
    });
    // surfaced by the await below; this only stops an early ffmpeg failure from being "unhandled"
    ffDone.catch(() => undefined);
    ff.stdin.on('error', () => undefined);

    // Workers render ahead into a reorder buffer; frames go to ffmpeg strictly in order.
    const pending = new Map<number, Buffer>();
    let next = from;
    let written = 0;
    let wake: (() => void) | null = null;
    const write = (buf: Buffer) =>
      new Promise<void>((ok, fail) => {
        if (ff.stdin.write(buf)) return ok();
        ff.stdin.once('drain', ok);
        // if ffmpeg dies, 'drain' never fires: fail with its error instead of hanging
        ffDone.then(() => fail(new Error('ffmpeg closed early')), fail);
      });
    const writer = (async () => {
      while (next < to) {
        const buf = pending.get(next);
        if (!buf) {
          await new Promise<void>((ok) => (wake = ok));
          continue;
        }
        pending.delete(next);
        await write(buf);
        next++;
        written++;
        opts.onProgress?.(written, count);
      }
      ff.stdin.end();
    })();
    writer.catch(() => undefined); // awaited below; avoids an unhandled rejection if rendering fails first

    const rendering = Promise.all(
      pages.map(async (page, w) => {
        for (let n = from + w; n < to; n += workers) {
          // backpressure: don't race more than a few frames ahead of the writer
          while (n - next > workers * 4) await new Promise((ok) => setTimeout(ok, 2));
          pending.set(n, await captureFrame(page, n, lossless));
          wake?.();
          wake = null;
        }
      }),
    );
    try {
      await rendering;
      await writer;
      await ffDone;
    } catch (err) {
      // a dead page or encoder must not leave ffmpeg waiting on stdin forever
      ff.stdin.destroy();
      ff.kill('SIGKILL');
      throw err;
    }
    const seconds = (Date.now() - started) / 1000;
    return { out, frames: count, width, height, fps: scene.meta.fps, seconds, renderFps: count / seconds };
  } finally {
    await browser.close();
    await server.close();
  }
}

/** Render single frames as lossless PNG buffers (keyframes, MCP previews, determinism checks). */
export async function renderStills(scene: Scene, frames: number[], opts: { scale?: number } = {}): Promise<Buffer[]> {
  const server = await startStaticServer();
  const browser = await launchBrowser();
  try {
    const page = await openScene(browser, server.url, scene, opts.scale ?? 1);
    const out: Buffer[] = [];
    for (const n of frames) out.push(await captureFrame(page, n, true));
    return out;
  } finally {
    await browser.close();
    await server.close();
  }
}

/**
 * Resolve `--at` values to frame numbers: fractions of the duration (0.5), or seconds with an
 * "s" suffix (2.5s). Clamped to the last frame.
 */
export function resolveAt(scene: Scene, at: string[]): number[] {
  const total = frameCount(scene);
  return at.map((raw) => {
    const v = raw.trim();
    const t = v.endsWith('s') ? Number(v.slice(0, -1)) : Number(v) * scene.meta.duration;
    if (!Number.isFinite(t) || t < 0) throw new Error(`bad --at value "${raw}": use a fraction like 0.5 or seconds like 2.5s`);
    return Math.min(total - 1, Math.round(t * scene.meta.fps));
  });
}

export async function writeKeyframes(scene: Scene, at: string[], dir: string, opts: { scale?: number } = {}): Promise<string[]> {
  const frames = resolveAt(scene, at);
  const pngs = await renderStills(scene, frames, opts);
  mkdirSync(dir, { recursive: true });
  return pngs.map((png, i) => {
    const file = join(resolve(dir), `frame-${String(frames[i]).padStart(5, '0')}.png`);
    writeFileSync(file, png);
    return file;
  });
}
