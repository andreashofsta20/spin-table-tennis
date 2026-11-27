import type { World } from '../render/world';

/** Pointer/keyboard → desired paddle position in world space (the sim does the rest). */
export class Input {
  x = 0;
  y = 0.95;
  enabled = false;
  private serveQueued = false;
  private pointer: { cx: number; cy: number; touch: boolean } | null = null;
  private keys = new Set<string>();

  constructor(
    private readonly world: World,
    surface: HTMLElement,
  ) {
    surface.addEventListener('pointermove', (e) => {
      this.pointer = { cx: e.clientX, cy: e.clientY, touch: e.pointerType !== 'mouse' };
    });
    surface.addEventListener('pointerdown', (e) => {
      this.pointer = { cx: e.clientX, cy: e.clientY, touch: e.pointerType !== 'mouse' };
      if (this.enabled) this.serveQueued = true;
      try {
        surface.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    });
    surface.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      this.keys.add(e.code);
      if ((e.code === 'Space' || e.code === 'Enter') && this.enabled) {
        e.preventDefault();
        this.serveQueued = true;
      }
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
  }

  /** Called every frame with the paddle depth so the cursor ray maps onto the right plane. */
  update(dt: number, paddleZ: number): void {
    const p = this.pointer;
    if (p) {
      const off = p.touch ? 90 : 0;
      const w = this.world.pointerToWorld(p.cx, p.cy - off, paddleZ);
      this.x = w.x;
      this.y = w.y;
    }
    const sp = 1.8 * dt;
    if (this.keys.has('ArrowLeft') || this.keys.has('KeyA')) this.x -= sp;
    if (this.keys.has('ArrowRight') || this.keys.has('KeyD')) this.x += sp;
    if (this.keys.has('ArrowUp') || this.keys.has('KeyW')) this.y += sp;
    if (this.keys.has('ArrowDown') || this.keys.has('KeyS')) this.y -= sp;
  }

  consumeServe(): boolean {
    const s = this.serveQueued;
    this.serveQueued = false;
    return s;
  }

  clear(): void {
    this.serveQueued = false;
    this.keys.clear();
  }
}
