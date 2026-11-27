import { ARENA, ENEMIES, Kind } from '../sim/constants';
import type { Sim } from '../sim/sim';
import { Fx, PAL } from './fx';
import type { View } from './view';

export type Quality = 'high' | 'medium' | 'low';

const COLORS = ['#22e5ff', '#ffffff', '#ff4d5e', '#ffc233', '#ff3d9a', '#a259ff', '#3dffa0', '#ff2e63', '#ff7a3d', '#ffd166', '#ff5c8a'];

function mk(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(2, Math.ceil(w));
  c.height = Math.max(2, Math.ceil(h));
  return c;
}

type PathFn = (c: CanvasRenderingContext2D, r: number) => void;

const PATHS: Record<number, PathFn> = {
  [Kind.Drifter]: (c, r) => {
    c.moveTo(r, 0);
    c.lineTo(-r * 0.8, r * 0.85);
    c.lineTo(-r * 0.35, 0);
    c.lineTo(-r * 0.8, -r * 0.85);
    c.closePath();
  },
  [Kind.Swarmer]: (c, r) => {
    c.moveTo(r, 0);
    c.lineTo(0, r * 0.8);
    c.lineTo(-r, 0);
    c.lineTo(0, -r * 0.8);
    c.closePath();
  },
  [Kind.Dasher]: (c, r) => {
    c.moveTo(r * 1.15, 0);
    c.lineTo(-r * 0.6, r * 0.95);
    c.lineTo(-r * 0.15, 0);
    c.lineTo(-r * 0.6, -r * 0.95);
    c.closePath();
    c.moveTo(r * 0.3, 0);
    c.lineTo(-r * 0.3, r * 0.4);
    c.lineTo(-r * 0.3, -r * 0.4);
    c.closePath();
  },
  [Kind.Tank]: (c, r) => {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.closePath();
  },
  [Kind.Shooter]: (c, r) => {
    c.arc(0, 0, r * 0.95, 0, Math.PI * 2);
    c.moveTo(r * 0.35, 0);
    c.arc(0, 0, r * 0.35, 0, Math.PI * 2);
  },
  [Kind.Boss]: (c, r) => {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const rr = i % 2 === 0 ? r : r * 0.72;
      const x = Math.cos(a) * rr;
      const y = Math.sin(a) * rr;
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.closePath();
    c.moveTo(r * 0.38, 0);
    c.arc(0, 0, r * 0.38, 0, Math.PI * 2);
  },
};

export class Renderer {
  quality: Quality = 'high';
  readonly fx = new Fx();
  theme = '#22e5ff';
  private ctx: CanvasRenderingContext2D;
  private bg: HTMLCanvasElement | null = null;
  private dirty = true;
  private enemySprite: HTMLCanvasElement[] = [];
  private enemyFlash: HTMLCanvasElement[] = [];
  private enemySize: number[] = [];
  private playerSprite!: HTMLCanvasElement;
  private bulletSprite!: HTMLCanvasElement;
  private ebulletSprite!: HTMLCanvasElement;
  private gemSprite!: HTMLCanvasElement;
  private heartSprite!: HTMLCanvasElement;
  private glow: HTMLCanvasElement[] = [];
  private trail: number[] = [];
  private blades: number[] = [];
  private dust: number[] = Array.from({ length: 150 }, (_, i) => (i % 3 === 2 ? 0.3 + Math.random() * 1.2 : Math.random() * ARENA));
  flash = 0;
  bossBar = -1;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly view: View,
  ) {
    const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
    if (!ctx) throw new Error('Canvas 2D not supported');
    this.ctx = ctx;
  }

  invalidate(): void {
    this.dirty = true;
  }

  resetTrail(): void {
    this.trail.length = 0;
  }

  private build(): void {
    this.dirty = false;
    const k = this.view.k;
    this.buildBackground(k);

    const glowSprite = (color: string, size: number): HTMLCanvasElement => {
      const c = mk(size * k, size * k);
      const g = c.getContext('2d')!;
      const grad = g.createRadialGradient(c.width / 2, c.height / 2, 0, c.width / 2, c.height / 2, c.width / 2);
      grad.addColorStop(0, color + 'ff');
      grad.addColorStop(0.2, color + '88');
      grad.addColorStop(0.55, color + '22');
      grad.addColorStop(1, color + '00');
      g.fillStyle = grad;
      g.fillRect(0, 0, c.width, c.height);
      return c;
    };
    this.glow = [glowSprite(this.theme, 128), glowSprite('#ffffff', 128), glowSprite('#ff7a3d', 128), glowSprite('#ffd166', 128)];

    this.enemySprite = [];
    this.enemyFlash = [];
    this.enemySize = [];
    for (let kind = 0; kind < ENEMIES.length; kind++) {
      const r = ENEMIES[kind]!.r;
      const size = (r + 34) * 2;
      this.enemySize[kind] = size;
      const col = COLORS[kind + 2]!;
      this.enemySprite[kind] = this.shape(size, k, PATHS[kind]!, r, col, false);
      this.enemyFlash[kind] = this.shape(size, k, PATHS[kind]!, r, '#ffffff', true);
    }
    this.playerSprite = this.shape(96, k, (c, r) => {
      c.arc(0, 0, r, 0, Math.PI * 2);
      c.moveTo(r * 1.45, 0);
      c.lineTo(r * 0.85, r * 0.45);
      c.lineTo(r * 0.85, -r * 0.45);
      c.closePath();
    }, 14, this.theme, false, true);
    this.bulletSprite = this.shape(44, k, (c) => {
      c.roundRect(-11, -3.5, 22, 7, 3.5);
    }, 1, this.theme, true, true);
    this.ebulletSprite = this.shape(48, k, (c) => {
      c.arc(0, 0, 8, 0, Math.PI * 2);
    }, 1, COLORS[PAL.ebullet]!, false, false, true);
    this.gemSprite = this.shape(40, k, (c) => {
      c.moveTo(0, -8);
      c.lineTo(6, 0);
      c.lineTo(0, 8);
      c.lineTo(-6, 0);
      c.closePath();
    }, 1, COLORS[PAL.gem]!, true);
    this.heartSprite = this.shape(44, k, (c) => {
      c.moveTo(0, 9);
      c.bezierCurveTo(-18, -2, -9, -14, 0, -6);
      c.bezierCurveTo(9, -14, 18, -2, 0, 9);
    }, 1, COLORS[PAL.heart]!, true);
  }

  private shape(size: number, k: number, path: PathFn, r: number, color: string, solid: boolean, bright = false, hollow = false): HTMLCanvasElement {
    const c = mk(size * k, size * k);
    const g = c.getContext('2d')!;
    g.translate(c.width / 2, c.height / 2);
    g.scale(k, k);
    if (this.quality !== 'low') {
      g.shadowColor = color;
      g.shadowBlur = 26 * k;
    }
    g.lineJoin = 'round';
    g.lineWidth = 4;
    g.strokeStyle = color;
    g.beginPath();
    path(g, r);
    if (solid) {
      g.fillStyle = color;
      g.fill();
      if (bright) {
        g.shadowBlur = 0;
        g.fillStyle = 'rgba(255,255,255,0.85)';
        g.fill();
      }
    } else {
      g.fillStyle = hollow ? 'rgba(10,6,12,0.95)' : color + '66';
      g.fill('evenodd');
      g.stroke();
      if (this.quality !== 'low') {
        g.shadowBlur = 8 * k;
        g.stroke();
        g.shadowBlur = 0;
        g.strokeStyle = 'rgba(255,255,255,0.55)';
        g.lineWidth = 1.5;
        g.stroke();
      }
      if (bright) {
        g.shadowBlur = 0;
        g.fillStyle = '#fff';
        g.beginPath();
        g.arc(0, 0, r * 0.38, 0, Math.PI * 2);
        g.fill();
      }
    }
    return c;
  }

  private buildBackground(k: number): void {
    const bg = mk(ARENA * k, ARENA * k);
    const c = bg.getContext('2d')!;
    c.scale(k, k);
    c.fillStyle = '#07080d';
    c.fillRect(0, 0, ARENA, ARENA);
    const rg = c.createRadialGradient(ARENA / 2, ARENA / 2, 0, ARENA / 2, ARENA / 2, ARENA * 0.72);
    rg.addColorStop(0, 'rgba(90,70,220,0.20)');
    rg.addColorStop(0.6, 'rgba(40,30,110,0.07)');
    rg.addColorStop(1, 'rgba(0,0,0,0.0)');
    c.fillStyle = rg;
    c.fillRect(0, 0, ARENA, ARENA);

    c.strokeStyle = 'rgba(150,160,255,0.085)';
    c.lineWidth = 1.5;
    c.beginPath();
    for (let x = 100; x < ARENA; x += 100) {
      c.moveTo(x, 0);
      c.lineTo(x, ARENA);
      c.moveTo(0, x);
      c.lineTo(ARENA, x);
    }
    c.stroke();
    c.strokeStyle = 'rgba(150,160,255,0.09)';
    c.beginPath();
    c.arc(ARENA / 2, ARENA / 2, 260, 0, Math.PI * 2);
    c.arc(ARENA / 2, ARENA / 2, 520, 0, Math.PI * 2);
    c.stroke();

    const edge = c.createLinearGradient(0, 0, ARENA, ARENA);
    edge.addColorStop(0, 'rgba(34,229,255,0.85)');
    edge.addColorStop(0.5, 'rgba(150,120,255,0.55)');
    edge.addColorStop(1, 'rgba(255,61,154,0.85)');
    c.strokeStyle = edge;
    c.lineWidth = 6;
    c.shadowColor = 'rgba(124,92,255,0.9)';
    c.shadowBlur = 24;
    c.strokeRect(3, 3, ARENA - 6, ARENA - 6);
    this.bg = bg;
  }

  draw(sim: Sim, alpha: number, now: number): void {
    if (this.dirty) this.build();
    const ctx = this.ctx;
    const k = this.view.k;
    const fx = this.fx;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(this.bg!, 0, 0);

    let sx = 0;
    let sy = 0;
    if (fx.shake > 0.01) {
      const m = fx.shake * fx.shake * 18;
      sx = (Math.random() - 0.5) * m;
      sy = (Math.random() - 0.5) * m;
    }
    const lerp = (a: number, b: number) => a + (b - a) * alpha;
    const base = (x = 0, y = 0) => ctx.setTransform(k, 0, 0, k, k * (x + sx), k * (y + sy));

    const p = sim.player;
    const pxx = lerp(p.px, p.x);
    const pyy = lerp(p.py, p.y);

    // ambient: light pool around the player + drifting dust
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.16;
    this.blitS(this.glow[0]!, pxx + sx, pyy + sy, 1, 0, 1100);
    if (this.quality !== 'low') {
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = '#9fb0ff';
      base();
      for (let i = 0; i < this.dust.length; i += 3) {
        const d = this.dust;
        const x = (d[i]! + now * d[i + 2]! * 0.012 + ARENA * 4) % ARENA;
        const y = (d[i + 1]! + now * d[i + 2]! * 0.006 + ARENA * 4) % ARENA;
        ctx.fillRect(x, y, 3, 3);
      }
    }
    ctx.globalAlpha = 1;

    // gems & hearts
    for (const g of sim.gems) {
      const img = g.heart ? this.heartSprite : this.gemSprite;
      const s = g.heart ? 44 + Math.sin(now * 0.008) * 4 : 34 + Math.sin(now * 0.01 + g.x) * 2;
      this.blitS(img, g.x + sx, g.y + sy, 1, 0, s);
    }
    ctx.globalCompositeOperation = 'source-over';

    // spawn markers
    ctx.lineWidth = 3 / 1;
    for (const e of sim.enemies) {
      if (e.spawn <= 0) continue;
      base();
      const t = e.spawn / 40;
      ctx.globalAlpha = 0.25 + (1 - t) * 0.5;
      ctx.strokeStyle = COLORS[e.kind + 2]!;
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.r * (1 + t * 1.6), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // telegraphs
    base();
    for (const e of sim.enemies) {
      if (e.dead || e.spawn > 0) continue;
      if (e.kind === Kind.Dasher && e.state === 1) {
        ctx.globalAlpha = 0.25 + 0.35 * (1 - e.timer / 42);
        ctx.strokeStyle = COLORS[PAL.dasher]!;
        ctx.lineWidth = e.r * 1.4;
        ctx.beginPath();
        ctx.moveTo(e.x, e.y);
        ctx.lineTo(e.x + e.fx * 520, e.y + e.fy * 520);
        ctx.stroke();
      } else if (e.kind === Kind.Shooter && e.timer < 36) {
        ctx.globalAlpha = 0.9;
        ctx.strokeStyle = COLORS[PAL.ebullet]!;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r + 4 + e.timer * 0.7, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1;

    // enemies
    for (const e of sim.enemies) {
      if (e.dead || e.spawn > 0) continue;
      const x = lerp(e.px, e.x) + sx;
      const y = lerp(e.py, e.y) + sy;
      const size = this.enemySize[e.kind]!;
      let hx = e.fx;
      let hy = e.fy;
      if (e.kind === Kind.Boss) {
        const a = now * 0.0006;
        hx = Math.cos(a);
        hy = Math.sin(a);
      }
      if (e.kind === Kind.Shooter) {
        hx = 1;
        hy = 0;
      }
      this.blitS(this.enemySprite[e.kind]!, x, y, hx, hy, size);
      if (e.kind === Kind.Boss) this.blitS(this.glow[2]!, x, y, 1, 0, e.r * 5);
      if (e.flash > 0) {
        ctx.globalAlpha = e.flash / 5;
        this.blitS(this.enemyFlash[e.kind]!, x, y, hx, hy, size);
        ctx.globalAlpha = 1;
      }
      if (e.kind === Kind.Tank && e.hp < e.maxHp) {
        base();
        ctx.fillStyle = 'rgba(255,255,255,0.15)';
        ctx.fillRect(e.x - 22, e.y + e.r + 8, 44, 4);
        ctx.fillStyle = COLORS[PAL.tank]!;
        ctx.fillRect(e.x - 22, e.y + e.r + 8, 44 * (e.hp / e.maxHp), 4);
      }
    }

    // enemy bullets
    for (const b of sim.ebullets) {
      this.blitS(this.ebulletSprite, lerp(b.px, b.x) + sx, lerp(b.py, b.y) + sy, 1, 0, 48 * (b.r / 8));
    }

    // player bullets
    ctx.globalCompositeOperation = 'lighter';
    for (const b of sim.bullets) {
      const l = Math.sqrt(b.vx * b.vx + b.vy * b.vy) || 1;
      this.blitS(this.bulletSprite, lerp(b.px, b.x) + sx, lerp(b.py, b.y) + sy, b.vx / l, b.vy / l, 44);
    }

    // blades
    sim.bladePositions(this.blades);
    for (let i = 0; i < this.blades.length; i += 2) {
      this.blitS(this.glow[1]!, this.blades[i]! + sx, this.blades[i + 1]! + sy, 1, 0, 52);
      this.blitS(this.glow[0]!, this.blades[i]! + sx, this.blades[i + 1]! + sy, 1, 0, 90);
    }

    // player trail
    if (sim.state !== 'dead') {
      this.trail.push(pxx, pyy);
      if (this.trail.length > 28) this.trail.splice(0, 2);
      const n = this.trail.length / 2;
      const dashing = p.dashT > 0;
      for (let i = 0; i < n; i++) {
        const t = (i + 1) / n;
        ctx.globalAlpha = t * t * (dashing ? 0.8 : 0.22);
        this.blitS(this.glow[0]!, this.trail[i * 2]! + sx, this.trail[i * 2 + 1]! + sy, 1, 0, 26 + t * 34);
      }
      ctx.globalAlpha = 1;
    }
    ctx.globalCompositeOperation = 'source-over';

    // player
    if (sim.state !== 'dead') {
      const blink = p.iframes > 0 && p.dashT === 0 && Math.floor(p.iframes / 4) % 2 === 0;
      ctx.globalAlpha = blink ? 0.35 : 1;
      ctx.globalCompositeOperation = 'lighter';
      this.blitS(this.glow[0]!, pxx + sx, pyy + sy, 1, 0, 150);
      ctx.globalCompositeOperation = 'source-over';
      this.blitS(this.playerSprite, pxx + sx, pyy + sy, p.fx, p.fy, 96);
      ctx.globalAlpha = 1;
      // dash ready ring
      if (p.dashCd === 0) {
        base();
        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(pxx, pyy, 26, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // fx
    ctx.globalCompositeOperation = 'lighter';
    base();
    ctx.lineWidth = 4;
    for (let i = 0; i < fx.maxRings; i++) {
      const age = fx.rAge[i]!;
      if (age >= 1) continue;
      ctx.globalAlpha = (1 - age) * 0.8;
      ctx.strokeStyle = COLORS[fx.rCol[i]!]!;
      ctx.lineWidth = 2 + (1 - age) * 6;
      ctx.beginPath();
      ctx.arc(fx.rx[i]!, fx.ry[i]!, fx.rMax[i]! * (1 - (1 - age) * (1 - age)), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#bfefff';
    for (let i = 0; i < fx.maxBolts; i++) {
      const l = fx.bLife[i]!;
      if (l <= 0) continue;
      ctx.globalAlpha = Math.min(1, l * 1.4);
      const x1 = fx.bx1[i]!;
      const y1 = fx.by1[i]!;
      const x2 = fx.bx2[i]!;
      const y2 = fx.by2[i]!;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.sqrt(dx * dx + dy * dy) || 1;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      for (let s = 1; s < 5; s++) {
        const o = (Math.random() - 0.5) * 36;
        ctx.lineTo(x1 + (dx * s) / 5 + (-dy / len) * o, y1 + (dy * s) / 5 + (dx / len) * o);
      }
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    for (let i = 0; i < fx.maxParticles; i++) {
      const life = fx.life[i]!;
      if (life <= 0) continue;
      const a = life / fx.maxLife[i]!;
      ctx.globalAlpha = a;
      ctx.fillStyle = COLORS[fx.col[i]!]!;
      const s = fx.size[i]! * (0.4 + a * 0.8);
      ctx.fillRect(fx.px[i]! - s / 2, fx.py[i]! - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    // boss bar
    this.bossBar = -1;
    if (sim.bossAlive > 0) {
      for (const e of sim.enemies) {
        if (e.kind === Kind.Boss && !e.dead && e.spawn <= 0) {
          this.bossBar = e.hp / e.maxHp;
          break;
        }
      }
    }
    if (this.flash > 0.01) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = this.flash;
      ctx.fillStyle = '#ff2e4d';
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      ctx.globalAlpha = 1;
    }
  }

  private blitS(img: HTMLCanvasElement, x: number, y: number, hx: number, hy: number, size: number): void {
    const k = this.view.k;
    this.ctx.setTransform(k * hx, k * hy, -k * hy, k * hx, k * x, k * y);
    this.ctx.drawImage(img, -size / 2, -size / 2, size, size);
  }
}
