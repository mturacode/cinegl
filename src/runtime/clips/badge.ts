import * as THREE from 'three';
import type { BadgeClip } from '../../scene/schema.js';
import { clipPose } from '../../scene/timeline.js';
import { CanvasPlane, hexToRgba, roundRect } from '../canvas.js';
import { MONO } from '../fonts.js';
import { applyPose, disposeGroup, setOpacity, type ClipContext, type ClipRuntime } from './base.js';

/** Pill with a hairline border, an accent icon and monospace label: the "npx ..." chip. */
export class BadgeRuntime implements ClipRuntime {
  readonly group = new THREE.Group();
  private readonly plane: CanvasPlane;

  constructor(
    private readonly spec: BadgeClip,
    ctx: ClipContext,
    order: number,
  ) {
    const s = spec.size;
    const probe = new CanvasPlane(1, 1, ctx.pxPerUnit);
    probe.font(400, s, MONO);
    const textW = probe.measure(spec.text);
    const iconW = spec.icon ? probe.measure(spec.icon) + s * 0.6 : 0;
    probe.dispose();
    const padX = s * 1.1;
    const h = s * 2.5;
    const w = textW + iconW + padX * 2;
    const margin = 0.06;
    this.plane = new CanvasPlane(w + margin * 2, h + margin * 2, ctx.pxPerUnit);
    this.plane.mesh.renderOrder = order;

    const c = this.plane.begin();
    roundRect(c, margin, margin, w, h, h / 2);
    const fillG = c.createLinearGradient(0, margin, 0, margin + h);
    fillG.addColorStop(0, 'rgba(255,255,255,0.075)');
    fillG.addColorStop(1, 'rgba(255,255,255,0.025)');
    c.fillStyle = fillG;
    c.fill();
    c.lineWidth = 0.012;
    const strokeG = c.createLinearGradient(0, margin, 0, margin + h);
    strokeG.addColorStop(0, 'rgba(255,255,255,0.28)');
    strokeG.addColorStop(1, hexToRgba(spec.accent, 0.22));
    c.strokeStyle = strokeG;
    c.stroke();
    c.textBaseline = 'middle';
    c.textAlign = 'left';
    const cy = margin + h / 2 + s * 0.04;
    let x = margin + padX;
    if (spec.icon) {
      this.plane.font(600, s, MONO);
      c.fillStyle = hexToRgba(spec.accent);
      this.plane.text(spec.icon, x, cy);
      x += iconW;
    }
    this.plane.font(400, s, MONO);
    c.fillStyle = hexToRgba(spec.color);
    this.plane.text(spec.text, x, cy);
    this.plane.commit();
    this.group.add(this.plane.mesh);
  }

  update(t: number): void {
    const pose = clipPose(this.spec, t);
    applyPose(this.group, this.spec, pose);
    setOpacity(this.plane.mesh.material, pose.alpha * this.spec.opacity);
  }

  dispose(): void {
    this.plane.dispose();
    disposeGroup(this.group);
  }
}
