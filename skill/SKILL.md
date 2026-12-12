---
name: cinegl
description: Make 3D motion-graphics launch videos from a YAML scene (glass terminal typing a command, code morph, title reveal, badge) and render them frame-exact to MP4/WebM. Use when asked for a launch video, product teaser, terminal demo clip or animated title card. Always look at keyframes before rendering the full video.
---

# cinegl

cinegl turns a short YAML scene into a 1080p/60fps video through three.js in headless Chrome and ffmpeg. The clock is virtual (`t = frame / fps`), so frame N is byte-identical on every run on the same machine (different GPUs can differ by a few low bits). You write the scene, render a few still frames, **look at them**, fix what is ugly, and only then render the whole video.

## Tools

Use the MCP server if it is connected (`cinegl-mcp`), otherwise the CLI.

| Goal | MCP tool | CLI |
|---|---|---|
| Check the YAML | `validate_scene { yaml \| path }` | `cinegl validate scene.cine.yaml` |
| See frames | `render_keyframes { yaml \| path, at: ["0.1","0.5","0.9"], scale: 0.5 }` → PNG images | `cinegl keyframes scene.cine.yaml --at 0.1,0.5,0.9 -o out/kf` |
| Final video | `render { yaml \| path, out: "out/x.mp4" }` | `cinegl render scene.cine.yaml -o out/x.mp4` |
| Human preview | n/a | `cinegl preview scene.cine.yaml` (live reload, scrub bar, space = play) |

`at` values are fractions of the duration (`0.5`) or seconds (`"4.2s"`). Validation errors carry the YAML path and line (`line 9: clips[0].lines[1].speed: expected number`); fix every listed error in one edit.

## The loop (do not skip)

1. Write the scene. Validate.
2. `render_keyframes` at the moments that matter: mid-enter of each clip, the busiest frame, the final frame, and every transition between clips (use seconds: `"7.1s"`).
3. Look at each image against the checklist below. Name the concrete fault ("subtitle wider than title", "terminal bottom third empty"), change one or two numbers, re-render the same frames.
4. Repeat until a frame would pass as a still on a product landing page. Two rounds is normal.
5. `render` the full video. 1080p60 takes about 15-25 s for 12 s of video on an Apple M-series GPU.

## Aesthetic checklist

- **Nothing clipped.** Every glyph inside its panel and inside the frame, through the whole camera move. Long terminal lines: lower `fontSize` or widen `size`, or bring the camera back.
- **Proportion.** Panels fit their content: no empty third at the bottom of a terminal. Subtitle narrower than the title. Badge text visibly smaller than the subtitle.
- **Glow is a hint.** Text must stay crisp and readable; if letters smear into a white blob, lower `title.glow` or `bloom.strength`. Only small things (cursor, particles) should really bloom.
- **One idea per moment.** Do not overlap a terminal and a title; let the terminal `exit` before the title `enter`s (≈0.1 s of overlap is fine).
- **Slow camera.** Total travel of a few units over 5+ s, eased (`easeInOutCubic`, `easeInOutQuart`). Fast cuts look cheap at 60 fps.
- **Dark, low-saturation background.** `background.base` near black; `colors` are deep (`#2a1d6b`, `#0b4f6c`), not neon. `intensity` 0.6-0.9.
- **Contrast.** Body text ≥ `#c9d1d9` on the glass; secondary lines use `color: "#7d8590"`; one accent colour per scene.
- **Timing.** Typing speed 20-30 chars/s; output lines `instant: true` with 0.25-0.6 s delays; hold the final frame ≥ 2 s.

## Scene schema

Units: seconds, world units (the camera at z≈10-11 with fov 32-35 sees about 6-7 units vertically), Euler degrees, hex colours (`#rrggbb` or `#rrggbbaa`). Unknown keys are errors.

```text
meta:        { width: 1920, height: 1080, fps: 60, duration: <s, required>, seed: 1 }
background:  { base, colors: [1-6 hex], speed: 0.12, intensity: 0.75, grain: 0.045, vignette: 0.55, particles: 140 }
camera:
  fov: 35
  drift: 0.04                # subtle handheld float, deterministic
  keyframes:                 # t strictly increasing, ≤ duration
    - { t, position: [x,y,z], lookAt: [x,y,z], fov?, ease: easeInOutCubic }   # ease shapes the move INTO this keyframe
bloom:       { strength: 0.7, radius: 0.55, threshold: 0.95 }   # or `bloom: false`
clips:       # any order; later clips draw on top
  # every clip has:
  #   start, duration (must end ≤ meta.duration), position [0,0,0], rotation [0,0,0] (deg),
  #   scale 1, opacity 1,
  #   enter / exit: a type name or { type, duration: 0.7, ease }
  #     types: none fade rise drop scale slide-left slide-right
  #     (enter.duration + exit.duration ≤ duration)
  - type: terminal3d
    title: "zsh"  size: [6.4, 3.8]  fontSize: 0.2  prompt: "❯"  cursor: true  glow: 1
    theme: { background: "#0b0f17bf", foreground, dim, accent: "#a78bfa", success }
    lines:   # each starts after the previous line finishes + its delay
      - { text, prompt: false, delay: 0.25, speed: 26, instant: false, color? }
  - type: codeMorph            # code panel that morphs `from` into `to`, matching tokens slide
    from: "…"  to: "…"  title?  morphAt: 1.2  morphDuration: 1.4  size: [6.4, 3.8]  fontSize: 0.2  panel: true
  - type: title
    text  subtitle?  size: 0.85  subtitleSize: 0.26  weight: 680  color  gradient?: [hex, hex]
    subtitleColor  align: center|left  stagger: 0.035  glow: 0.35
  - type: badge                # pill with mono text, e.g. the install command
    text  icon?  size: 0.22  color  accent
```

Easings: `linear easeInQuad easeOutQuad easeInOutQuad easeInCubic easeOutCubic easeInOutCubic easeOutQuart easeInOutQuart easeOutExpo easeInOutExpo easeOutBack spring`.

## Full example (12 s launch video)

```yaml
meta: { width: 1920, height: 1080, fps: 60, duration: 12, seed: 7 }
background:
  base: "#04050a"
  colors: ["#2a1d6b", "#0b4f6c", "#5a1d5e", "#123a8a"]
  intensity: 0.8
  particles: 160
camera:
  fov: 32
  drift: 0.05
  keyframes:
    - { t: 0, position: [-2.2, 0.9, 13.5], lookAt: [0, 0.1, 0] }
    - { t: 5.5, position: [0.9, 0.25, 10.4], lookAt: [0.2, 0, 0], ease: easeInOutCubic }
    - { t: 7.2, position: [0, 0.2, 11], lookAt: [0, 0.2, 0], ease: easeInOutQuart }
    - { t: 12, position: [0, 0.1, 10.2], lookAt: [0, 0.15, 0], ease: easeOutCubic }
bloom: { strength: 0.8, radius: 0.6, threshold: 0.95 }
clips:
  - type: terminal3d
    start: 0.2
    duration: 6.9
    title: "~/launch — zsh"
    rotation: [-6, 16, 1.5]
    size: [6.6, 3.1]
    fontSize: 0.175
    enter: { type: rise, duration: 0.9, ease: easeOutExpo }
    exit: { type: scale, duration: 0.6, ease: easeInOutCubic }
    lines:
      - { text: "npx cinegl render launch.cine.yaml", prompt: true, delay: 0.7, speed: 24 }
      - { text: "◇ frames   720 / 720  100%", instant: true, delay: 0.6, color: "#a78bfa" }
      - { text: "✓ wrote    out/launch.mp4", instant: true, delay: 0.35, color: "#7ee787" }
  - type: title
    start: 7.0
    duration: 5.0
    text: "Rendered with cinegl"
    subtitle: "YAML in. Frame-exact video out. Built for coding agents."
    position: [0, 0.35, 0]
    size: 0.72
    gradient: ["#ffffff", "#c4b5fd"]
    glow: 0.45
    enter: { type: rise, duration: 1.1, ease: easeOutExpo }
    exit: none
  - type: badge
    start: 8.2
    duration: 3.8
    text: "npx cinegl render scene.cine.yaml"
    icon: "▸"
    position: [0, -1.0, 0]
    size: 0.21
    enter: { type: rise, duration: 0.8 }
    exit: none
```

## Limits to plan around

- Four clip types only (terminal3d, codeMorph, title, badge). No images, video, audio or custom shaders yet.
- Text is Inter and JetBrains Mono (latin). Other scripts and symbols fall back to system fonts, which can differ between machines and break byte-identical output across machines.
- Needs Chrome (or Playwright's Chromium) and ffmpeg on PATH. Headless GPU is used when available; `CINEGL_SOFTWARE_GL=1` forces SwiftShader (slow but works without a GPU).
