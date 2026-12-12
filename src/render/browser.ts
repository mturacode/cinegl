import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import type { Scene } from '../scene/schema.js';

/** GPU-backed WebGL in headless Chrome on macOS goes through ANGLE/Metal. */
const GPU_ARGS = ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu', '--enable-webgl', '--disable-gpu-sandbox'];
/** CPU fallback when no GPU path exists (CI boxes, containers). Slow, but still exact. */
const SOFTWARE_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

function bundledChromium(): string | undefined {
  const cache = join(homedir(), 'Library', 'Caches', 'ms-playwright');
  if (!existsSync(cache)) return undefined;
  const dirs = readdirSync(cache).filter((d) => d.startsWith('chromium-')).sort().reverse();
  for (const d of dirs) {
    for (const rel of [
      'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
      'chrome-mac/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
      'chrome-mac/Chromium.app/Contents/MacOS/Chromium',
      'chrome-linux/chrome',
    ]) {
      const p = join(cache, d, rel);
      if (existsSync(p)) return p;
    }
  }
  return undefined;
}

export async function launchBrowser(opts: { software?: boolean } = {}): Promise<Browser> {
  const software = opts.software ?? process.env['CINEGL_SOFTWARE_GL'] === '1';
  const args = software ? SOFTWARE_ARGS : GPU_ARGS;
  const executablePath = process.env['CINEGL_CHROME'];
  if (executablePath) return chromium.launch({ executablePath, args });
  try {
    return await chromium.launch({ channel: 'chrome', args });
  } catch (err) {
    const fallback = bundledChromium();
    if (!fallback) throw new Error(`no Chrome found (set CINEGL_CHROME): ${(err as Error).message}`);
    return chromium.launch({ executablePath: fallback, args });
  }
}

/** Open the render page for a scene at exact output size, DPR 1, and wait for the engine. */
export async function openScene(browser: Browser, baseUrl: string, scene: Scene, scale: number): Promise<Page> {
  const width = Math.max(2, Math.round(scene.meta.width * scale));
  const height = Math.max(2, Math.round(scene.meta.height * scale));
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const logs: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') logs.push(`${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
  await ctx.addInitScript(
    ([s, k]) => {
      (window as unknown as { __CINEGL_SCENE__: unknown }).__CINEGL_SCENE__ = s;
      (window as unknown as { __CINEGL_SCALE__: unknown }).__CINEGL_SCALE__ = k;
    },
    [scene, scale] as const,
  );
  await page.goto(`${baseUrl}/render.html`);
  try {
    await page.waitForFunction(() => window.__cinegl !== undefined, undefined, { timeout: 60_000 });
  } catch {
    throw new Error(`render page never initialised\n${logs.join('\n')}`);
  }
  const state = await page.evaluate(() => ({ ready: window.__cinegl!.ready, error: window.__cinegl!.error }));
  if (!state.ready) throw new Error(`engine failed: ${state.error ?? 'unknown'}\n${logs.join('\n')}`);
  return page;
}

declare global {
  interface Window {
    __cinegl?: {
      ready: boolean;
      error?: string;
      frameCount: number;
      renderFrame(n: number): void;
      capture(n: number, type?: string, quality?: number): string;
    };
  }
}
