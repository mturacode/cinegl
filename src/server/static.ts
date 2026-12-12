import { createServer, type Server, type ServerResponse } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AddressInfo } from 'node:net';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

/** dist/runtime of this package, found by walking up to package.json (works from src/ via tsx and from dist/). */
export function runtimeDir(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    const pkg = join(dir, 'package.json');
    if (existsSync(pkg) && JSON.parse(readFileSync(pkg, 'utf8')).name === 'cinegl') {
      const rt = join(dir, 'dist', 'runtime');
      if (!existsSync(join(rt, 'render.html'))) throw new Error(`browser runtime missing at ${rt}; run "pnpm build" first`);
      return rt;
    }
    dir = dirname(dir);
  }
  throw new Error('could not locate the cinegl package root');
}

export interface StaticServer {
  url: string;
  server: Server;
  /** push a server-sent event to every connected preview tab */
  broadcast(event: string, data?: string): void;
  close(): Promise<void>;
}

export interface Route {
  (path: string, res: ServerResponse): boolean | Promise<boolean>;
}

export async function startStaticServer(opts: { root?: string; port?: number; route?: Route } = {}): Promise<StaticServer> {
  const root = resolve(opts.root ?? runtimeDir());
  const clients = new Set<ServerResponse>();
  const server = createServer((req, res) => {
    void (async () => {
      const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
      if (path === '/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
        res.write(': connected\n\n');
        clients.add(res);
        req.on('close', () => clients.delete(res));
        return;
      }
      if (opts.route && (await opts.route(path, res))) return;
      const file = normalize(join(root, path === '/' ? 'preview.html' : path));
      if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) {
        res.writeHead(404).end('not found');
        return;
      }
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(await readFile(file));
    })().catch((err: unknown) => {
      res.writeHead(500).end(String(err));
    });
  });
  await new Promise<void>((ok) => server.listen(opts.port ?? 0, '127.0.0.1', ok));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    server,
    broadcast(event, data = '{}') {
      for (const c of clients) c.write(`event: ${event}\ndata: ${data}\n\n`);
    },
    close: () =>
      new Promise<void>((ok) => {
        for (const c of clients) c.end();
        server.closeAllConnections();
        server.close(() => ok());
      }),
  };
}
