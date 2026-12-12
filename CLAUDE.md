# CLAUDE.md

## What This Is

cinegl: a code-driven 3D motion graphics engine for launch videos and technical explainers, built for coding agents. An agent writes a short YAML scene (`*.cine.yaml`), previews it live in the browser, and renders it frame-exact to MP4/WebM through headless Chrome and ffmpeg. Ships with `skill/SKILL.md` and an MCP server (`validate_scene`, `render_keyframes`, `render`).

v0 is done: `examples/launch.cine.yaml` (glass terminal, camera move, title, badge) renders to 1920x1080 60 fps, 720 frames, and frame N is byte-identical across runs and browsers on the same machine (virtual clock `t = frame / fps`, seeded PRNG, no `requestAnimationFrame` timing).

## Layout and commands

- `src/scene`: zod schema with YAML line numbers in errors, pure timeline/easing math. No DOM.
- `src/runtime`: three.js scene that runs in the page. `renderFrame(n)` must stay a pure function of `n`: never read `Date`, `performance` or `Math.random`.
- `src/render`: Playwright (Chrome channel) + ffmpeg. N pages render in parallel, a reorder buffer feeds ffmpeg in order.
- `src/cli.ts` (`validate | preview | keyframes | render`), `src/mcp/server.ts` (stdio).
- `pnpm test` builds first, then runs real-browser, real-ffmpeg and MCP-over-stdio tests. `pnpm typecheck` covers the node, web and test tsconfigs.
- Before claiming a visual change is good, run `node dist/cli.js keyframes <scene> -o out/kf` and look at the PNGs.

## Known constraints

- The npm name `cinegl` was free on 2026-12-12; reserve it before announcing. Nothing is published yet.
- Direct competitors already exist in this space (Remotion, hyperframes, Motion Canvas). The differentiator to prove first is the agent loop: `render_keyframes` lets the agent see and fix its own frames.
- Every LLM call (if any is ever added) goes through turac-llm-router-pro (`TURAC_LLM_ROUTER_URL`, `TURAC_LLM_ROUTER_KEY`).

## Honest limits (v0)

- Five clip types (terminal3d, codeMorph, title, badge, architecture). No images, audio, video clips or custom shaders. `architecture` auto layout is left-to-right only; an edge that closes a cycle runs backwards across the diagram.
- Determinism is verified per machine. Other GPUs, drivers or Chrome builds may differ in low bits.
- Fonts are Inter + JetBrains Mono latin subsets; symbols (`✓ ◇ ━ ❯`) and non-latin text fall back to system fonts.
- Needs Chrome (or `CINEGL_CHROME`) and ffmpeg. Verified only on macOS with an Apple GPU (~47 frames/s at 1080p on M2 Pro). `CINEGL_SOFTWARE_GL=1` works without a GPU but is slow.
- Default video path is JPEG q0.95 frames into H.264 CRF 20; `--lossless` for PNG frames.
- GIF export of the example is ~40 MB because grain and the moving gradient touch every pixel.

## Agent skills

### Issue tracker

Issues live as local markdown files under `.scratch/<feature>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-role vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`), recorded as a `Status:` line. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
