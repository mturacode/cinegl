#!/usr/bin/env node
import { readFileSync, watch } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { formatErrors, frameCount, parseScene, type Scene } from './scene/schema.js';
import { formatFromPath, renderVideo, writeKeyframes } from './render/render.js';
import { startStaticServer } from './server/static.js';

const USAGE = `cinegl: YAML scenes to frame-exact 3D motion graphics video

usage:
  cinegl validate <scene.cine.yaml>
  cinegl preview <scene.cine.yaml> [--port 5178] [--scale 0.5]
  cinegl keyframes <scene.cine.yaml> [--at 0.1,0.5,0.9] [-o out/kf] [--scale 1]
  cinegl render <scene.cine.yaml> -o out.mp4 [--scale 0.5] [--workers 4] [--crf 20] [--lossless]

--at takes fractions of the duration (0.5) or seconds (2.5s).
Output format follows the extension: .mp4 (H.264) or .webm (VP9).`;

function loadScene(file: string): Scene {
  const text = readFileSync(file, 'utf8');
  const res = parseScene(text);
  if (!res.ok) {
    process.stderr.write(`${file}: invalid scene\n${formatErrors(res.errors)}\n`);
    process.exit(1);
  }
  return res.scene;
}

async function main(argv: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      out: { type: 'string', short: 'o' },
      at: { type: 'string', default: '0.1,0.5,0.9' },
      scale: { type: 'string' },
      workers: { type: 'string' },
      crf: { type: 'string' },
      port: { type: 'string', default: '5178' },
      lossless: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  const [cmd, file] = positionals;
  if (values.help || !cmd) {
    process.stdout.write(`${USAGE}\n`);
    return;
  }
  if (!file) throw new Error(`${cmd}: missing scene file\n\n${USAGE}`);
  const scale = values.scale !== undefined ? Number(values.scale) : undefined;
  if (scale !== undefined && !(scale > 0 && scale <= 4)) throw new Error('--scale must be in (0, 4]');

  switch (cmd) {
    case 'validate': {
      const scene = loadScene(file);
      process.stdout.write(
        `ok  ${file}: ${scene.meta.width}x${scene.meta.height} @ ${scene.meta.fps}fps, ${scene.meta.duration}s, ${frameCount(scene)} frames, ${scene.clips.length} clips\n`,
      );
      return;
    }
    case 'keyframes': {
      const scene = loadScene(file);
      const files = await writeKeyframes(scene, values.at.split(','), values.out ?? 'out/keyframes', { scale });
      for (const f of files) process.stdout.write(`${f}\n`);
      return;
    }
    case 'render': {
      const scene = loadScene(file);
      const out = values.out ?? 'out/render.mp4';
      const total = frameCount(scene);
      let last = 0;
      const res = await renderVideo(scene, {
        out,
        scale,
        format: formatFromPath(out),
        workers: values.workers ? Number(values.workers) : undefined,
        crf: values.crf ? Number(values.crf) : undefined,
        lossless: values.lossless,
        onProgress(done) {
          const pct = Math.floor((done / total) * 100);
          if (pct !== last && process.stderr.isTTY) process.stderr.write(`\r  frames ${done}/${total}  ${pct}%`);
          last = pct;
        },
      });
      if (process.stderr.isTTY) process.stderr.write('\n');
      process.stdout.write(
        `wrote ${res.out}  ${res.width}x${res.height} @ ${res.fps}fps, ${res.frames} frames in ${res.seconds.toFixed(1)}s (${res.renderFps.toFixed(1)} frames/s)\n`,
      );
      return;
    }
    case 'preview':
      return preview(resolve(file), Number(values.port), scale ?? 0.5);
    default:
      throw new Error(`unknown command "${cmd}"\n\n${USAGE}`);
  }
}

async function preview(file: string, port: number, scale: number): Promise<void> {
  const server = await startStaticServer({
    port,
    route(path, res) {
      if (path !== '/scene.json') return false;
      const parsed = parseScene(readFileSync(file, 'utf8'));
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(parsed.ok ? { ok: true, scene: parsed.scene } : { ok: false, errors: parsed.errors }));
      return true;
    },
  });
  let timer: NodeJS.Timeout | undefined;
  watch(file, () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      server.broadcast('scene');
      const r = parseScene(readFileSync(file, 'utf8'));
      process.stdout.write(r.ok ? `reloaded ${file}\n` : `${formatErrors(r.errors)}\n`);
    }, 60);
  });
  process.stdout.write(`cinegl preview: ${server.url}/preview.html?scale=${scale}\nwatching ${file} (ctrl-c to stop)\n`);
}

main(process.argv.slice(2)).catch((err: unknown) => {
  process.stderr.write(`cinegl: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
