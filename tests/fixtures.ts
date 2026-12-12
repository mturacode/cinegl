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
