import * as THREE from 'three';
import { parseHex } from '../canvas.js';

/**
 * Glass panel drawn analytically (rounded-rect SDF), so edges stay razor sharp at any
 * resolution: tinted translucent fill, top-lit rim, title-bar hairline and a slow sheen.
 */
export class GlassPanel {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;

  constructor(
    readonly width: number,
    readonly height: number,
    opts: { fill: string; accent: string; radius?: number; barHeight?: number; rim?: number },
  ) {
    const fill = parseHex(opts.fill);
    const accent = parseHex(opts.accent);
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      uniforms: {
        uSize: { value: new THREE.Vector2(width, height) },
        uRadius: { value: opts.radius ?? 0.2 },
        uBar: { value: opts.barHeight ?? 0 },
        uFill: { value: new THREE.Color().setRGB(fill.r / 255, fill.g / 255, fill.b / 255, THREE.SRGBColorSpace) },
        uFillAlpha: { value: fill.a },
        uAccent: { value: new THREE.Color().setRGB(accent.r / 255, accent.g / 255, accent.b / 255, THREE.SRGBColorSpace) },
        uRim: { value: opts.rim ?? 1 },
        uSheen: { value: -10 },
        uOpacity: { value: 1 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vP;
        uniform vec2 uSize;
        void main() { vP = (uv - 0.5) * uSize; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        varying vec2 vP;
        uniform vec2 uSize; uniform float uRadius; uniform float uBar;
        uniform vec3 uFill; uniform float uFillAlpha; uniform vec3 uAccent;
        uniform float uRim; uniform float uSheen; uniform float uOpacity;
        float sdRound(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
        void main() {
          vec2 half_ = uSize * 0.5;
          float d = sdRound(vP, half_, uRadius);
          float aa = fwidth(d) * 1.2;
          float inside = smoothstep(aa, -aa, d);
          if (inside <= 0.0) discard;
          float yN = vP.y / half_.y;              // -1 bottom .. 1 top
          vec3 col = uFill * (0.92 + 0.22 * (yN * 0.5 + 0.5));
          float alpha = uFillAlpha;
          // title bar: slightly lifted, separated by a hairline
          float barY = half_.y - uBar;
          if (uBar > 0.0) {
            float inBar = step(barY, vP.y);
            col += inBar * 0.025;
            float hair = smoothstep(aa * 1.5, 0.0, abs(vP.y - barY));
            col = mix(col, vec3(1.0), hair * 0.07);
          }
          // rim: hairline border, brighter on top edge, accent tint on the lower-left
          float rimW = 0.012;
          float rim = smoothstep(-rimW - aa, -rimW, d) * inside;
          float topLight = 0.35 + 0.65 * smoothstep(-0.4, 1.0, yN);
          vec3 rimCol = mix(uAccent * 1.3, vec3(1.0), smoothstep(-0.6, 0.4, yN + vP.x / half_.x * 0.3));
          col = mix(col, rimCol, rim * 0.55 * topLight * uRim);
          alpha = max(alpha, rim * 0.6 * topLight * uRim);
          // faint inner glow along edges gives the glass thickness
          float edge = exp(d * 9.0) * inside;
          col += vec3(0.6, 0.65, 0.8) * edge * 0.05;
          // diagonal sheen sweeping across the glass
          float s = (vP.x + vP.y * 0.7) / half_.x - uSheen;
          float sheen = exp(-s * s * 18.0) * 0.028 + exp(-s * s * 220.0) * 0.022;
          col += vec3(sheen);
          alpha = min(1.0, alpha + sheen * 0.6);
          gl_FragColor = vec4(col, alpha * inside * uOpacity);
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
  }

  set opacity(v: number) {
    this.mesh.material.uniforms['uOpacity']!.value = v;
  }

  set sheen(v: number) {
    this.mesh.material.uniforms['uSheen']!.value = v;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/** Soft blurred shape behind a panel: drop shadow (normal blend) or colored halo (additive). */
export function softShadow(
  width: number,
  height: number,
  opts: { color: THREE.Color; spread: number; strength: number; additive?: boolean; radius?: number },
): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  const w = width + opts.spread * 2;
  const h = height + opts.spread * 2;
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: {
      uSize: { value: new THREE.Vector2(w, h) },
      uInner: { value: new THREE.Vector2(width / 2, height / 2) },
      uRadius: { value: opts.radius ?? 0.25 },
      uSpread: { value: opts.spread },
      uColor: { value: opts.color },
      uStrength: { value: opts.strength },
      uOpacity: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vP; uniform vec2 uSize;
      void main() { vP = (uv - 0.5) * uSize; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec2 vP; uniform vec2 uInner; uniform float uRadius; uniform float uSpread;
      uniform vec3 uColor; uniform float uStrength; uniform float uOpacity;
      float sdRound(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
      void main() {
        float d = sdRound(vP, uInner, uRadius);
        float a = 1.0 - smoothstep(-uSpread * 0.35, uSpread, d);
        a = a * a * uStrength * uOpacity;
        ${opts.additive ? 'gl_FragColor = vec4(uColor * a, 1.0);' : 'gl_FragColor = vec4(uColor, a);'}
      }`,
  });
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
}
