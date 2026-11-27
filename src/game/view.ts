import { H, W } from './constants';

export type Orientation = 'landscape' | 'portrait';

/** Maps the landscape-space playfield to a canvas, rotating it in portrait so phones play vertically. */
export class View {
  orientation: Orientation = 'landscape';
  /** Backing-store pixels per field unit. */
  k = 1;
  cssScale = 1;
  dpr = 1;

  constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly stage: HTMLElement,
  ) {}

  resize(dprCap: number): boolean {
    const w = this.stage.clientWidth;
    const h = this.stage.clientHeight;
    if (w < 2 || h < 2) return false;
    const orientation: Orientation = w >= h ? 'landscape' : 'portrait';
    const fw = orientation === 'landscape' ? W : H;
    const fh = orientation === 'landscape' ? H : W;
    const cssScale = Math.min(w / fw, h / fh);
    const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
    const pw = Math.max(2, Math.round(fw * cssScale * dpr));
    const ph = Math.max(2, Math.round(fh * cssScale * dpr));
    const changed = pw !== this.canvas.width || ph !== this.canvas.height || orientation !== this.orientation;
    this.orientation = orientation;
    this.cssScale = cssScale;
    this.dpr = dpr;
    this.k = pw / fw;
    if (changed) {
      this.canvas.width = pw;
      this.canvas.height = ph;
      this.canvas.style.width = `${fw * cssScale}px`;
      this.canvas.style.height = `${fh * cssScale}px`;
    }
    return changed;
  }

  apply(ctx: CanvasRenderingContext2D): void {
    const k = this.k;
    if (this.orientation === 'landscape') ctx.setTransform(k, 0, 0, k, 0, 0);
    else ctx.setTransform(0, -k, k, 0, 0, k * W);
  }

  /** Convert client coordinates to field coordinates. */
  toField(clientX: number, clientY: number): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    const s = this.cssScale;
    const px = (clientX - r.left) / s;
    const py = (clientY - r.top) / s;
    return this.orientation === 'landscape' ? { x: px, y: py } : { x: W - py, y: px };
  }
}
