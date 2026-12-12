import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { tinyText } from './fixtures.js';

// Spawns the built server (dist/mcp/server.js) over stdio, exactly as an agent host would.
const serverPath = fileURLToPath(new URL('../dist/mcp/server.js', import.meta.url));
const client = new Client({ name: 'cinegl-test', version: '0.0.0' });

beforeAll(async () => {
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [serverPath], stderr: 'pipe' }));
});
afterAll(async () => {
  await client.close();
});

type Content = Array<{ type: string; text?: string; data?: string; mimeType?: string }>;

describe('cinegl-mcp over stdio', () => {
  it('lists exactly the three tools', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(['render', 'render_keyframes', 'validate_scene']);
  });

  it('validate_scene returns path-precise errors for a broken scene', async () => {
    const res = await client.callTool({
      name: 'validate_scene',
      arguments: { yaml: 'meta: { fps: 0 }\nclips:\n  - type: terminal3d\n    start: 0\n    duration: 2\n    lines: []\n' },
    });
    expect(res.isError).toBe(true);
    const text = (res.content as Content)[0]!.text!;
    expect(text).toContain('meta.fps');
    expect(text).toContain('clips[0].lines');
    const errors = (res.structuredContent as { errors: Array<{ path: string }> }).errors;
    expect(errors.map((e) => e.path)).toEqual(expect.arrayContaining(['meta.fps', 'clips[0].lines']));
  });

  it('validate_scene accepts a valid scene by path', async () => {
    const res = await client.callTool({
      name: 'validate_scene',
      arguments: { path: fileURLToPath(new URL('../examples/launch.cine.yaml', import.meta.url)) },
    });
    expect(res.isError).toBeFalsy();
    expect((res.content as Content)[0]!.text).toMatch(/^ok: 1920x1080 @ 60fps, 12s, 720 frames/);
  });

  it('render_keyframes returns PNG image content', async () => {
    const res = await client.callTool({ name: 'render_keyframes', arguments: { yaml: tinyText, at: ['0.5'], scale: 0.5 } });
    const content = res.content as Content;
    const img = content.find((c) => c.type === 'image')!;
    expect(img.mimeType).toBe('image/png');
    expect(Buffer.from(img.data!, 'base64').subarray(1, 4).toString()).toBe('PNG');
    expect(content[0]!.text).toBe('frame 15 (t=0.50s)');
  });
});
