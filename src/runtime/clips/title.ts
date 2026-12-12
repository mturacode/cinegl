import * as THREE from 'three';
import type { TitleClip } from '../../scene/schema.js';
import { clipPose } from '../../scene/timeline.js';
import { clamp01, ease } from '../../scene/easing.js';
import { CanvasPlane, hexToRgba } from '../canvas.js';
import { SANS } from '../fonts.js';
import { applyPose, disposeGroup, setOpacity, type ClipContext, type ClipRuntime } from './base.js';

const TRACKING = -0.028; // em; tight tracking reads as "designed" at display sizes
const SWEEP = 1.3;

/**
 * Display title. Characters enter one by one (rise + unblur), then a single light
 * sweep crosses the word. HDR tint above the bloom threshold gives it a soft glow.
 */
export class TitleRuntime implements ClipRuntime {
  readonly group = new THREE.Group();
  private readonly plane: CanvasPlane;
  private readonly chars: string[];
  private readonly xs: number[];
  private readonly textW: number;
  private readonly padX: number;
  private readonly lineTop: number;
  private readonly subY: number;
  private readonly enterEnd: number;
  private lastKey = '';

  constructor(
    private readonly spec: TitleClip,
    ctx: ClipContext,
    order: number,
  ) {
    const probe = new CanvasPlane(1, 1, ctx.pxPerUnit);
    probe.font(spec.weight, spec.size, SANS);
    this.chars = Array.from(spec.text);
    const ls = TRACKING * spec.size;
    this.xs = [];
    let prefix = '';
    this.chars.forEach((ch, i) => {
      this.xs.push(probe.measure(prefix) + i * ls);
      prefix += ch;
    });
    this.textW = probe.measure(spec.text) + (this.chars.length - 1) * ls;
    let subW = 0;
    if (spec.subtitle) {
      probe.font(400, spec.subtitleSize, SANS);
      subW = probe.measure(spec.subtitle);
    }
    probe.dispose();

    this.padX = spec.size * 0.6;
    const w = Math.max(this.textW, subW) + this.padX * 2;
    this.lineTop = spec.size * 0.45;
    const titleH = spec.size * 1.25;
    this.subY = this.lineTop + titleH + spec.subtitleSize * 1.35;
    const h = this.lineTop + titleH + (spec.subtitle ? spec.subtitleSize * 2.4 : 0) + spec.size * 0.35;
    this.plane = new CanvasPlane(w, h, ctx.pxPerUnit);
    this.plane.mesh.renderOrder = order;
    // anchor: the title's visual centre sits on spec.position
    this.plane.mesh.position.y = h / 2 - (this.lineTop + titleH * 0.55);
    if (spec.align === 'left') this.plane.mesh.position.x = w / 2 - this.padX;
    this.plane.mesh.material.color.setScalar(1 + spec.glow * 0.35);
    this.group.add(this.plane.mesh);
    this.enterEnd = spec.enter.type === 'none' ? 0 : spec.enter.duration + this.chars.length * spec.stagger;
  }

  update(t: number): void {
    const { spec } = this;
    const pose = clipPose(spec, t);
    const exiting = pose.exit > 0;
    // characters handle the entrance themselves; the group only moves for the exit
    applyPose(this.group, spec, exiting ? pose : { ...pose, alpha: pose.active ? 1 : 0, dx: 0, dy: 0, scale: 1 });
    if (!this.group.visible) return;
    setOpacity(this.plane.mesh.material, (exiting ? pose.alpha : 1) * spec.opacity);
    this.draw(pose.local);
  }

  private charProgress(i: number, local: number): number {
    const { spec } = this;
    if (spec.enter.type === 'none') return 1;
    return ease(spec.enter.ease, (local - i * spec.stagger) / spec.enter.duration);
  }

  private draw(local: number): void {
    const { spec } = this;
    const sweepT = clamp01((local - this.enterEnd + 0.15) / SWEEP);
    const subP = spec.subtitle ? ease('easeOutCubic', (local - this.enterEnd * 0.55) / 0.9) : 1;
    const settled = local >= this.enterEnd && sweepT >= 1 && subP >= 1;
    const key = settled ? 'settled' : `${Math.round(local * 240)}`;
    if (key === this.lastKey) return;
    this.lastKey = key;

    const c = this.plane.begin();
    const px = this.plane.px;
    const base = this.lineTop + spec.size * 0.95;
    const x0 = spec.align === 'left' ? this.padX : (this.plane.width - this.textW) / 2;

    // glyphs are drawn in pixel space (see CanvasPlane.text), so the gradient is too
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    let fill: string | CanvasGradient = hexToRgba(spec.color);
    if (spec.gradient) {
      const g = c.createLinearGradient(x0 * px, 0, (x0 + this.textW) * px, 0);
      g.addColorStop(0, spec.gradient[0]);
      g.addColorStop(1, spec.gradient[1]);
      fill = g;
    }
    this.plane.font(spec.weight, spec.size, SANS);
    c.textBaseline = 'alphabetic';
    c.textAlign = 'left';
    c.fillStyle = fill;
    const rise = spec.enter.type === 'drop' ? -1 : spec.enter.type === 'rise' ? 1 : 0.4;
    this.chars.forEach((ch, i) => {
      const p = this.charProgress(i, local);
      if (p <= 0) return;
      c.globalAlpha = p;
      c.filter = p < 1 ? `blur(${((1 - p) * spec.size * 0.12 * px).toFixed(2)}px)` : 'none';
      c.fillText(ch, (x0 + this.xs[i]!) * px, (base + (1 - p) * spec.size * 0.38 * rise) * px);
    });
    c.restore();
    c.filter = 'none';
    c.globalAlpha = 1;

    // one light sweep after the entrance, clipped to the glyphs
    if (sweepT > 0 && sweepT < 1) {
      c.save();
      c.globalCompositeOperation = 'source-atop';
      const cx = x0 - spec.size + (this.textW + spec.size * 2) * ease('easeInOutCubic', sweepT);
      const g = c.createLinearGradient(cx - spec.size * 0.9, 0, cx + spec.size * 0.9, 0);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.5, 'rgba(255,255,255,0.5)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g;
      c.fillRect(cx - spec.size, 0, spec.size * 2, this.subY - spec.subtitleSize);
      c.restore();
    }

    if (spec.subtitle && subP > 0) {
      c.globalAlpha = subP;
      this.plane.font(400, spec.subtitleSize, SANS);
      c.fillStyle = hexToRgba(spec.subtitleColor);
      c.textAlign = spec.align === 'left' ? 'left' : 'center';
      const sx = spec.align === 'left' ? this.padX : this.plane.width / 2;
      this.plane.text(spec.subtitle, sx, this.subY + (1 - subP) * spec.subtitleSize * 0.6);
      c.globalAlpha = 1;
    }
    this.plane.commit();
  }

  dispose(): void {
    this.plane.dispose();
    disposeGroup(this.group);
  }
}
