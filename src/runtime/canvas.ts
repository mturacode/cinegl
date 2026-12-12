import * as THREE from 'three';

/**
 * A plane whose pixels come from a 2D canvas. World size is fixed; pixel density is
 * `pxPerUnit * scale`, so a 0.5-scale render draws half the pixels at the same layout.
 */
export class CanvasPlane {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  readonly texture: THREE.CanvasTexture;
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  readonly px: number;

  constructor(
    readonly width: number,
    readonly height: number,
    pxPerUnit: number,
    opts: { blending?: THREE.Blending; renderOrder?: number } = {},
  ) {
    this.px = pxPerUnit;
    this.canvas = document.createElement('canvas');
    this.canvas.width = Math.max(2, Math.ceil(width * pxPerUnit));
    this.canvas.height = Math.max(2, Math.ceil(height * pxPerUnit));
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas unavailable');
    this.ctx = ctx;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.texture.generateMipmaps = true;
    const material = new THREE.MeshBasicMaterial({
      map: this.texture,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      blending: opts.blending ?? THREE.NormalBlending,
      premultipliedAlpha: false,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
    if (opts.renderOrder !== undefined) this.mesh.renderOrder = opts.renderOrder;
  }

  /** Clear and set up a transform so drawing uses world units with origin top-left. */
  begin(): CanvasRenderingContext2D {
    const { ctx } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(this.px, 0, 0, this.px, 0, 0);
    return ctx;
  }

  /**
   * Text must be rasterised at its real pixel size: drawing a 0.2px font under a 300x
   * transform hits font hinting and min-size paths. So text goes through identity space.
   */
  font(weight: number, sizeWorld: number, family: string): void {
    this.ctx.font = `${weight} ${(sizeWorld * this.px).toFixed(3)}px ${family}`;
  }

  text(str: string, x: number, y: number): void {
    const { ctx, px } = this;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillText(str, x * px, y * px);
    ctx.restore();
  }

  /** Width in world units, using the font last set through font(). */
  measure(str: string): number {
    return this.ctx.measureText(str).width / this.px;
  }

  commit(): void {
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export function hexToRgba(hex: string, alphaMul = 1): string {
  const { r, g, b, a } = parseHex(hex);
  return `rgba(${r},${g},${b},${(a * alphaMul).toFixed(4)})`;
}

export function parseHex(hex: string): { r: number; g: number; b: number; a: number } {
  let h = hex.slice(1);
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
  return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
}

export function threeColor(hex: string): THREE.Color {
  const { r, g, b } = parseHex(hex);
  return new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
}
