import * as THREE from 'three';

/** Last pass, in display space: vignette, a touch of lateral chromatic aberration, frame-seeded grain. */
export const FinishShader = {
  name: 'CineglFinish',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uFrame: { value: 0 },
    uGrain: { value: 0.04 },
    uVignette: { value: 0.5 },
    uResolution: { value: new THREE.Vector2(1920, 1080) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uFrame;
    uniform float uGrain;
    uniform float uVignette;
    uniform vec2 uResolution;
    varying vec2 vUv;

    float hash(vec3 p) {
      p = fract(p * vec3(443.897, 441.423, 437.195));
      p += dot(p, p.yzx + 19.19);
      return fract((p.x + p.y) * p.z);
    }

    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      vec2 off = c * r2 * 0.006;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv - off).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv + off).b;

      float vig = smoothstep(0.95, 0.15, length(c * vec2(1.0, 0.82)) * 1.15);
      col *= mix(1.0, vig, uVignette);

      float n = hash(vec3(floor(vUv * uResolution), uFrame)) - 0.5;
      // grain is strongest in the midtones, like film, and doubles as dither against banding
      float lum = dot(col, vec3(0.299, 0.587, 0.114));
      col += n * uGrain * (0.35 + 0.65 * (1.0 - abs(lum - 0.4) * 1.4));
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }`,
};
