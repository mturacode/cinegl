import type { Scene, SceneError } from '../scene/schema.js';
import { createEngine, type Engine } from '../runtime/engine.js';

type SceneResponse = { ok: true; scene: Scene } | { ok: false; errors: SceneError[] };

const canvas = document.getElementById('stage') as HTMLCanvasElement;
const playBtn = document.getElementById('play') as HTMLButtonElement;
const scrub = document.getElementById('scrub') as HTMLInputElement;
const timeLabel = document.getElementById('time') as HTMLSpanElement;
const errorsBox = document.getElementById('errors') as HTMLPreElement;
const scale = Number(new URLSearchParams(location.search).get('scale') ?? '0.5');

let engine: Engine | null = null;
let frame = 0;
let playing = true;
// Wall-clock playback lives here, in the preview only. The engine itself never reads a clock.
let playStartMs = 0;
let playStartFrame = 0;

async function load(): Promise<void> {
  const res = (await (await fetch('/scene.json', { cache: 'no-store' })).json()) as SceneResponse;
  if (!res.ok) {
    errorsBox.style.display = 'block';
    errorsBox.textContent = res.errors.map((e) => `${e.line !== undefined ? `line ${e.line}: ` : ''}${e.path}: ${e.message}`).join('\n');
    return;
  }
  errorsBox.style.display = 'none';
  engine?.dispose();
  engine = await createEngine(canvas, res.scene, { scale });
  canvas.style.setProperty('--ar', `${res.scene.meta.width}/${res.scene.meta.height}`);
  scrub.max = String(engine.frameCount - 1);
  frame = Math.min(frame, engine.frameCount - 1);
  restartClock();
  draw();
}

function restartClock(): void {
  playStartMs = performance.now();
  playStartFrame = frame;
}

function draw(): void {
  if (!engine) return;
  engine.renderFrame(frame);
  scrub.value = String(frame);
  timeLabel.textContent = `${(frame / engine.fps).toFixed(2)}s · f${frame}/${engine.frameCount - 1}`;
}

function tick(now: number): void {
  if (engine && playing) {
    const next = playStartFrame + Math.floor(((now - playStartMs) / 1000) * engine.fps);
    if (next >= engine.frameCount) {
      frame = 0;
      restartClock();
    } else frame = next;
    draw();
  }
  requestAnimationFrame(tick);
}

playBtn.addEventListener('click', () => toggle());
document.addEventListener('keydown', (e) => {
  if (e.code === 'Space') {
    e.preventDefault();
    toggle();
  } else if (e.code === 'ArrowRight' || e.code === 'ArrowLeft') {
    playing = false;
    playBtn.textContent = 'play';
    frame = Math.max(0, frame + (e.code === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 10 : 1));
    draw();
  }
});
scrub.addEventListener('input', () => {
  frame = Number(scrub.value);
  restartClock();
  draw();
});

function toggle(): void {
  playing = !playing;
  playBtn.textContent = playing ? 'pause' : 'play';
  restartClock();
}

const events = new EventSource('/events');
events.addEventListener('scene', () => {
  void load();
});

void load();
requestAnimationFrame(tick);
