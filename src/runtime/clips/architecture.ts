import * as THREE from 'three';
import type { ArchitectureClip } from '../../scene/schema.js';
import { clipPose, type Vec3 } from '../../scene/timeline.js';
import {
  archSchedule,
  autoLayout,
  bezier,
  curveLength,
  edgeCurve,
  edgeProgress,
  flowParticle,
  nodeReveal,
  type ArchSchedule,
} from '../../scene/architecture.js';
import { CanvasPlane, hexToRgba, threeColor } from '../canvas.js';
import { MONO, SANS } from '../fonts.js';
import { mulberry32 } from '../prng.js';
import { GlassPanel, softShadow } from './panel.js';
import { applyPose, disposeGroup, setOpacity, type ClipContext, type ClipRuntime } from './base.js';

const SEGMENTS = 64;
const RIBBON_HALF = 0.09;

interface Card {
  id: string;
  group: THREE.Group;
  base: Vec3;
  panel: GlassPanel;
  text: CanvasPlane;
  shadow: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  halo: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
}

interface Edge {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  curve: [Vec3, Vec3, Vec3, Vec3];
  length: number;
  label: CanvasPlane | null;
}

/**
 * Animated system diagram: glass cards joined by glowing curves, nodes springing in in edge order,
 * edges drawing on after their source, then particles flowing along every edge.
 * Everything per frame is a function of `t`; the PRNG only seeds particle phases once.
 */
export class ArchitectureRuntime implements ClipRuntime {
  readonly group = new THREE.Group();
  private readonly cards: Card[] = [];
  private readonly edges: Edge[] = [];
  private readonly schedule: ArchSchedule;
  private readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly phases: Float32Array;
  private readonly perEdge: number;

  constructor(
    private readonly spec: ArchitectureClip,
    ctx: ClipContext,
    order: number,
    index: number,
  ) {
    const ls = spec.labelSize;
    const subSize = ls * 0.62;
    const hasSub = spec.nodes.some((n) => n.sublabel);

    // one card size for the whole diagram: widest label decides
    const probe = new CanvasPlane(1, 1, ctx.pxPerUnit);
    let textW = 0;
    for (const n of spec.nodes) {
      probe.font(600, ls, SANS);
      textW = Math.max(textW, probe.measure(n.label));
      if (n.sublabel) {
        probe.font(400, subSize, MONO);
        textW = Math.max(textW, probe.measure(n.sublabel));
      }
    }
    // edge labels sit between columns: widen the column gap so the widest one never touches a card
    const edgeSize = ls * 0.6;
    let edgeLabelW = 0;
    probe.font(500, edgeSize, SANS);
    for (const e of spec.edges) if (e.label) edgeLabelW = Math.max(edgeLabelW, probe.measure(e.label) + edgeSize);
    probe.dispose();
    const cardW = Math.max(ls * 8, textW + ls * 3.4);
    const cardH = hasSub ? ls * 4.2 : ls * 3;
    const gapX = Math.max(spec.gap[0], edgeLabelW + 0.3);

    const pos = autoLayout(spec.nodes, spec.edges, { cardW, cardH, gapX, gapY: spec.gap[1] });
    const exitDur = spec.exit.type === 'none' ? 0 : spec.exit.duration;
    this.schedule = archSchedule(spec.nodes, spec.edges, {
      revealAt: spec.revealAt,
      edgeDuration: spec.edgeDuration,
      budget: Math.max(0.5, spec.duration - exitDur - 0.3),
    });

    const colorOf = new Map(spec.nodes.map((n) => [n.id, n.color ?? spec.accent]));

    for (const n of spec.nodes) {
      const color = colorOf.get(n.id)!;
      const group = new THREE.Group();
      const base = pos.get(n.id)!;
      group.position.set(...base);

      const shadow = softShadow(cardW, cardH, { color: new THREE.Color(0, 0, 0), spread: 0.45, strength: 0.5, radius: 0.16 });
      shadow.position.set(0.03, -0.12, -0.15);
      shadow.renderOrder = order;
      const halo = softShadow(cardW, cardH, {
        color: threeColor(color).multiplyScalar(0.35 * spec.glow),
        spread: 0.6,
        strength: 0.28,
        additive: true,
        radius: 0.16,
      });
      halo.position.z = -0.12;
      halo.renderOrder = order + 1;

      const panel = new GlassPanel(cardW, cardH, { fill: spec.card, accent: color, radius: 0.16 });
      panel.mesh.renderOrder = order + 4;

      const text = new CanvasPlane(cardW, cardH, ctx.pxPerUnit);
      text.mesh.position.z = 0.004;
      text.mesh.renderOrder = order + 5;
      const c = text.begin();
      // status LED in the node colour, top-left
      c.beginPath();
      c.arc(0.17, 0.17, 0.075, 0, Math.PI * 2);
      c.fillStyle = hexToRgba(color, 0.18);
      c.fill();
      c.beginPath();
      c.arc(0.17, 0.17, 0.036, 0, Math.PI * 2);
      c.fillStyle = hexToRgba(color);
      c.fill();
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      const labelY = n.sublabel ? cardH / 2 - ls * 0.5 : cardH / 2 + ls * 0.04;
      text.font(600, ls, SANS);
      c.fillStyle = '#eef1f6';
      text.text(n.label, cardW / 2, labelY);
      if (n.sublabel) {
        text.font(400, subSize, MONO);
        c.fillStyle = '#8b949e';
        text.text(n.sublabel, cardW / 2, cardH / 2 + ls * 0.72);
      }
      text.commit();

      group.add(shadow, halo, panel.mesh, text.mesh);
      this.group.add(group);
      this.cards.push({ id: n.id, group, base, panel, text, shadow, halo });
    }

    spec.edges.forEach((e) => {
      const curve = edgeCurve(pos.get(e.from)!, pos.get(e.to)!, cardW, cardH);
      const mesh = new THREE.Mesh(ribbon(curve), edgeMaterial(threeColor(colorOf.get(e.from)!), spec.glow));
      mesh.renderOrder = order + 2;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      let label: CanvasPlane | null = null;
      if (e.label) {
        const size = edgeSize;
        const probeL = new CanvasPlane(1, 1, ctx.pxPerUnit);
        probeL.font(500, size, SANS);
        const w = probeL.measure(e.label) + size;
        probeL.dispose();
        label = new CanvasPlane(w, size * 2, ctx.pxPerUnit);
        const lc = label.begin();
        lc.textAlign = 'center';
        lc.textBaseline = 'middle';
        label.font(500, size, SANS);
        lc.fillStyle = '#a3acb9';
        label.text(e.label, w / 2, size * 1.04);
        label.commit();
        const at = labelAnchor(curve, w, size);
        label.mesh.position.set(at[0], at[1], at[2] + 0.02);
        label.mesh.renderOrder = order + 6;
        this.group.add(label.mesh);
      }
      this.edges.push({ mesh, curve, length: curveLength(curve), label });
    });

    // flow particles: phases and sizes seeded once, positions recomputed from t every frame
    this.perEdge = spec.particles;
    const count = Math.max(1, spec.edges.length * this.perEdge);
    const rand = mulberry32((ctx.seed * 7919 + index * 104729 + 17) >>> 0);
    this.phases = new Float32Array(count);
    const sizes = new Float32Array(count);
    const colors = new Float32Array(count * 3);
    spec.edges.forEach((e, ei) => {
      const col = threeColor(colorOf.get(e.from)!);
      for (let k = 0; k < this.perEdge; k++) {
        const i = ei * this.perEdge + k;
        this.phases[i] = (k + rand() * 0.6) / this.perEdge;
        sizes[i] = 0.75 + rand() * 0.5;
        colors.set([col.r, col.g, col.b], i * 3);
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(count), 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    this.points = new THREE.Points(geo, particleMaterial(ctx.pxScale));
    this.points.frustumCulled = false;
    this.points.renderOrder = order + 3;
    this.group.add(this.points);
  }

  update(t: number): void {
    const { spec, schedule } = this;
    const pose = clipPose(spec, t);
    applyPose(this.group, spec, pose);
    if (!this.group.visible) return;
    const alpha = pose.alpha * spec.opacity;
    const local = pose.local;

    for (const card of this.cards) {
      const dt = local - schedule.node.get(card.id)!;
      const r = nodeReveal(dt);
      card.group.visible = r.alpha > 0.001;
      card.group.scale.setScalar(r.scale);
      card.group.position.set(card.base[0], card.base[1] + r.lift, card.base[2]);
      const a = alpha * r.alpha;
      card.panel.opacity = a;
      card.panel.sheen = -2.2 + ((Math.max(0, dt) * 0.5) % 4.4);
      setOpacity(card.text.mesh.material, a);
      setOpacity(card.shadow.material, a);
      setOpacity(card.halo.material, a);
    }

    const pos = this.points.geometry.getAttribute('position') as THREE.BufferAttribute;
    const alp = this.points.geometry.getAttribute('aAlpha') as THREE.BufferAttribute;
    this.edges.forEach((edge, ei) => {
      const win = schedule.edge[ei]!;
      const p = edgeProgress(local, win);
      edge.mesh.visible = p > 0;
      edge.mesh.material.uniforms['uDraw']!.value = p;
      edge.mesh.material.uniforms['uOpacity']!.value = alpha;
      if (edge.label) {
        const la = Math.min(1, Math.max(0, (p - 0.55) / 0.45));
        edge.label.mesh.visible = la > 0;
        setOpacity(edge.label.mesh.material, alpha * la);
      }
      for (let k = 0; k < this.perEdge; k++) {
        const i = ei * this.perEdge + k;
        const f = flowParticle(this.phases[i]!, local, win.end, spec.flowSpeed, edge.length);
        const q = bezier(edge.curve, f.u);
        pos.setXYZ(i, q[0], q[1], q[2] + 0.01);
        alp.setX(i, f.alpha);
      }
    });
    pos.needsUpdate = true;
    alp.needsUpdate = true;
    this.points.material.uniforms['uOpacity']!.value = alpha;
  }

  dispose(): void {
    for (const c of this.cards) {
      c.text.dispose();
      c.panel.dispose();
    }
    for (const e of this.edges) e.label?.dispose();
    this.points.geometry.dispose();
    this.points.material.dispose();
    disposeGroup(this.group);
  }
}

/**
 * Centre of an edge label: beside the curve's midpoint on the side the edge heads to (above for
 * level or rising edges, below for falling ones), pushed out by half the label's width when the
 * curve runs diagonally so the text does not sit on the line.
 */
function labelAnchor(curve: [Vec3, Vec3, Vec3, Vec3], w: number, size: number): Vec3 {
  const mid = bezier(curve, 0.5);
  const a = bezier(curve, 0.48);
  const b = bezier(curve, 0.52);
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  let nx = -(b[1] - a[1]) / len;
  let ny = (b[0] - a[0]) / len;
  const want = curve[3][1] - curve[0][1] < -1e-3 ? -1 : 1;
  if (ny * want < 0 || (Math.abs(ny) < 1e-6 && want > 0)) {
    nx = -nx;
    ny = -ny;
  }
  return [mid[0] + nx * (size * 0.9 + w / 2), mid[1] + ny * size * 1.05, mid[2]];
}

/** Flat ribbon along the curve (in the XY plane of the clip): aU runs 0..1 along it, aV -1..1 across. */
function ribbon(curve: [Vec3, Vec3, Vec3, Vec3]): THREE.BufferGeometry {
  const n = SEGMENTS + 1;
  const position = new Float32Array(n * 2 * 3);
  const aU = new Float32Array(n * 2);
  const aV = new Float32Array(n * 2);
  const index: number[] = [];
  for (let i = 0; i < n; i++) {
    const u = i / SEGMENTS;
    const p = bezier(curve, u);
    const a = bezier(curve, Math.max(0, u - 0.01));
    const b = bezier(curve, Math.min(1, u + 0.01));
    let tx = b[0] - a[0];
    let ty = b[1] - a[1];
    const len = Math.hypot(tx, ty);
    if (len > 1e-9) {
      tx /= len;
      ty /= len;
    } else {
      tx = 1;
      ty = 0;
    }
    for (let s = 0; s < 2; s++) {
      const side = s === 0 ? -1 : 1;
      const j = i * 2 + s;
      position[j * 3] = p[0] - ty * RIBBON_HALF * side;
      position[j * 3 + 1] = p[1] + tx * RIBBON_HALF * side;
      position[j * 3 + 2] = p[2];
      aU[j] = u;
      aV[j] = side;
    }
    if (i < SEGMENTS) {
      const k = i * 2;
      index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geo.setAttribute('aU', new THREE.BufferAttribute(aU, 1));
  geo.setAttribute('aV', new THREE.BufferAttribute(aV, 1));
  geo.setIndex(index);
  return geo;
}

// Shaders below only use exp, smoothstep with increasing edges, and clamps: nothing can produce NaN,
// which matters because bloom would smear a single NaN pixel over the whole frame.

function edgeMaterial(color: THREE.Color, glow: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { uColor: { value: color }, uDraw: { value: 0 }, uOpacity: { value: 1 }, uGlow: { value: glow } },
    vertexShader: /* glsl */ `
      attribute float aU; attribute float aV;
      varying float vU; varying float vV;
      void main() { vU = aU; vV = aV; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying float vU; varying float vV;
      uniform vec3 uColor; uniform float uDraw; uniform float uOpacity; uniform float uGlow;
      void main() {
        if (vU > uDraw) discard;
        float v = abs(vV);
        float core = 1.0 - smoothstep(0.1, 0.3, v);
        float halo = exp(-v * v * 5.0) * 0.2 * uGlow;
        float dh = (uDraw - vU) * 16.0;
        float head = exp(-dh * dh) * (1.0 - step(0.999, uDraw));
        float ends = smoothstep(0.0, 0.03, vU) * (1.0 - smoothstep(0.97, 1.0, vU));
        vec3 col = uColor * (core * 0.85 + halo) + (vec3(0.9) * core + uColor * halo * 3.0) * head;
        gl_FragColor = vec4(clamp(col, 0.0, 4.0) * ends * uOpacity, 1.0);
      }`,
  });
}

function particleMaterial(pxScale: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uPx: { value: pxScale }, uOpacity: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute float aAlpha; attribute float aSize; attribute vec3 aColor;
      uniform float uPx;
      varying float vA; varying vec3 vC;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = uPx * aSize * 14.0 * (12.0 / max(-mv.z, 1.0));
        vA = aAlpha; vC = aColor;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity; varying float vA; varying vec3 vC;
      void main() {
        if (vA <= 0.0) discard;
        vec2 c = gl_PointCoord - 0.5;
        float d2 = dot(c, c) * 4.0;
        float core = exp(-d2 * 16.0);
        float halo = exp(-d2 * 4.0) * 0.35;
        vec3 col = mix(vC, vec3(1.0), core * 0.6) * (core * 1.5 + halo);
        gl_FragColor = vec4(clamp(col, 0.0, 4.0) * vA * uOpacity, 1.0);
      }`,
  });
}
