import { ARENA } from '../sim/constants';

/** Fits the square arena into the stage and maps client coordinates to arena coordinates. */
export class View {
  k = 1;
  cssSize = 1;
  dpr = 1;

  constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly stage: HTMLElement,
  ) {}

  resize(dprCap: number): boolean {
    const w = this.stage.clientWidth;
    const h = this.stage.clientHeight;
    if (w < 2 || h < 2) return false;
    const css = Math.floor(Math.min(w, h));
    const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
    const px = Math.max(2, Math.round(css * dpr));
    const changed = px !== this.canvas.width;
    this.cssSize = css;
    this.dpr = dpr;
    this.k = px / ARENA;
    if (changed) {
      this.canvas.width = this.canvas.height = px;
      this.canvas.style.width = this.canvas.style.height = `${css}px`;
    }
    return changed;
  }

  toField(clientX: number, clientY: number): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    const s = ARENA / this.cssSize;
    return { x: (clientX - r.left) * s, y: (clientY - r.top) * s };
  }
}
