#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { formatErrors, frameCount, parseScene, type ParseResult } from '../scene/schema.js';
import { renderStills, renderVideo, resolveAt } from '../render/render.js';

/** Scene source: inline YAML wins over a path. */
const SceneInput = {
  yaml: z.string().optional().describe('Scene YAML text. Takes precedence over path.'),
  path: z.string().optional().describe('Path to a .cine.yaml file.'),
};

function load(args: { yaml?: string | undefined; path?: string | undefined }): ParseResult {
  if (args.yaml !== undefined) return parseScene(args.yaml);
  if (args.path) return parseScene(readFileSync(resolve(args.path), 'utf8'));
  return { ok: false, errors: [{ path: '(input)', message: 'pass either yaml or path' }] };
}

function invalid(res: Extract<ParseResult, { ok: false }>) {
  return {
    isError: true,
    content: [{ type: 'text' as const, text: `invalid scene:\n${formatErrors(res.errors)}` }],
    structuredContent: { ok: false, errors: res.errors },
  };
}

export function createServer(): McpServer {
  const server = new McpServer({ name: 'cinegl', version: '0.1.0' });

  server.registerTool(
    'validate_scene',
    {
      description:
        'Validate a cinegl scene (YAML). Returns ok plus a summary, or every error with its YAML path and line so you can fix them in one pass.',
      inputSchema: SceneInput,
    },
    async (args) => {
      const res = load(args);
      if (!res.ok) return invalid(res);
      const s = res.scene;
      const text = `ok: ${s.meta.width}x${s.meta.height} @ ${s.meta.fps}fps, ${s.meta.duration}s, ${frameCount(s)} frames, clips: ${s.clips.map((c) => c.type).join(', ')}`;
      return { content: [{ type: 'text', text }], structuredContent: { ok: true, errors: [] } };
    },
  );

  server.registerTool(
    'render_keyframes',
    {
      description:
        'Render still frames of a scene as PNG images so you can look at them. Use this after every edit: look, judge against the aesthetic checklist, fix, repeat. at: fractions of the duration (0.5) or seconds ("2.5s").',
      inputSchema: {
        ...SceneInput,
        at: z.array(z.string()).default(['0.1', '0.5', '0.9']).describe('Frame times: fractions like "0.5" or seconds like "2.5s".'),
        scale: z.number().positive().max(1).default(0.5).describe('Output scale; 0.5 keeps images small.'),
      },
    },
    async (args) => {
      const res = load(args);
      if (!res.ok) return invalid(res);
      const frames = resolveAt(res.scene, args.at);
      const pngs = await renderStills(res.scene, frames, { scale: args.scale });
      return {
        content: pngs.flatMap((png, i) => [
          { type: 'text' as const, text: `frame ${frames[i]} (t=${(frames[i]! / res.scene.meta.fps).toFixed(2)}s)` },
          { type: 'image' as const, data: png.toString('base64'), mimeType: 'image/png' },
        ]),
      };
    },
  );

  server.registerTool(
    'render',
    {
      description: 'Render the full scene to a video file (.mp4 H.264 or .webm VP9, chosen by extension). Returns the path and timing.',
      inputSchema: {
        ...SceneInput,
        out: z.string().describe('Output path, e.g. out/launch.mp4'),
        scale: z.number().positive().max(4).default(1),
      },
    },
    async (args) => {
      const res = load(args);
      if (!res.ok) return invalid(res);
      const r = await renderVideo(res.scene, { out: args.out, scale: args.scale });
      return {
        content: [
          {
            type: 'text',
            text: `wrote ${r.out}: ${r.width}x${r.height} @ ${r.fps}fps, ${r.frames} frames in ${r.seconds.toFixed(1)}s (${r.renderFps.toFixed(1)} frames/s)`,
          },
        ],
      };
    },
  );

  return server;
}

const isMain = process.argv[1] && resolve(process.argv[1]).replace(/\.ts$/, '.js').endsWith('mcp/server.js');
if (isMain) {
  const server = createServer();
  await server.connect(new StdioServerTransport());
}
