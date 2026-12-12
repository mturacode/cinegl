import * as THREE from 'three';
import type { CodeMorphClip } from '../../scene/schema.js';
import { clipPose, diffTokens, morphLayout, tokenize, type Token, type TokenDiff, type TokenKind } from '../../scene/timeline.js';
import { clamp01 } from '../../scene/easing.js';
import { CanvasPlane, hexToRgba } from '../canvas.js';
import { MONO, SANS } from '../fonts.js';
import { GlassPanel, softShadow } from './panel.js';
import { applyPose, disposeGroup, setOpacity, type ClipContext, type ClipRuntime } from './base.js';

const SYNTAX: Record<TokenKind, string> = {
  keyword: '#c4a7ff',
  type: '#7ee7c7',
  ident: '#e6edf3',
  number: '#ffb86b',
  string: '#a5d6ff',
  comment: '#6e7681',
  punct: '#8b949e',
  ws: '#000000',
};

const BAR = 0.46;
const PAD = 0.38;

/** Code panel whose tokens glide from `from` to `to`, keyed by an LCS token diff. */
export class CodeMorphRuntime implements ClipRuntime {
  readonly group = new THREE.Group();
  private readonly panel: GlassPanel | null;
  private readonly shadow: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> | null;
  private readonly code: CanvasPlane;
  private readonly a: Token[];
  private readonly b: Token[];
  private readonly diff: TokenDiff;
  private readonly cw: number;
  private lastKey = '';

  constructor(
    private readonly spec: CodeMorphClip,
    ctx: ClipContext,
    order: number,
  ) {
    const [w, h] = spec.size;
    this.a = tokenize(spec.from);
    this.b = tokenize(spec.to);
    this.diff = diffTokens(this.a, this.b);
    if (spec.panel) {
      this.shadow = softShadow(w, h, { color: new THREE.Color(0, 0, 0), spread: 0.9, strength: 0.7 });
      this.shadow.position.set(0.05, -0.3, -0.35);
      this.shadow.renderOrder = order;
      this.panel = new GlassPanel(w, h, { fill: '#0b0f17bf', accent: '#a78bfa', radius: 0.2, barHeight: spec.title ? BAR : 0 });
      this.panel.mesh.renderOrder = order + 1;
      this.group.add(this.shadow, this.panel.mesh);
    } else {
      this.shadow = null;
      this.panel = null;
    }
    this.code = new CanvasPlane(w, h, ctx.pxPerUnit);
    this.code.mesh.position.z = 0.003;
    this.code.mesh.renderOrder = order + 2;
    this.code.font(400, spec.fontSize, MONO);
    this.cw = this.code.measure('M');
    this.group.add(this.code.mesh);
  }

  update(t: number): void {
    const { spec } = this;
    const pose = clipPose(spec, t);
    applyPose(this.group, spec, pose);
    if (!this.group.visible) return;
    const alpha = pose.alpha * spec.opacity;
    if (this.panel) this.panel.opacity = alpha;
    if (this.shadow) setOpacity(this.shadow.material, alpha);
    setOpacity(this.code.mesh.material, alpha);
    if (this.panel) this.panel.sheen = -2.2 + ((pose.local * 0.42) % 4.4);
    const p = clamp01((pose.local - spec.morphAt) / spec.morphDuration);
    this.draw(p);
  }

  private draw(p: number): void {
    const key = p.toFixed(4);
    if (key === this.lastKey) return;
    this.lastKey = key;
    const { spec } = this;
    const c = this.code.begin();
    if (spec.title) {
      this.code.font(500, 0.15, SANS);
      c.fillStyle = 'rgba(125,133,144,0.95)';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      this.code.text(spec.title, spec.size[0] / 2, BAR / 2);
    }
    const top = (spec.title ? BAR : 0) + PAD + spec.fontSize;
    const lineH = spec.fontSize * 1.7;
    c.textAlign = 'left';
    c.textBaseline = 'alphabetic';
    this.code.font(400, spec.fontSize, MONO);
    for (const g of morphLayout(this.a, this.b, this.diff, p)) {
      if (g.alpha <= 0.002) continue;
      c.globalAlpha = g.alpha;
      c.fillStyle = hexToRgba(SYNTAX[g.kind]);
      this.code.text(g.text, PAD + g.col * this.cw, top + g.line * lineH);
    }
    c.globalAlpha = 1;
    this.code.commit();
  }

  dispose(): void {
    this.code.dispose();
    this.panel?.dispose();
    disposeGroup(this.group);
  }
}
