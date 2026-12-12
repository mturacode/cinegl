# CLAUDE.md

## What This Is

KinetixGL: a code-driven 3D motion graphics engine for launch videos and technical explainers, built for coding agents. An agent writes a short declarative scene file, previews it live in the browser, and renders it frame-exact to MP4/WebM through headless Chromium and FFmpeg. Ships with a `SKILL.md` and an MCP server (`validate_scene`, `render_keyframes`, `render`).

Done for v0 means: one scene file with a 3D terminal and a camera move renders to a 1080p 60 FPS MP4 where frame N is byte-identical across two runs (virtual clock, no `requestAnimationFrame` timing).

## Known constraints

- The npm name `kinetixgl` was free on 2026-12-12; reserve it before announcing.
- Direct competitors already exist in this space (Remotion, hyperframes, Motion Canvas). The differentiator to prove first is the agent loop: `render_keyframes` lets the agent see and fix its own frames.
- Every LLM call (if any is ever added) goes through turac-llm-router-pro (`TURAC_LLM_ROUTER_URL`, `TURAC_LLM_ROUTER_KEY`).

## Agent skills

### Issue tracker

Issues live as local markdown files under `.scratch/<feature>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-role vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`), recorded as a `Status:` line. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
