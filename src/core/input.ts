import type { View } from '../render/view';
import type { InputFrame } from '../sim/sim';

const dirKeys: Record<string, [number, number]> = {
  KeyW: [0, -1], ArrowUp: [0, -1],
  KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0],
};

export interface StickState {
  active: boolean;
  ox: number;
  oy: number;
  x: number;
  y: number;
}

export class Input {
  readonly stick: StickState = { active: false, ox: 0, oy: 0, x: 0, y: 0 };
  private keys = new Set<string>();
  private cursor: { x: number; y: number } | null = null;
  private mouseMode = false;
  private stickId = -1;
  private dashQueued = false;
  private padDash = false;
  enabled = false;
  onFirstTouch?: () => void;

  constructor(private readonly view: View, surface: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.code in dirKeys || e.code === 'Space') e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code in dirKeys) this.mouseMode = false;
      if ((e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') && this.enabled) this.dashQueued = true;
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.reset());

    surface.addEventListener('contextmenu', (e) => e.preventDefault());
    surface.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      if (e.pointerType === 'mouse') {
        this.mouseMode = true;
        this.cursor = this.view.toField(e.clientX, e.clientY);
        this.dashQueued = true;
        return;
      }
      this.onFirstTouch?.();
      if (this.stickId === -1) {
        this.stickId = e.pointerId;
        this.stick.active = true;
        this.stick.ox = this.stick.x = e.clientX;
        this.stick.oy = this.stick.y = e.clientY;
        try {
          surface.setPointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
      } else this.dashQueued = true; // second finger = dash
    });
    surface.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse') {
        this.cursor = this.view.toField(e.clientX, e.clientY);
        if (this.enabled && !(e.movementX === 0 && e.movementY === 0)) this.mouseMode = true;
      } else if (e.pointerId === this.stickId) {
        this.stick.x = e.clientX;
        this.stick.y = e.clientY;
      }
    });
    const up = (e: PointerEvent) => {
      if (e.pointerId === this.stickId) {
        this.stickId = -1;
        this.stick.active = false;
      }
    };
    surface.addEventListener('pointerup', up);
    surface.addEventListener('pointercancel', up);
  }

  reset(): void {
    this.keys.clear();
    this.stickId = -1;
    this.stick.active = false;
    this.dashQueued = false;
  }

  queueDash(): void {
    if (this.enabled) this.dashQueued = true;
  }

  get usingMouse(): boolean {
    return this.mouseMode;
  }

  /** Sample the current input as a quantised frame (-127..127). `px/py` is the player position in arena units. */
  poll(px: number, py: number): InputFrame {
    let vx = 0;
    let vy = 0;
    for (const k of this.keys) {
      const d = dirKeys[k];
      if (d) {
        vx += d[0];
        vy += d[1];
      }
    }
    if (vx === 0 && vy === 0 && this.stick.active) {
      const dx = this.stick.x - this.stick.ox;
      const dy = this.stick.y - this.stick.oy;
      const len = Math.sqrt(dx * dx + dy * dy);
      const R = 56;
      if (len > 6) {
        const m = Math.min(1, len / R);
        vx = (dx / len) * m;
        vy = (dy / len) * m;
      }
    }
    if (vx === 0 && vy === 0 && this.mouseMode && this.cursor) {
      const dx = this.cursor.x - px;
      const dy = this.cursor.y - py;
      const len = Math.sqrt(dx * dx + dy * dy);
      if (len > 14) {
        const m = Math.min(1, len / 90);
        vx = (dx / len) * m;
        vy = (dy / len) * m;
      }
    }
    // gamepad
    const pads = navigator.getGamepads?.() ?? [];
    for (const g of pads) {
      if (!g) continue;
      const ax = g.axes[0] ?? 0;
      const ay = g.axes[1] ?? 0;
      if (vx === 0 && vy === 0 && ax * ax + ay * ay > 0.09) {
        vx = ax;
        vy = ay;
      }
      const pressed = !!(g.buttons[0]?.pressed || g.buttons[5]?.pressed || g.buttons[7]?.pressed);
      if (pressed && !this.padDash && this.enabled) this.dashQueued = true;
      this.padDash = pressed;
      break;
    }
    const len = Math.sqrt(vx * vx + vy * vy);
    if (len > 1) {
      vx /= len;
      vy /= len;
    }
    const flags = this.dashQueued ? 1 : 0;
    this.dashQueued = false;
    return { mx: Math.round(vx * 127) | 0, my: Math.round(vy * 127) | 0, flags };
  }
}
