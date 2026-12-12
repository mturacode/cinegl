# cinegl

**Code in, launch video out.** cinegl turns a short YAML scene into a cinematic 3D motion-graphics video: a glass terminal tilted in space typing your command, code that morphs, a title reveal with soft bloom over a dark mesh-gradient background. It renders frame-exact to MP4 through headless Chrome and ffmpeg, and it is built to be driven by coding agents: an MCP server and a `SKILL.md` let an agent write a scene, **look at its own frames**, fix them and render.

![cinegl: frame 360 of examples/launch.cine.yaml](docs/hero.jpg)

> The still above is frame 360 of the example. The GIF and MP4 are build outputs, not checked in. Generate them with the commands below: `out/launch.mp4` (1920×1080, 60 fps, 720 frames, ~10 MB) and `out/launch.gif` (960 px, 30 fps).

## Quickstart

Requirements: Node ≥ 20, ffmpeg on `PATH`, and Google Chrome (or Playwright's Chromium in `~/Library/Caches/ms-playwright`, or any Chrome via `CINEGL_CHROME=/path/to/chrome`).

```sh
curl -O https://raw.githubusercontent.com/mturacode/cinegl/main/examples/launch.cine.yaml

npx cinegl validate  launch.cine.yaml
npx cinegl preview   launch.cine.yaml                   # live reload, scrub bar, space = play
npx cinegl keyframes launch.cine.yaml -o out/kf         # 3 PNGs at 10/50/90 %
npx cinegl render    launch.cine.yaml -o out/launch.mp4

# GIF for a README
ffmpeg -i out/launch.mp4 -vf "fps=30,scale=960:-1:flags=lanczos,hqdn3d=3:3:6:6,split[a][b];[a]palettegen=stats_mode=full[p];[b][p]paletteuse=dither=bayer:bayer_scale=2:diff_mode=rectangle" out/launch.gif
```

`render` options: `--scale 0.5` (half resolution drafts), `--workers 4` (parallel browser pages), `--crf 20`, `--lossless` (PNG frames into the encoder), and `.webm` output for VP9.

## A scene

```yaml
meta: { width: 1920, height: 1080, fps: 60, duration: 12 }
camera:
  keyframes:
    - { t: 0,   position: [-2.2, 0.9, 13.5] }
    - { t: 5.5, position: [0.9, 0.25, 10.4], ease: easeInOutCubic }
clips:
  - type: terminal3d
    start: 0.2
    duration: 6.9
    rotation: [-6, 16, 1.5]
    lines:
      - { text: "npx cinegl render launch.cine.yaml", prompt: true, speed: 24 }
      - { text: "✓ wrote out/launch.mp4", instant: true, color: "#7ee787" }
  - type: title
    start: 7
    duration: 5
    text: "Rendered with cinegl"
```

Clip types: `terminal3d`, `codeMorph`, `title`, `badge`, `architecture` (an animated system diagram: glass node cards, edges that draw on in order, particles flowing along them; auto layout from the edge list). The examples ship in the package (`node_modules/cinegl/examples/`) and in this repo; `npm i -g cinegl` installs `cinegl` and `cinegl-mcp` on your `PATH`. The whole schema, the aesthetic checklist and the agent loop are in [`skill/SKILL.md`](skill/SKILL.md); the full 12 s example is [`examples/launch.cine.yaml`](examples/launch.cine.yaml), the 8 s diagram is [`examples/architecture.cine.yaml`](examples/architecture.cine.yaml).

![cinegl: last frame of examples/architecture.cine.yaml, cinegl's own render pipeline as an animated diagram](docs/architecture.jpg)

<sub>The last frame of <code>examples/architecture.cine.yaml</code>: cinegl's own pipeline, drawn by cinegl.</sub>

Bad scenes fail with the YAML path and line:

```
line 9: clips[0].lines[1].speed: Invalid input: expected number, received string
```

## For agents

Install the skill (copy [`skill/`](skill/) into your agent's skills folder; it also ships in the package at `node_modules/cinegl/skill`) and register the MCP server:

```json
{ "mcpServers": { "cinegl": { "command": "npx", "args": ["-y", "-p", "cinegl", "cinegl-mcp"] } } }
```

Three tools: `validate_scene`, `render_keyframes` (returns PNG images the model can look at) and `render`. Each takes inline `yaml` or a `path`.

## How it stays frame-exact

The renderer never reads a clock. `renderFrame(n)` sets `t = n / fps` and draws; every animation is a pure function of `t`, randomness comes from a seeded PRNG, fonts are bundled and awaited before the first frame. Rendering runs N Chrome pages in parallel (frame n on page n mod N) and a reorder buffer feeds ffmpeg strictly in order. The tests check this for real: the same frame rendered twice, after scrubbing away, and in a fresh browser has the same SHA-256, and a 4-worker render decodes to the same per-frame MD5s as a 1-worker render.

Render speed on an Apple M2 Pro (headless Chrome on Metal): the 12 s 1080p60 example takes about 15 s end to end, **~47 frames/s**, including browser start-up.

## Honest limits

- **v0, five clip types.** No images, video clips, audio, 3D models, custom shaders or per-character keyframing yet.
- **Same machine, same bytes.** Determinism is verified on one machine. Different GPUs/drivers or Chrome versions can differ in low bits; cross-machine byte identity is not promised.
- **Fonts.** Inter and JetBrains Mono, latin subsets. Symbols such as `✓ ◇ ━ ❯` and non-latin text fall back to system fonts, which vary by OS.
- **Needs real Chrome + GPU for speed.** Without a GPU, `CINEGL_SOFTWARE_GL=1` uses SwiftShader: it works but is several times slower.
- **Default encode is visually lossless, not lossless.** Frames travel as JPEG q0.95 and the MP4 is H.264 CRF 20. Use `--lossless --crf 0` for archival masters (large files).
- **GIFs are big.** A full-frame moving gradient with film grain does not compress well as GIF (the example is ~40 MB). Prefer the MP4 in READMEs and posts.

## Development

```sh
pnpm test       # builds, then runs unit + real-browser + ffmpeg + MCP tests
pnpm typecheck  # node, web and test projects
```

The renderer is `src/runtime` (three.js, runs in the page), `src/render` (Playwright + ffmpeg), `src/scene` (schema and pure timeline math), `src/cli.ts` and `src/mcp/server.ts`.

## License

MIT
