import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import type { ClipSpec, Scene } from '../scene/schema.js';
import { frameCount as countFrames } from '../scene/schema.js';
import { drift, sampleCamera } from '../scene/timeline.js';
import { MeshGradient, Particles } from './background.js';
import { FinishShader } from './finish.js';
import { loadFonts } from './fonts.js';
import { threeColor } from './canvas.js';
import type { ClipContext, ClipRuntime } from './clips/base.js';
import { TerminalRuntime } from './clips/terminal.js';
import { TitleRuntime } from './clips/title.js';
import { CodeMorphRuntime } from './clips/codeMorph.js';
import { BadgeRuntime } from './clips/badge.js';
import { ArchitectureRuntime } from './clips/architecture.js';

export interface EngineOptions {
  /** output size multiplier; 0.5 renders 960x540 for a 1080p scene with identical layout */
  scale?: number;
}

export interface Engine {
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly frameCount: number;
  /** Draw frame n. Pure in (scene, n): no clocks, no rAF, no randomness outside the seed. */
  renderFrame(frame: number): void;
  dispose(): void;
}

/** Canvas texture density at scale 1. Text stays crisp up to ~1.6x on-screen magnification. */
const PX_PER_UNIT = 300;

export async function createEngine(canvas: HTMLCanvasElement, scene: Scene, opts: EngineOptions = {}): Promise<Engine> {
  await loadFonts();
  const scale = opts.scale ?? 1;
  const width = Math.max(2, Math.round(scene.meta.width * scale));
  const height = Math.max(2, Math.round(scene.meta.height * scale));
  const { fps, seed } = scene.meta;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;

  const aspect = width / height;
  const bg = new MeshGradient(scene.background, seed, aspect);
  const world = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(scene.camera.fov, aspect, 0.1, 200);

  const firstAccent = scene.clips.find((c) => c.type === 'terminal3d');
  const accent = threeColor(firstAccent?.type === 'terminal3d' ? firstAccent.theme.accent : '#a78bfa');
  const particles = scene.background.particles > 0 ? new Particles(scene.background.particles, seed, accent, height / 1080) : null;
  if (particles) world.add(particles.points);

  const ctx: ClipContext = { pxPerUnit: PX_PER_UNIT * Math.max(scale, 0.5), seed, fps, pxScale: height / 1080 };
  const clips: ClipRuntime[] = scene.clips.map((spec, i) => buildClip(spec, ctx, 10 + i * 10, i));
  for (const c of clips) world.add(c.group);

  // MSAA half-float target: HDR headroom for bloom, smooth geometry edges
  const target = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.setPixelRatio(1);
  composer.setSize(width, height);
  composer.addPass(new RenderPass(bg.scene, bg.camera));
  const main = new RenderPass(world, camera);
  main.clear = false;
  composer.addPass(main);
  if (scene.bloom) {
    const bloom = new UnrealBloomPass(new THREE.Vector2(width, height), scene.bloom.strength, scene.bloom.radius, scene.bloom.threshold);
    // three's default knee (0.01) passes anything barely over the threshold at full brightness, which
    // burns plain white text. A wide knee makes bloom proportional to how far a pixel goes past it.
    (bloom.highPassUniforms as Record<string, THREE.IUniform<number>>)['smoothWidth']!.value = 0.6;
    composer.addPass(bloom);
  }
  composer.addPass(new OutputPass());
  const finish = new ShaderPass(FinishShader);
  finish.uniforms['uGrain']!.value = scene.background.grain;
  finish.uniforms['uVignette']!.value = scene.background.vignette;
  finish.uniforms['uResolution']!.value = new THREE.Vector2(width, height);
  composer.addPass(finish);

  const lookAt = new THREE.Vector3();
  const total = countFrames(scene);

  function renderFrame(frame: number): void {
    const f = Math.max(0, Math.min(total - 1, Math.floor(frame)));
    const t = f / fps;
    const cam = sampleCamera(scene.camera.keyframes, t, scene.camera.fov);
    const d = drift(t, seed, scene.camera.drift);
    camera.position.set(cam.position[0] + d[0], cam.position[1] + d[1], cam.position[2] + d[2]);
    lookAt.set(cam.lookAt[0] + d[0] * 0.4, cam.lookAt[1] + d[1] * 0.4, cam.lookAt[2]);
    camera.lookAt(lookAt);
    if (camera.fov !== cam.fov) {
      camera.fov = cam.fov;
      camera.updateProjectionMatrix();
    }
    bg.update(t, camera.position.x);
    particles?.update(t);
    for (const c of clips) c.update(t);
    finish.uniforms['uFrame']!.value = f % 997;
    composer.render(1 / fps);
  }

  camera.updateProjectionMatrix();

  return {
    width,
    height,
    fps,
    frameCount: total,
    renderFrame,
    dispose() {
      for (const c of clips) c.dispose();
      particles?.dispose();
      bg.dispose();
      composer.dispose();
      target.dispose();
      renderer.dispose();
    },
  };
}

function buildClip(spec: ClipSpec, ctx: ClipContext, order: number, index: number): ClipRuntime {
  switch (spec.type) {
    case 'terminal3d':
      return new TerminalRuntime(spec, ctx, order);
    case 'title':
      return new TitleRuntime(spec, ctx, order);
    case 'codeMorph':
      return new CodeMorphRuntime(spec, ctx, order);
    case 'badge':
      return new BadgeRuntime(spec, ctx, order);
    case 'architecture':
      return new ArchitectureRuntime(spec, ctx, order, index);
  }
}
