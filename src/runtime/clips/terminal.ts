import * as THREE from 'three';
import type { TerminalClip } from '../../scene/schema.js';
import { clipPose, cursorOn, typingState, type TypingState } from '../../scene/timeline.js';
import { ease } from '../../scene/easing.js';
import { CanvasPlane, hexToRgba, threeColor } from '../canvas.js';
import { MONO, SANS } from '../fonts.js';
import { GlassPanel, softShadow } from './panel.js';
import { applyPose, disposeGroup, setOpacity, type ClipContext, type ClipRuntime } from './base.js';

const BAR = 0.46;
const PAD_X = 0.36;
const LINE_FADE = 0.22;

export class TerminalRuntime implements ClipRuntime {
  readonly group = new THREE.Group();
  private readonly panel: GlassPanel;
  private readonly chrome: CanvasPlane;
  private readonly text: CanvasPlane;
  private readonly cursor: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly shadow: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly halo: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly cw: number;
  private readonly lineH: number;
  private readonly rows: number;
  private lastKey = '';

  constructor(
    private readonly spec: TerminalClip,
    ctx: ClipContext,
    order: number,
  ) {
    const [w, h] = spec.size;
    const theme = spec.theme;

    this.shadow = softShadow(w, h, { color: new THREE.Color(0, 0, 0), spread: 0.9, strength: 0.75 });
    this.shadow.position.set(0.05, -0.32, -0.35);
    this.shadow.renderOrder = order;

    this.halo = softShadow(w, h, { color: threeColor(theme.accent).multiplyScalar(0.55 * spec.glow), spread: 1.4, strength: 0.32, additive: true });
    this.halo.position.set(0, -0.1, -0.3);
    this.halo.renderOrder = order + 1;

    this.panel = new GlassPanel(w, h, { fill: theme.background, accent: theme.accent, radius: 0.2, barHeight: BAR });
    this.panel.mesh.renderOrder = order + 2;

    this.chrome = new CanvasPlane(w, h, ctx.pxPerUnit);
    this.chrome.mesh.position.z = 0.002;
    this.chrome.mesh.renderOrder = order + 3;
    this.drawChrome();

    this.text = new CanvasPlane(w, h, ctx.pxPerUnit);
    this.text.mesh.position.z = 0.004;
    this.text.mesh.renderOrder = order + 4;

    this.text.font(400, spec.fontSize, MONO);
    this.cw = this.text.measure('M');
    this.lineH = spec.fontSize * 1.72;
    this.rows = Math.max(1, Math.floor((h - BAR - 0.5) / this.lineH));

    const cursorMat = new THREE.MeshBasicMaterial({
      color: threeColor(theme.accent).multiplyScalar(2.4),
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    this.cursor = new THREE.Mesh(new THREE.PlaneGeometry(this.cw * 0.92, spec.fontSize * 1.28), cursorMat);
    this.cursor.position.z = 0.006;
    this.cursor.renderOrder = order + 5;

    this.group.add(this.shadow, this.halo, this.panel.mesh, this.chrome.mesh, this.text.mesh, this.cursor);
  }

  private drawChrome(): void {
    const { spec } = this;
    const [w] = spec.size;
    const c = this.chrome.begin();
    const dots = ['#ff5f57', '#febc2e', '#28c840'];
    dots.forEach((col, i) => {
      c.beginPath();
      c.arc(0.3 + i * 0.22, BAR / 2, 0.062, 0, Math.PI * 2);
      c.fillStyle = hexToRgba(col, 0.82);
      c.fill();
    });
    this.chrome.font(500, 0.15, SANS);
    c.fillStyle = hexToRgba(spec.theme.dim, 0.95);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    this.chrome.text(spec.title, w / 2, BAR / 2 + 0.005);
    this.chrome.commit();
  }

  update(t: number): void {
    const { spec } = this;
    const pose = clipPose(spec, t);
    applyPose(this.group, spec, pose);
    if (!this.group.visible) return;
    const alpha = pose.alpha * spec.opacity;
    this.panel.opacity = alpha;
    setOpacity(this.chrome.mesh.material, alpha);
    setOpacity(this.text.mesh.material, alpha);
    setOpacity(this.shadow.material, alpha);
    setOpacity(this.halo.material, alpha);
    // sheen crosses the glass once during the entrance, then again slowly
    this.panel.sheen = -2.2 + ((pose.local * 0.42) % 4.4);

    const state = typingState(spec.lines, pose.local);
    this.drawText(state, pose.local);
    this.placeCursor(state, pose.local, alpha);
  }

  private layout(state: TypingState): { first: number } {
    const started = state.lines.filter((l) => l.started).length;
    const needed = started + (this.trailingPrompt(state) ? 1 : 0);
    return { first: Math.max(0, needed - this.rows) };
  }

  private trailingPrompt(state: TypingState): boolean {
    const last = state.lines[state.lines.length - 1];
    const spec = this.spec.lines[this.spec.lines.length - 1];
    return !!last && !!spec && last.done && !spec.prompt;
  }

  private drawText(state: TypingState, local: number): void {
    const { spec } = this;
    const { first } = this.layout(state);
    const fades = state.lines.map((l) => (l.started ? Math.min(1, (local - l.start) / LINE_FADE) : 0));
    const idle = state.cursorLine < 0;
    const key = `${first}|${state.lines.map((l, i) => `${l.visible}:${fades[i]!.toFixed(2)}`).join(',')}|${this.trailingPrompt(state)}|${idle}`;
    if (key === this.lastKey) return;
    this.lastKey = key;

    const c = this.text.begin();
    c.textBaseline = 'alphabetic';
    c.textAlign = 'center';
    const theme = spec.theme;
    let row = 0;
    state.lines.forEach((ls, i) => {
      if (!ls.started || i < first) return;
      const line = spec.lines[i]!;
      const f = line.prompt ? 1 : ease('easeOutCubic', fades[i]!);
      const y = this.baseline(row) + (1 - f) * 0.07;
      c.globalAlpha = f;
      let col = 0;
      if (line.prompt) {
        this.glyphs(c, spec.prompt, col, y, theme.accent, 600);
        col += Array.from(spec.prompt).length + 1;
      }
      const chars = Array.from(line.text).slice(0, ls.visible).join('');
      this.glyphs(c, chars, col, y, line.color ?? (line.prompt ? theme.foreground : theme.dim), line.prompt ? 600 : 400);
      row++;
    });
    if (this.trailingPrompt(state) || idle) {
      c.globalAlpha = 1;
      this.glyphs(c, spec.prompt, 0, this.baseline(row), theme.accent, 600);
    }
    c.globalAlpha = 1;
    this.text.commit();
  }

  /** Terminal-grid drawing: every code point gets its own cell, so fallback glyphs never break alignment. */
  private glyphs(c: CanvasRenderingContext2D, text: string, col: number, y: number, color: string, weight: number): void {
    this.text.font(weight, this.spec.fontSize, MONO);
    c.fillStyle = hexToRgba(color);
    let i = col;
    for (const ch of text) {
      if (ch !== ' ') this.text.text(ch, PAD_X + (i + 0.5) * this.cw, y);
      i++;
    }
  }

  private baseline(row: number): number {
    return BAR + 0.36 + this.spec.fontSize + row * this.lineH;
  }

  private placeCursor(state: TypingState, local: number, alpha: number): void {
    const { spec } = this;
    const [w, h] = spec.size;
    let row = -1;
    let col = 0;
    const { first } = this.layout(state);
    const visibleRows = state.lines.filter((l, i) => l.started && i >= first).length;
    if (this.trailingPrompt(state)) {
      row = visibleRows;
      col = Array.from(spec.prompt).length + 1;
    } else if (state.cursorLine >= 0) {
      const line = spec.lines[state.cursorLine]!;
      if (line.prompt) {
        row = visibleRows - 1;
        col = Array.from(spec.prompt).length + 1 + state.lines[state.cursorLine]!.visible;
      }
    } else {
      // before the first line starts, the cursor waits on an empty prompt
      row = 0;
      col = Array.from(spec.prompt).length + 1;
    }
    const on = spec.cursor && row >= 0 && cursorOn(state, local);
    this.cursor.visible = on;
    if (!on) return;
    const yTop = this.baseline(row) - spec.fontSize * 1.0;
    this.cursor.position.x = -w / 2 + PAD_X + (col + 0.5) * this.cw;
    this.cursor.position.y = h / 2 - (yTop + spec.fontSize * 0.64);
    this.cursor.material.opacity = 0.92 * alpha;
  }

  dispose(): void {
    this.chrome.dispose();
    this.text.dispose();
    this.panel.dispose();
    disposeGroup(this.group);
  }
}
