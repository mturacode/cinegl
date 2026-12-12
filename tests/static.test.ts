import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runtimeDir, startStaticServer, type StaticServer } from '../src/server/static.js';

const base = mkdtempSync(join(tmpdir(), 'cinegl-static-'));
const root = join(base, 'root');
mkdirSync(root);
writeFileSync(join(root, 'preview.html'), '<p>preview</p>');
writeFileSync(join(root, 'a.js'), 'export {}');
writeFileSync(join(base, 'secret.txt'), 'outside the root');

let srv: StaticServer;
beforeAll(async () => {
  srv = await startStaticServer({
    root,
    route(path, res) {
      if (path !== '/scene.json') return false;
      res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
      return true;
    },
  });
});
afterAll(async () => {
  await srv.close();
  rmSync(base, { recursive: true, force: true });
});

/** raw request, so "../" is sent as-is instead of being normalised by fetch */
function get(path: string): Promise<{ status: number; type: string; body: string }> {
  return new Promise((ok, fail) => {
    const { hostname, port } = new URL(srv.url);
    request({ hostname, port, path }, (res) => {
      let body = '';
      res.on('data', (d: Buffer) => (body += d));
      res.on('end', () => ok({ status: res.statusCode ?? 0, type: String(res.headers['content-type']), body }));
    })
      .on('error', fail)
      .end();
  });
}

describe('static server', () => {
  it('binds to loopback and serves preview.html at /', async () => {
    expect(srv.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(await get('/')).toMatchObject({ status: 200, body: '<p>preview</p>' });
    expect((await get('/a.js')).type).toContain('text/javascript');
  });

  it('refuses paths outside its root', async () => {
    expect((await get('/../secret.txt')).status).toBe(404);
    expect((await get('/%2e%2e/secret.txt')).status).toBe(404);
    expect((await get('/missing.js')).status).toBe(404);
  });

  it('lets a route hook answer first', async () => {
    expect(await get('/scene.json')).toMatchObject({ status: 200, body: '{"ok":true}' });
  });

  it('pushes server-sent events to connected clients', async () => {
    const res = await fetch(`${srv.url}/events`);
    const reader = res.body!.getReader();
    await reader.read(); // ": connected"
    srv.broadcast('scene');
    const { value } = await reader.read();
    expect(new TextDecoder().decode(value)).toBe('event: scene\ndata: {}\n\n');
    await reader.cancel();
  });

  it('finds the built runtime', () => {
    expect(runtimeDir()).toMatch(/dist[/\\]runtime$/);
  });
});
