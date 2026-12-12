import * as THREE from 'three';
import type { Scene } from '../scene/schema.js';
import { mulberry32 } from './prng.js';
import { threeColor } from './canvas.js';

const MAX_BLOBS = 6;

const vertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const fragment = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uTime;
uniform float uAspect;
uniform vec3 uBase;
uniform vec3 uColors[${MAX_BLOBS}];
uniform vec4 uPaths[${MAX_BLOBS}];   // freqX, freqY, phaseX, phaseY
uniform float uRadius[${MAX_BLOBS}];
uniform int uCount;
uniform float uIntensity;
uniform float uCam;                  // camera parallax offset

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return v;
}

void main() {
  vec2 p = vec2((vUv.x - 0.5) * uAspect, vUv.y - 0.5);
  p.x += uCam;
  // slow domain warp keeps the blobs organic instead of perfect circles
  vec2 w = vec2(fbm(p * 1.6 + uTime * 0.05), fbm(p * 1.6 - uTime * 0.04 + 9.0)) - 0.5;
  vec2 q = p + w * 0.35;

  vec3 col = uBase;
  vec3 acc = vec3(0.0);
  float wsum = 0.0;
  for (int i = 0; i < ${MAX_BLOBS}; i++) {
    if (i >= uCount) break;
    vec4 path = uPaths[i];
    vec2 c = vec2(sin(uTime * path.x + path.z) * 0.55 * uAspect, cos(uTime * path.y + path.w) * 0.38);
    float d = length(q - c);
    float k = exp(-d * d / (uRadius[i] * uRadius[i]));
    acc += uColors[i] * k;
    wsum += k;
  }
  // soft-light the blob field onto the base, never brighter than the blob colors
  vec3 field = acc / max(wsum, 1.0);
  col = mix(col, field, clamp(wsum, 0.0, 1.0) * uIntensity);
  // faint horizon band of light, Linear-style
  float band = exp(-pow((vUv.y - 0.38) * 3.2, 2.0)) * 0.06 * uIntensity;
  col += field * band;
  gl_FragColor = vec4(col, 1.0);
}`;

export class MeshGradient {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly material: THREE.ShaderMaterial;
  private readonly speed: number;

  constructor(spec: Scene['background'], seed: number, aspect: number) {
    const rand = mulberry32(seed * 7919 + 13);
    const colors = Array.from({ length: MAX_BLOBS }, (_, i) => threeColor(spec.colors[i % spec.colors.length]!));
    const paths = Array.from(
      { length: MAX_BLOBS },
      () => new THREE.Vector4(0.6 + rand() * 0.8, 0.5 + rand() * 0.9, rand() * Math.PI * 2, rand() * Math.PI * 2),
    );
    const radius = Array.from({ length: MAX_BLOBS }, () => 0.32 + rand() * 0.22);
    this.speed = spec.speed;
    this.material = new THREE.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      uniforms: {
        uTime: { value: 0 },
        uAspect: { value: aspect },
        uBase: { value: threeColor(spec.base) },
        uColors: { value: colors },
        uPaths: { value: paths },
        uRadius: { value: radius },
        uCount: { value: spec.colors.length },
        uIntensity: { value: spec.intensity },
        uCam: { value: 0 },
      },
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  update(t: number, cameraX: number): void {
    this.material.uniforms['uTime']!.value = t * this.speed * 4;
    this.material.uniforms['uCam']!.value = cameraX * 0.015;
  }

  dispose(): void {
    this.material.dispose();
  }
}

/** Seeded dust that drifts through the volume. Positions are a pure function of t. */
export class Particles {
  readonly points: THREE.Points;
  private readonly material: THREE.ShaderMaterial;

  constructor(count: number, seed: number, accent: THREE.Color, pxScale: number) {
    const rand = mulberry32(seed * 104729 + 7);
    const base = new Float32Array(count * 3);
    const vel = new Float32Array(count * 3);
    const meta = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      base[i * 3] = (rand() - 0.5) * 26;
      base[i * 3 + 1] = (rand() - 0.5) * 14;
      base[i * 3 + 2] = -14 + rand() * 18;
      vel[i * 3] = (rand() - 0.5) * 0.06;
      vel[i * 3 + 1] = 0.02 + rand() * 0.05;
      vel[i * 3 + 2] = (rand() - 0.5) * 0.04;
      meta[i * 2] = rand(); // size / brightness
      meta[i * 2 + 1] = rand() * Math.PI * 2; // twinkle phase
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(base, 3));
    geo.setAttribute('aVel', new THREE.BufferAttribute(vel, 3));
    geo.setAttribute('aMeta', new THREE.BufferAttribute(meta, 2));
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      uniforms: { uTime: { value: 0 }, uColor: { value: accent }, uPx: { value: pxScale } },
      vertexShader: /* glsl */ `
        attribute vec3 aVel; attribute vec2 aMeta;
        uniform float uTime; uniform float uPx;
        varying float vAlpha; varying float vHot;
        void main() {
          vec3 p = position + aVel * uTime;
          p.y = mod(p.y + 7.0, 14.0) - 7.0;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float depth = -mv.z;
          gl_PointSize = uPx * (1.2 + aMeta.x * 2.6) * (12.0 / max(depth, 1.0));
          float tw = 0.55 + 0.45 * sin(uTime * (0.6 + aMeta.x) + aMeta.y);
          vAlpha = tw * smoothstep(40.0, 8.0, depth) * smoothstep(1.0, 4.0, depth);
          vHot = step(0.93, aMeta.x);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; varying float vAlpha; varying float vHot;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float d = length(c);
          float a = smoothstep(0.5, 0.0, d);
          a *= a;
          vec3 col = mix(vec3(0.75, 0.8, 1.0), uColor, 0.5) * (0.35 + vHot * 1.6);
          gl_FragColor = vec4(col * a * vAlpha, 1.0);
        }`,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
  }

  update(t: number): void {
    this.material.uniforms['uTime']!.value = t;
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.material.dispose();
  }
}
