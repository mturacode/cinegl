import type { Scene } from '../scene/schema.js';
import { createEngine } from './engine.js';

export interface CineglHandle {
  ready: boolean;
  error?: string;
  frameCount: number;
  width: number;
  height: number;
  renderFrame(frame: number): void;
  /** render frame n and return it as a data URL in one round trip */
  capture(frame: number, type?: string, quality?: number): string;
}

declare global {
  interface Window {
    __cinegl?: CineglHandle;
    __CINEGL_SCENE__?: Scene;
    __CINEGL_SCALE__?: number;
  }
}

async function boot(): Promise<void> {
  const scene = window.__CINEGL_SCENE__;
  if (!scene) throw new Error('window.__CINEGL_SCENE__ was not injected');
  const canvas = document.getElementById('stage') as HTMLCanvasElement;
  const engine = await createEngine(canvas, scene, { scale: window.__CINEGL_SCALE__ ?? 1 });
  window.__cinegl = {
    ready: true,
    frameCount: engine.frameCount,
    width: engine.width,
    height: engine.height,
    renderFrame: (n) => engine.renderFrame(n),
    capture(n, type = 'image/png', quality) {
      engine.renderFrame(n);
      return canvas.toDataURL(type, quality);
    },
  };
}

boot().catch((err: unknown) => {
  window.__cinegl = {
    ready: false,
    error: err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err),
    frameCount: 0,
    width: 0,
    height: 0,
    renderFrame() {
      throw new Error('engine failed to start');
    },
    capture() {
      throw new Error('engine failed to start');
    },
  };
});
