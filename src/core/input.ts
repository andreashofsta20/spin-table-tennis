import { H, PADDLE, W, type Mode, type Side } from '../game/constants';
import type { PaddleCommand } from '../game/game';
import type { View } from '../game/view';

const UP = new Set(['ArrowUp', 'KeyW', 'KeyK']);
const DOWN = new Set(['ArrowDown', 'KeyS', 'KeyJ']);
const P1_UP = new Set(['KeyW']);
const P1_DOWN = new Set(['KeyS']);
const P2_UP = new Set(['ArrowUp']);
const P2_DOWN = new Set(['ArrowDown']);

export class Input {
  mode: Mode = 'bot';
  private keys = new Set<string>();
  private target: [number | null, number | null] = [null, null];
  private pointerSide = new Map<number, Side>();

  constructor(private readonly view: View, private readonly surface: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
      this.keys.add(e.code);
      // keyboard takes over from pointer
      if (P1_UP.has(e.code) || P1_DOWN.has(e.code) || (this.mode === 'bot' && (UP.has(e.code) || DOWN.has(e.code)))) this.target[0] = null;
      if (P2_UP.has(e.code) || P2_DOWN.has(e.code)) this.target[1] = null;
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());

    surface.addEventListener('pointerdown', (e) => this.down(e));
    surface.addEventListener('pointermove', (e) => this.move(e));
    const up = (e: PointerEvent) => this.pointerSide.delete(e.pointerId);
    surface.addEventListener('pointerup', up);
    surface.addEventListener('pointercancel', up);
    surface.addEventListener('lostpointercapture', up);
  }

  reset(): void {
    this.target = [null, null];
    this.pointerSide.clear();
    this.keys.clear();
  }

  private sideFor(x: number): Side {
    if (this.mode !== 'local') return 0;
    return x < W / 2 ? 0 : 1;
  }

  private setTarget(side: Side, y: number): void {
    const half = PADDLE.h / 2;
    this.target[side] = Math.max(half, Math.min(H - half, y));
  }

  private down(e: PointerEvent): void {
    const f = this.view.toField(e.clientX, e.clientY);
    const side = this.sideFor(f.x);
    this.pointerSide.set(e.pointerId, side);
    this.setTarget(side, f.y);
    try {
      this.surface.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  }

  private move(e: PointerEvent): void {
    const f = this.view.toField(e.clientX, e.clientY);
    const known = this.pointerSide.get(e.pointerId);
    if (known !== undefined) {
      this.setTarget(known, f.y);
    } else if (e.pointerType === 'mouse' && this.mode !== 'local') {
      this.setTarget(0, f.y);
    }
  }

  command(side: Side): PaddleCommand {
    const [up, down] =
      this.mode === 'local' ? (side === 0 ? [P1_UP, P1_DOWN] : [P2_UP, P2_DOWN]) : side === 0 ? [UP, DOWN] : [new Set<string>(), new Set<string>()];
    let axis = 0;
    for (const k of up) if (this.keys.has(k)) axis -= 1;
    for (const k of down) if (this.keys.has(k)) axis += 1;
    return { axis: Math.max(-1, Math.min(1, axis)), target: axis === 0 ? this.target[side] : null };
  }
}
