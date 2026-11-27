import { BALL, H, PADDLE, W } from './constants';
import type { Game } from './game';
import type { View } from './view';

export type Quality = 'high' | 'medium' | 'low';

const COLORS = ['#22e5ff', '#ff3d9a', '#ffffff'];
const RGB = ['34,229,255', '255,61,154', '255,255,255'];

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(2, Math.round(w));
  c.height = Math.max(2, Math.round(h));
  return c;
}

export class Renderer {
  quality: Quality = 'high';
  private ctx: CanvasRenderingContext2D;
  private bg: HTMLCanvasElement | null = null;
  private glow: HTMLCanvasElement[] = [];
  private paddleSprite: HTMLCanvasElement[] = [];
  private dirty = true;
  private readonly pad = 40;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly view: View,
  ) {
    const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
    if (!ctx) throw new Error('Canvas 2D not supported');
    this.ctx = ctx;
  }

  /** Mark cached layers stale; they are rebuilt on the next draw. */
  invalidate(): void {
    this.dirty = true;
  }

  rebuild(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.buildBackground();
    this.buildSprites();
  }

  private buildBackground(): void {
    const v = this.view;
    const bg = makeCanvas(this.canvas.width, this.canvas.height);
    const c = bg.getContext('2d')!;
    v.apply(c);
    c.fillStyle = '#07080d';
    c.fillRect(0, 0, W, H);

    const center = c.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W * 0.6);
    center.addColorStop(0, 'rgba(110,80,255,0.16)');
    center.addColorStop(1, 'rgba(110,80,255,0)');
    c.fillStyle = center;
    c.fillRect(0, 0, W, H);

    const left = c.createLinearGradient(0, 0, W * 0.4, 0);
    left.addColorStop(0, 'rgba(34,229,255,0.10)');
    left.addColorStop(1, 'rgba(34,229,255,0)');
    c.fillStyle = left;
    c.fillRect(0, 0, W, H);
    const right = c.createLinearGradient(W, 0, W * 0.6, 0);
    right.addColorStop(0, 'rgba(255,61,154,0.10)');
    right.addColorStop(1, 'rgba(255,61,154,0)');
    c.fillStyle = right;
    c.fillRect(0, 0, W, H);

    c.strokeStyle = 'rgba(160,170,255,0.045)';
    c.lineWidth = 1.5;
    c.beginPath();
    for (let x = 0; x <= W; x += 100) {
      c.moveTo(x, 0);
      c.lineTo(x, H);
    }
    for (let y = 0; y <= H; y += 100) {
      c.moveTo(0, y);
      c.lineTo(W, y);
    }
    c.stroke();

    c.strokeStyle = 'rgba(255,255,255,0.16)';
    c.lineWidth = 4;
    c.setLineDash([2, 26]);
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(W / 2, 20);
    c.lineTo(W / 2, H - 20);
    c.stroke();
    c.setLineDash([]);
    c.lineWidth = 3;
    c.strokeStyle = 'rgba(255,255,255,0.08)';
    c.beginPath();
    c.arc(W / 2, H / 2, 120, 0, Math.PI * 2);
    c.stroke();

    const edge = c.createLinearGradient(0, 0, W, 0);
    edge.addColorStop(0, 'rgba(34,229,255,0.7)');
    edge.addColorStop(0.5, 'rgba(160,140,255,0.35)');
    edge.addColorStop(1, 'rgba(255,61,154,0.7)');
    c.fillStyle = edge;
    c.fillRect(0, 0, W, 4);
    c.fillRect(0, H - 4, W, 4);

    this.bg = bg;
  }

  private buildSprites(): void {
    const k = this.view.k;
    this.glow = [];
    this.paddleSprite = [];
    const size = BALL.r * 8;
    for (let t = 0; t < 3; t++) {
      const g = makeCanvas(size * k, size * k);
      const c = g.getContext('2d')!;
      const grad = c.createRadialGradient(g.width / 2, g.height / 2, 0, g.width / 2, g.height / 2, g.width / 2);
      grad.addColorStop(0, `rgba(${RGB[t]},0.95)`);
      grad.addColorStop(0.18, `rgba(${RGB[t]},0.55)`);
      grad.addColorStop(0.5, `rgba(${RGB[t]},0.14)`);
      grad.addColorStop(1, `rgba(${RGB[t]},0)`);
      c.fillStyle = grad;
      c.fillRect(0, 0, g.width, g.height);
      this.glow.push(g);

      const pad = this.pad;
      const s = makeCanvas((PADDLE.w + pad * 2) * k, (PADDLE.h + pad * 2) * k);
      const pc = s.getContext('2d')!;
      pc.scale(k, k);
      const draw = (blur: number, fill: string) => {
        pc.shadowColor = COLORS[t];
        pc.shadowBlur = blur;
        pc.fillStyle = fill;
        pc.beginPath();
        pc.roundRect(pad, pad, PADDLE.w, PADDLE.h, 11);
        pc.fill();
      };
      if (this.quality !== 'low') {
        draw(34 * k, COLORS[t]);
        draw(14 * k, COLORS[t]);
      }
      draw(0, COLORS[t]);
      pc.shadowBlur = 0;
      const hl = pc.createLinearGradient(pad, 0, pad + PADDLE.w, 0);
      hl.addColorStop(0, 'rgba(255,255,255,0.65)');
      hl.addColorStop(0.5, 'rgba(255,255,255,0.12)');
      hl.addColorStop(1, 'rgba(255,255,255,0.0)');
      pc.fillStyle = hl;
      pc.beginPath();
      pc.roundRect(pad, pad, PADDLE.w, PADDLE.h, 11);
      pc.fill();
      this.paddleSprite.push(s);
    }
  }

  draw(game: Game, alpha: number, time: number): void {
    this.rebuild();
    const ctx = this.ctx;
    const fx = game.effects;
    const high = this.quality === 'high';

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    if (this.bg) ctx.drawImage(this.bg, 0, 0);

    this.view.apply(ctx);
    if (fx.shake > 0.001) {
      const m = fx.shake * fx.shake * 26;
      ctx.translate((Math.random() - 0.5) * m, (Math.random() - 0.5) * m);
    }

    // goal flashes
    for (let s = 0; s < 2; s++) {
      const f = fx.goalFlash[s];
      if (f > 0.01) {
        const x0 = s === 0 ? 0 : W;
        const g = ctx.createLinearGradient(x0, 0, s === 0 ? W * 0.35 : W * 0.65, 0);
        g.addColorStop(0, `rgba(${RGB[s]},${0.5 * f})`);
        g.addColorStop(1, `rgba(${RGB[s]},0)`);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
      }
    }

    ctx.globalCompositeOperation = 'lighter';
    const ball = game.ball;
    const bx = ball.prevX + (ball.x - ball.prevX) * alpha;
    const by = ball.prevY + (ball.y - ball.prevY) * alpha;

    // trail
    if (this.quality !== 'low' && game.state !== 'serving') {
      const n = game.trailCount;
      const tint = ball.tint;
      const sprite = this.glow[tint];
      for (let i = 0; i < n; i++) {
        const t = 1 - i / n;
        const r = BALL.r * (0.9 + t * 1.5);
        ctx.globalAlpha = t * t * (high ? 0.55 : 0.4);
        ctx.drawImage(sprite, game.trail[i * 2]! - r * 2, game.trail[i * 2 + 1]! - r * 2, r * 4, r * 4);
      }
    }

    // paddles
    const pad = this.pad;
    for (let s = 0; s < 2; s++) {
      const p = game.paddles[s]!;
      const y = p.prevY + (p.y - p.prevY) * alpha;
      const sprite = this.paddleSprite[s]!;
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(sprite, p.x - pad, y - PADDLE.h / 2 - pad, PADDLE.w + pad * 2, PADDLE.h + pad * 2);
      if (p.flash > 0.02) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = p.flash * 0.9;
        ctx.drawImage(this.paddleSprite[2]!, p.x - pad, y - PADDLE.h / 2 - pad, PADDLE.w + pad * 2, PADDLE.h + pad * 2);
      }
    }

    ctx.globalCompositeOperation = 'lighter';

    // rings
    ctx.lineWidth = 3;
    for (let i = 0; i < fx.ringCount; i++) {
      const age = fx.ringAge[i]!;
      if (age >= 1) continue;
      ctx.globalAlpha = (1 - age) * 0.7;
      ctx.strokeStyle = COLORS[fx.ringTint[i]!]!;
      ctx.beginPath();
      ctx.arc(fx.ringX[i]!, fx.ringY[i]!, BALL.r + age * 110, 0, Math.PI * 2);
      ctx.stroke();
    }

    // particles
    for (let i = 0; i < fx.particleCount; i++) {
      const life = fx.life[i]!;
      if (life <= 0) continue;
      const a = life / fx.maxLife[i]!;
      ctx.globalAlpha = a;
      ctx.fillStyle = COLORS[fx.tint[i]!]!;
      const s = fx.size[i]! * (0.5 + a * 0.6);
      ctx.fillRect(fx.px[i]! - s / 2, fx.py[i]! - s / 2, s, s);
    }

    // ball
    const pulse = game.state === 'serving' ? 1 + Math.sin(time * 0.008) * 0.12 : 1;
    const gr = BALL.r * (3 + game.speedRatio * 1.4) * pulse;
    ctx.globalAlpha = 1;
    ctx.drawImage(this.glow[ball.tint]!, bx - gr, by - gr, gr * 2, gr * 2);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(bx, by, BALL.r * pulse, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = 1;
  }
}
