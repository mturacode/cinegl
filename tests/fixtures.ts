import { readFileSync } from 'node:fs';
import { formatErrors, parseScene, type Scene } from '../src/scene/schema.js';

export const exampleText = readFileSync(new URL('../examples/launch.cine.yaml', import.meta.url), 'utf8');

export function sceneOf(text: string): Scene {
  const r = parseScene(text);
  if (!r.ok) throw new Error(formatErrors(r.errors));
  return r.scene;
}

/** 1s, 30 fps, small: every clip type on screen at once, cheap enough for end-to-end tests. */
export const tinyText = `meta: { width: 640, height: 360, fps: 30, duration: 1, seed: 3 }
camera:
  keyframes:
    - { t: 0, position: [0, 0, 11] }
    - { t: 1, position: [0.6, 0.2, 10] }
clips:
  - type: terminal3d
    start: 0
    duration: 1
    enter: { type: rise, duration: 0.3 }
    exit: { type: none }
    position: [-1.6, 0.6, 0]
    size: [3, 1.6]
    lines:
      - { text: "echo hello", prompt: true, delay: 0, speed: 40 }
  - type: codeMorph
    start: 0
    duration: 1
    enter: { type: rise, duration: 0.3 }
    exit: { type: none }
    position: [1.8, 0.6, 0]
    size: [3, 1.6]
    morphAt: 0.2
    morphDuration: 0.6
    from: "const a = 1"
    to: "const answer = 42"
  - type: title
    start: 0
    duration: 1
    enter: { type: rise, duration: 0.3 }
    exit: { type: none }
    text: "Hello"
    position: [0, -1, 0]
    size: 0.5
  - type: badge
    start: 0
    duration: 1
    enter: { type: rise, duration: 0.3 }
    exit: { type: none }
    text: "v0"
    position: [0, -1.8, 0]
`;

export const tiny = (): Scene => sceneOf(tinyText);

/**
 * A 2 s architecture diagram on a flat black background with no grain, gradient, dust or vignette,
 * so every lit pixel comes from the clip. By frame 45 (1.5 s) all nodes are in and particles flow.
 */
export const archText = `meta: { width: 640, height: 360, fps: 30, duration: 2, seed: 5 }
background: { base: "#000000", intensity: 0, grain: 0, vignette: 0, particles: 0 }
camera:
  drift: 0
  keyframes: [{ t: 0, position: [0, 0, 11], lookAt: [0, 0, 0] }]
clips:
  - type: architecture
    start: 0
    duration: 2
    exit: { type: none }
    revealAt: 0
    edgeDuration: 0.3
    nodes:
      - { id: a, label: Agent, sublabel: yaml }
      - { id: b, label: Runtime, color: "#58a6ff" }
      - { id: c, label: Video, color: "#f778ba" }
    edges:
      - { from: a, to: b, label: render }
      - { from: b, to: c }
`;

export const arch = (): Scene => sceneOf(archText);
