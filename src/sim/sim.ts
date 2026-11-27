import { ARENA, BLADE_SPACING, BOSS_EVERY, BOSS_TURN, ENEMIES, Ev, Kind, MAX_ENEMIES, MAX_GEMS, MAX_TICKS, ORBIT_STEP, PLAYER, RING_STEP, SPREAD, TPS } from './constants';
import { Rng } from './rng';
import { ARC_INT, DASH_CD, DMG, FIRE_INT, NOVA_INT, UP, UPGRADES, VAMP_KILLS } from './upgrades';

export interface Enemy {
  id: number;
  kind: number;
  x: number;
  y: number;
  px: number;
  py: number;
  fx: number;
  fy: number;
  kx: number;
  ky: number;
  hp: number;
  maxHp: number;
  r: number;
  speed: number;
  spawn: number;
  state: number;
  timer: number;
  flash: number;
  bladeCd: number;
  dashMark: number;
  phase: number;
  dead: boolean;
  tx: number;
  ty: number;
}

export interface Bullet {
  x: number;
  y: number;
  px: number;
  py: number;
  vx: number;
  vy: number;
  dmg: number;
  r: number;
  life: number;
  pierce: number;
  bounce: number;
  hit: number[];
}

export interface EBullet {
  x: number;
  y: number;
  px: number;
  py: number;
  vx: number;
  vy: number;
  r: number;
  life: number;
}

export interface Gem {
  x: number;
  y: number;
  v: number;
  pulled: boolean;
  vx: number;
  vy: number;
  heart: boolean;
}

export interface PlayerState {
  x: number;
  y: number;
  px: number;
  py: number;
  fx: number;
  fy: number;
  hp: number;
  maxHp: number;
  iframes: number;
  dashT: number;
  dashCd: number;
  dashId: number;
  dx: number;
  dy: number;
  fireCd: number;
  novaCd: number;
  arcCd: number;
  ox: number;
  oy: number;
}

export type SimState = 'play' | 'choose' | 'dead';

export interface InputFrame {
  mx: number;
  my: number;
  flags: number;
}

export interface Summary {
  score: number;
  ticks: number;
  kills: number;
  level: number;
  bestCombo: number;
  bosses: number;
}

const GRID = 80;
const COLS = Math.ceil(ARENA / GRID);

export class Sim {
  readonly rng: Rng;
  private readonly urng: Rng;
  private readonly drng: Rng;
  readonly emit: boolean;

  tick = 0;
  state: SimState = 'play';
  player: PlayerState;
  enemies: Enemy[] = [];
  bullets: Bullet[] = [];
  ebullets: EBullet[] = [];
  gems: Gem[] = [];
  ups = new Uint8Array(UPGRADES.length);
  offers: number[] = [];
  evs: number[] = [];

  score = 0;
  kills = 0;
  combo = 0;
  bestCombo = 0;
  comboT = 0;
  level = 1;
  xp = 0;
  pending = 0;
  bosses = 0;
  bossAlive = 0;
  nextBoss = BOSS_EVERY;
  vampCount = 0;
  overloads = 0;

  private nextId = 1;
  private spawnCd = 30;
  private dashSeq = 1;
  private bossTurnX = 1;
  private bossTurnY = 0;
  private head = new Int32Array(COLS * COLS);
  private next = new Int32Array(MAX_ENEMIES + 64);

  // derived stats
  fireInt = FIRE_INT[0]!;
  dmg = DMG[0]!;
  shots = 1;
  pierce = 0;
  bounce = 0;
  blades = 0;
  novaLv = 0;
  arcLv = 0;
  speed: number = PLAYER.speed;
  dashCdMax: number = PLAYER.dashCd;
  phaseDash = 0;
  magnet = 110;
  glass = false;

  constructor(
    readonly seed: number,
    opts: { emit?: boolean } = {},
  ) {
    this.emit = opts.emit ?? true;
    this.rng = new Rng(seed);
    this.urng = new Rng((seed ^ 0x9e3779b9) >>> 0);
    this.drng = new Rng((seed ^ 0x85ebca6b) >>> 0);
    this.player = {
      x: ARENA / 2, y: ARENA / 2, px: ARENA / 2, py: ARENA / 2, fx: 0, fy: -1,
      hp: PLAYER.hp, maxHp: PLAYER.hp, iframes: 60, dashT: 0, dashCd: 0, dashId: 0, dx: 0, dy: -1,
      fireCd: 20, novaCd: 0, arcCd: 0, ox: 1, oy: 0,
    };
  }

  get time(): number {
    return this.tick / TPS;
  }
  get multiplier(): number {
    return 1 + Math.min(this.combo, 100) * 0.05;
  }
  get xpNeed(): number {
    return 4 + this.level * 3 + this.level * this.level * 0.35;
  }

  summary(): Summary {
    return { score: this.score, ticks: this.tick, kills: this.kills, level: this.level, bestCombo: this.bestCombo, bosses: this.bosses };
  }

  private ev(t: number, x = 0, y = 0, a = 0, b = 0): void {
    if (this.emit && this.evs.length < 3000) this.evs.push(t, x, y, a, b);
  }

  // ───────── main step ─────────
  step(input: InputFrame): void {
    if (this.state !== 'play') return;
    this.tick++;
    const p = this.player;
    p.px = p.x;
    p.py = p.y;
    for (const e of this.enemies) {
      e.flash = e.flash > 0 ? e.flash - 1 : 0;
      e.px = e.x;
      e.py = e.y;
    }
    for (const b of this.bullets) {
      b.px = b.x;
      b.py = b.y;
    }
    for (const b of this.ebullets) {
      b.px = b.x;
      b.py = b.y;
    }

    this.updatePlayer(input);
    this.buildGrid();
    this.director();
    this.updateEnemies();
    this.updateWeapons();
    this.updateBullets();
    this.updateEnemyBullets();
    this.updateGems();
    this.contactDamage();
    this.cleanup();

    if (this.comboT > 0 && --this.comboT === 0) this.combo = 0;
    if (this.tick % (TPS * 60) === 0) this.ev(Ev.Minute, 0, 0, this.tick / (TPS * 60));
    if (this.tick >= MAX_TICKS && this.state === 'play') this.die();

    if (this.state === 'play' && this.pending > 0) this.openChoice();
  }

  private updatePlayer(input: InputFrame): void {
    const p = this.player;
    let mx = input.mx / 127;
    let my = input.my / 127;
    const len = Math.sqrt(mx * mx + my * my);
    if (len > 1) {
      mx /= len;
      my /= len;
    }
    if (len > 0.05) {
      const l = len > 1 ? 1 : len;
      p.dx = mx / l;
      p.dy = my / l;
      p.fx = p.dx;
      p.fy = p.dy;
    }
    if (p.iframes > 0) p.iframes--;
    if (p.dashCd > 0) p.dashCd--;

    if (p.dashT === 0 && p.dashCd === 0 && (input.flags & 1) === 1) {
      p.dashT = PLAYER.dashTicks;
      p.dashCd = this.dashCdMax;
      p.dashId = this.dashSeq++;
      this.ev(Ev.Dash, p.x, p.y, p.dx, p.dy);
    }

    if (p.dashT > 0) {
      p.dashT--;
      p.x += p.dx * PLAYER.dashSpeed;
      p.y += p.dy * PLAYER.dashSpeed;
      if (this.phaseDash > 0) this.dashDamage();
    } else {
      p.x += mx * this.speed;
      p.y += my * this.speed;
    }
    const m = PLAYER.r;
    p.x = p.x < m ? m : p.x > ARENA - m ? ARENA - m : p.x;
    p.y = p.y < m ? m : p.y > ARENA - m ? ARENA - m : p.y;
  }

  private dashDamage(): void {
    const p = this.player;
    for (const e of this.enemies) {
      if (e.dead || e.spawn > 0 || e.dashMark === p.dashId) continue;
      const dx = e.x - p.x;
      const dy = e.y - p.y;
      const rr = e.r + PLAYER.r + 12;
      if (dx * dx + dy * dy < rr * rr) {
        e.dashMark = p.dashId;
        this.hitEnemy(e, 40 + this.phaseDash * 25, dx, dy, 6);
      }
    }
  }

  private buildGrid(): void {
    this.head.fill(-1);
    const es = this.enemies;
    for (let i = 0; i < es.length; i++) {
      const e = es[i]!;
      if (e.spawn > 0 || e.dead) continue;
      const c = this.cell(e.x, e.y);
      this.next[i] = this.head[c]!;
      this.head[c] = i;
    }
  }

  private cell(x: number, y: number): number {
    let cx = Math.floor(x / GRID);
    let cy = Math.floor(y / GRID);
    cx = cx < 0 ? 0 : cx >= COLS ? COLS - 1 : cx;
    cy = cy < 0 ? 0 : cy >= COLS ? COLS - 1 : cy;
    return cy * COLS + cx;
  }

  // ───────── director ─────────
  private threat(): number {
    let t = 0;
    for (const e of this.enemies) if (!e.dead) t += ENEMIES[e.kind]!.cost;
    return t;
  }

  private director(): void {
    const t = this.time;
    if (this.tick === this.nextBoss - 180) this.ev(Ev.BossWarn);
    if (this.tick >= this.nextBoss) {
      this.nextBoss += BOSS_EVERY;
      this.spawnBoss();
    }
    if (--this.spawnCd > 0) return;
    const target = (4 + t * 0.32 + t * t * 0.0004) * (this.bossAlive > 0 ? 0.55 : 1);
    const cap = target > 260 ? 260 : target;
    if (this.threat() >= cap || this.enemies.length >= MAX_ENEMIES - 20) {
      this.spawnCd = 10;
      return;
    }
    const r = this.rng;
    const w = [10, t >= 14 ? 4 : 0, t >= 45 ? 3 : 0, t >= 70 ? 3 : 0, t >= 95 ? 2 : 0];
    const order = [Kind.Drifter, Kind.Swarmer, Kind.Shooter, Kind.Dasher, Kind.Tank];
    let sum = 0;
    for (const x of w) sum += x;
    let roll = r.next() * sum;
    let kind: number = Kind.Drifter;
    for (let i = 0; i < w.length; i++) {
      roll -= w[i]!;
      if (roll <= 0) {
        kind = order[i]!;
        break;
      }
    }
    if (kind === Kind.Swarmer) {
      const n = 5 + Math.min(9, Math.floor(t / 40));
      const [ax, ay] = this.spawnPoint();
      for (let i = 0; i < n; i++) this.spawnEnemy(kind, ax + r.range(-55, 55), ay + r.range(-55, 55), 40);
    } else {
      const [x, y] = this.spawnPoint();
      this.spawnEnemy(kind, x, y, 40);
    }
    const base = 20 - Math.min(14, t / 14);
    this.spawnCd = Math.floor(base + r.next() * 8);
  }

  private spawnPoint(): [number, number] {
    const p = this.player;
    const r = this.rng;
    let x = 0;
    let y = 0;
    for (let i = 0; i < 10; i++) {
      x = r.range(40, ARENA - 40);
      y = r.range(40, ARENA - 40);
      const dx = x - p.x;
      const dy = y - p.y;
      if (dx * dx + dy * dy > 380 * 380) return [x, y];
    }
    return [p.x < ARENA / 2 ? ARENA - 60 : 60, p.y < ARENA / 2 ? ARENA - 60 : 60];
  }

  private spawnEnemy(kind: number, x: number, y: number, spawn: number): Enemy {
    const d = ENEMIES[kind]!;
    const t = this.time;
    const hpMul = 1 + t / 90 + (t * t) / 48000;
    const spMul = 1 + (t / 450 > 0.5 ? 0.5 : t / 450);
    const m = d.r;
    const hp = kind === Kind.Boss ? d.hp + this.bosses * 1500 : d.hp * hpMul;
    const e: Enemy = {
      id: this.nextId++, kind,
      x: x < m ? m : x > ARENA - m ? ARENA - m : x,
      y: y < m ? m : y > ARENA - m ? ARENA - m : y,
      px: 0, py: 0,
      fx: 0, fy: 1, kx: 0, ky: 0, hp, maxHp: hp, r: d.r, speed: d.speed * spMul,
      spawn, state: 0, timer: 0, flash: 0, bladeCd: 0, dashMark: 0, phase: 0, dead: false, tx: 0, ty: 0,
    };
    if (kind === Kind.Shooter) e.timer = 70 + this.rng.int(60);
    if (kind === Kind.Boss) e.timer = 120;
    this.enemies.push(e);
    e.px = e.x;
    e.py = e.y;
    if (spawn > 0) this.ev(Ev.Spawn, e.x, e.y, e.r, spawn);
    return e;
  }

  private spawnBoss(): void {
    const p = this.player;
    const x = p.x < ARENA / 2 ? ARENA - 220 : 220;
    const y = p.y < ARENA / 2 ? ARENA - 220 : 220;
    const e = this.spawnEnemy(Kind.Boss, x, y, 90);
    this.bossAlive++;
    this.ev(Ev.BossSpawn, e.x, e.y);
  }

  // ───────── enemies ─────────
  private updateEnemies(): void {
    const p = this.player;
    const es = this.enemies;
    for (let i = 0; i < es.length; i++) {
      const e = es[i]!;
      if (e.dead) continue;
      if (e.spawn > 0) {
        e.spawn--;
        continue;
      }
      let dx = p.x - e.x;
      let dy = p.y - e.y;
      let d = Math.sqrt(dx * dx + dy * dy);
      if (d < 0.001) d = 0.001;
      const ux = dx / d;
      const uy = dy / d;
      e.fx = ux;
      e.fy = uy;
      let vx = 0;
      let vy = 0;

      switch (e.kind) {
        case Kind.Drifter:
        case Kind.Swarmer:
        case Kind.Tank:
          vx = ux * e.speed;
          vy = uy * e.speed;
          break;
        case Kind.Dasher:
          if (e.state === 0) {
            vx = ux * e.speed;
            vy = uy * e.speed;
            e.timer++;
            if (d < 380 || e.timer > 150) {
              e.state = 1;
              e.timer = 42;
              e.tx = ux;
              e.ty = uy;
            }
          } else if (e.state === 1) {
            e.fx = e.tx = ux;
            e.fy = e.ty = uy;
            if (--e.timer <= 0) {
              e.state = 2;
              e.timer = 26;
            }
          } else if (e.state === 2) {
            vx = e.tx * 14.5;
            vy = e.ty * 14.5;
            e.fx = e.tx;
            e.fy = e.ty;
            if (--e.timer <= 0) {
              e.state = 3;
              e.timer = 50;
            }
          } else if (--e.timer <= 0) {
            e.state = 0;
            e.timer = 0;
          }
          break;
        case Kind.Shooter: {
          if (d > 480) {
            vx = ux * e.speed;
            vy = uy * e.speed;
          } else if (d < 340) {
            vx = -ux * e.speed;
            vy = -uy * e.speed;
          } else {
            const s = e.id % 2 === 0 ? 1 : -1;
            vx = -uy * s * e.speed * 0.8;
            vy = ux * s * e.speed * 0.8;
          }
          if (--e.timer <= 0) {
            e.timer = 130;
            this.enemyBullet(e.x, e.y, ux * 4.4, uy * 4.4, 7);
            this.ev(Ev.EnemyShoot, e.x, e.y);
          }
          break;
        }
        case Kind.Boss:
          this.updateBoss(e, ux, uy, d);
          vx = ux * e.speed;
          vy = uy * e.speed;
          break;
      }

      e.kx *= 0.82;
      e.ky *= 0.82;
      e.x += vx + e.kx;
      e.y += vy + e.ky;

      // separation
      if (e.kind !== Kind.Boss) {
        let cx = Math.floor(e.x / GRID);
        let cy = Math.floor(e.y / GRID);
        cx = cx < 0 ? 0 : cx >= COLS ? COLS - 1 : cx;
        cy = cy < 0 ? 0 : cy >= COLS ? COLS - 1 : cy;
        for (let oy = cy - 1; oy <= cy + 1; oy++) {
          if (oy < 0 || oy >= COLS) continue;
          for (let ox = cx - 1; ox <= cx + 1; ox++) {
            if (ox < 0 || ox >= COLS) continue;
            for (let j = this.head[oy * COLS + ox]!; j !== -1; j = this.next[j]!) {
              if (j === i) continue;
              const o = es[j]!;
              const sx = e.x - o.x;
              const sy = e.y - o.y;
              const rr = (e.r + o.r) * 0.85;
              const dd = sx * sx + sy * sy;
              if (dd < rr * rr && dd > 0.0001) {
                const dist = Math.sqrt(dd);
                const push = ((rr - dist) / dist) * 0.35;
                e.x += sx * push;
                e.y += sy * push;
              }
            }
          }
        }
      }
      const m = e.r;
      e.x = e.x < m ? m : e.x > ARENA - m ? ARENA - m : e.x;
      e.y = e.y < m ? m : e.y > ARENA - m ? ARENA - m : e.y;
      dx = 0;
      dy = 0;
    }
  }

  private updateBoss(e: Enemy, ux: number, uy: number, _d: number): void {
    const hpFrac = e.hp / e.maxHp;
    const phase = hpFrac < 0.33 ? 2 : hpFrac < 0.66 ? 1 : 0;
    e.phase = phase;
    this.bossTurnTick();
    if (--e.timer <= 0) {
      e.timer = phase === 0 ? 150 : phase === 1 ? 120 : 100;
      const n = 16 + phase * 4;
      let cx = this.bossTurnX;
      let cy = this.bossTurnY;
      const step = n === 16 ? RING_STEP : n === 20 ? [0.9510565162951535, 0.3090169943749474] : [0.9659258262890683, 0.25881904510252074];
      for (let i = 0; i < n; i++) {
        this.enemyBullet(e.x, e.y, cx * 3.6, cy * 3.6, 8);
        const nx = cx * step[0]! - cy * step[1]!;
        const ny = cx * step[1]! + cy * step[0]!;
        cx = nx;
        cy = ny;
      }
      this.ev(Ev.EnemyShoot, e.x, e.y, 1);
      if (phase === 2) {
        this.enemyBullet(e.x, e.y, ux * 5.2, uy * 5.2, 8);
        this.enemyBullet(e.x, e.y, (ux * SPREAD[3]![0] - uy * SPREAD[3]![1]) * 5.2, (ux * SPREAD[3]![1] + uy * SPREAD[3]![0]) * 5.2, 8);
        this.enemyBullet(e.x, e.y, (ux * SPREAD[3]![0] + uy * SPREAD[3]![1]) * 5.2, (-ux * SPREAD[3]![1] + uy * SPREAD[3]![0]) * 5.2, 8);
      }
    }
    e.bladeCd = e.bladeCd > 0 ? e.bladeCd - 1 : 0;
    if (this.tick % 420 === 0 && this.enemies.length < MAX_ENEMIES - 20) {
      for (let i = 0; i < 5 + phase * 2; i++) this.spawnEnemy(Kind.Swarmer, e.x + this.rng.range(-90, 90), e.y + this.rng.range(-90, 90), 30);
    }
  }

  private bossTurnTick(): void {
    const nx = this.bossTurnX * BOSS_TURN[0] - this.bossTurnY * BOSS_TURN[1];
    const ny = this.bossTurnX * BOSS_TURN[1] + this.bossTurnY * BOSS_TURN[0];
    const l = Math.sqrt(nx * nx + ny * ny);
    this.bossTurnX = nx / l;
    this.bossTurnY = ny / l;
  }

  private enemyBullet(x: number, y: number, vx: number, vy: number, r: number): void {
    if (this.ebullets.length > 400) return;
    this.ebullets.push({ x, y, px: x, py: y, vx, vy, r, life: 320 });
  }

  // ───────── weapons ─────────
  private updateWeapons(): void {
    const p = this.player;

    if (--p.fireCd <= 0) {
      let best: Enemy | null = null;
      let bd = 700 * 700;
      for (const e of this.enemies) {
        if (e.dead || e.spawn > 0) continue;
        const dx = e.x - p.x;
        const dy = e.y - p.y;
        const d = dx * dx + dy * dy;
        if (d < bd) {
          bd = d;
          best = e;
        }
      }
      if (best) {
        const dx = best.x - p.x;
        const dy = best.y - p.y;
        const l = Math.sqrt(dx * dx + dy * dy) || 1;
        this.fire(dx / l, dy / l);
        p.fireCd = this.fireInt;
      } else p.fireCd = 4;
    }

    if (this.blades > 0) this.updateBlades();

    if (this.novaLv > 0 && --p.novaCd <= 0) {
      p.novaCd = NOVA_INT[this.novaLv]!;
      this.nova();
    }
    if (this.arcLv > 0 && --p.arcCd <= 0) {
      p.arcCd = ARC_INT[this.arcLv]!;
      this.arc();
    }
  }

  private fire(dx: number, dy: number): void {
    const p = this.player;
    const n = this.shots;
    this.ev(Ev.Shoot, p.x, p.y);
    for (let i = 0; i < n; i++) {
      // offsets in units of 4.5°: n=1 → 0, n=2 → ±1, n=3 → -2,0,2, n=4 → ±1,±3, n=5 → -4,-2,0,2,4
      const k = n === 1 ? 0 : n % 2 === 1 ? (i - (n - 1) / 2) * 2 : (i - (n / 2 - 0.5)) * 2;
      const a = k < 0 ? -k : k;
      const c = SPREAD[a]![0];
      const s = k < 0 ? -SPREAD[a]![1] : SPREAD[a]![1];
      const vx = (dx * c - dy * s) * 15;
      const vy = (dx * s + dy * c) * 15;
      this.bullets.push({ x: p.x, y: p.y, px: p.x, py: p.y, vx, vy, dmg: this.dmg, r: 6, life: 70, pierce: this.pierce, bounce: this.bounce, hit: [] });
    }
  }

  private updateBlades(): void {
    const p = this.player;
    let ox = p.ox * ORBIT_STEP[0] - p.oy * ORBIT_STEP[1];
    let oy = p.ox * ORBIT_STEP[1] + p.oy * ORBIT_STEP[0];
    const l = Math.sqrt(ox * ox + oy * oy);
    ox /= l;
    oy /= l;
    p.ox = ox;
    p.oy = oy;
    const n = this.blades;
    const sp = n >= 2 ? BLADE_SPACING[n]! : [1, 0];
    const rad = 66 + n * 4;
    let bx = ox;
    let by = oy;
    for (let i = 0; i < n; i++) {
      const x = p.x + bx * rad;
      const y = p.y + by * rad;
      for (const e of this.enemies) {
        if (e.dead || e.spawn > 0 || e.bladeCd > 0) continue;
        const dx = e.x - x;
        const dy = e.y - y;
        const rr = e.r + 14;
        if (dx * dx + dy * dy < rr * rr) {
          e.bladeCd = 14;
          this.hitEnemy(e, 14 + this.dmg * 0.6, dx, dy, 4);
          this.ev(Ev.Blade, x, y);
        }
      }
      const nx = bx * sp[0]! - by * sp[1]!;
      const ny = bx * sp[1]! + by * sp[0]!;
      bx = nx;
      by = ny;
    }
    for (const e of this.enemies) if (e.bladeCd > 0 && e.kind !== Kind.Boss) e.bladeCd--;
  }

  bladePositions(out: number[]): void {
    out.length = 0;
    const p = this.player;
    const n = this.blades;
    if (n === 0) return;
    const sp = n >= 2 ? BLADE_SPACING[n]! : [1, 0];
    const rad = 66 + n * 4;
    let bx = p.ox;
    let by = p.oy;
    for (let i = 0; i < n; i++) {
      out.push(p.x + bx * rad, p.y + by * rad);
      const nx = bx * sp[0]! - by * sp[1]!;
      const ny = bx * sp[1]! + by * sp[0]!;
      bx = nx;
      by = ny;
    }
  }

  private nova(): void {
    const p = this.player;
    const R = 190 + this.novaLv * 25;
    const dmg = 35 + this.novaLv * 18;
    this.ev(Ev.Nova, p.x, p.y, R);
    for (const e of this.enemies) {
      if (e.dead || e.spawn > 0) continue;
      const dx = e.x - p.x;
      const dy = e.y - p.y;
      if (dx * dx + dy * dy < (R + e.r) * (R + e.r)) this.hitEnemy(e, dmg, dx, dy, 10);
    }
    for (const b of this.ebullets) {
      const dx = b.x - p.x;
      const dy = b.y - p.y;
      if (dx * dx + dy * dy < R * R) b.life = 0;
    }
  }

  private arc(): void {
    const p = this.player;
    const n = 1 + this.arcLv;
    const dmg = 20 + this.arcLv * 8;
    const used: Enemy[] = [];
    let fromX = p.x;
    let fromY = p.y;
    for (let k = 0; k < n; k++) {
      let best: Enemy | null = null;
      let bd = 380 * 380;
      for (const e of this.enemies) {
        if (e.dead || e.spawn > 0 || used.indexOf(e) !== -1) continue;
        const dx = e.x - fromX;
        const dy = e.y - fromY;
        const d = dx * dx + dy * dy;
        if (d < bd) {
          bd = d;
          best = e;
        }
      }
      if (!best) break;
      used.push(best);
      this.ev(Ev.Arc, fromX, fromY, best.x, best.y);
      this.hitEnemy(best, dmg, best.x - fromX, best.y - fromY, 3);
      fromX = best.x;
      fromY = best.y;
    }
  }

  // ───────── bullets ─────────
  private updateBullets(): void {
    const bs = this.bullets;
    for (let i = 0; i < bs.length; i++) {
      const b = bs[i]!;
      b.x += b.vx;
      b.y += b.vy;
      b.life--;
      if (b.bounce > 0) {
        if (b.x < 0 || b.x > ARENA) {
          b.vx = -b.vx;
          b.x = b.x < 0 ? -b.x : 2 * ARENA - b.x;
          b.bounce--;
        }
        if (b.y < 0 || b.y > ARENA) {
          b.vy = -b.vy;
          b.y = b.y < 0 ? -b.y : 2 * ARENA - b.y;
          b.bounce--;
        }
      } else if (b.x < -20 || b.x > ARENA + 20 || b.y < -20 || b.y > ARENA + 20) b.life = 0;
      if (b.life <= 0) continue;

      let cx0 = Math.floor((b.x - 100) / GRID);
      let cx1 = Math.floor((b.x + 100) / GRID);
      let cy0 = Math.floor((b.y - 100) / GRID);
      let cy1 = Math.floor((b.y + 100) / GRID);
      cx0 = cx0 < 0 ? 0 : cx0;
      cy0 = cy0 < 0 ? 0 : cy0;
      cx1 = cx1 >= COLS ? COLS - 1 : cx1;
      cy1 = cy1 >= COLS ? COLS - 1 : cy1;
      outer: for (let cy = cy0; cy <= cy1; cy++) {
        for (let cx = cx0; cx <= cx1; cx++) {
          for (let j = this.head[cy * COLS + cx]!; j !== -1; j = this.next[j]!) {
            const e = this.enemies[j]!;
            if (e.dead) continue;
            const dx = e.x - b.x;
            const dy = e.y - b.y;
            const rr = e.r + b.r;
            if (dx * dx + dy * dy > rr * rr) continue;
            if (b.hit.indexOf(e.id) !== -1) continue;
            this.hitEnemy(e, b.dmg, b.vx, b.vy, 2.2);
            if (b.pierce > 0) {
              b.pierce--;
              b.hit.push(e.id);
            } else {
              b.life = 0;
              break outer;
            }
          }
        }
      }
    }
  }

  private updateEnemyBullets(): void {
    const p = this.player;
    const bs = this.ebullets;
    for (let i = 0; i < bs.length; i++) {
      const b = bs[i]!;
      b.x += b.vx;
      b.y += b.vy;
      b.life--;
      if (b.x < -30 || b.x > ARENA + 30 || b.y < -30 || b.y > ARENA + 30) b.life = 0;
      if (b.life <= 0) continue;
      const dx = p.x - b.x;
      const dy = p.y - b.y;
      const rr = PLAYER.r + b.r - 3;
      if (dx * dx + dy * dy < rr * rr && this.hurt()) b.life = 0;
    }
  }

  // ───────── damage & kills ─────────
  hitEnemy(e: Enemy, dmg: number, dirx: number, diry: number, knock: number): void {
    if (e.dead || e.spawn > 0) return;
    e.hp -= dmg;
    e.flash = 5;
    const l = Math.sqrt(dirx * dirx + diry * diry) || 1;
    const k = e.kind === Kind.Boss ? 0 : e.kind === Kind.Tank ? knock * 0.3 : knock;
    e.kx += (dirx / l) * k;
    e.ky += (diry / l) * k;
    this.ev(Ev.Hit, e.x, e.y, e.kind, dmg);
    if (e.hp <= 0) this.kill(e);
  }

  private kill(e: Enemy): void {
    e.dead = true;
    const d = ENEMIES[e.kind]!;
    this.kills++;
    this.combo++;
    if (this.combo > this.bestCombo) this.bestCombo = this.combo;
    this.comboT = 150;
    const pts = Math.floor(d.score * this.multiplier);
    this.score += pts;
    this.ev(Ev.Kill, e.x, e.y, e.kind, pts);

    this.dropGem(e.x, e.y, d.xp, false);
    if (e.kind === Kind.Tank) {
      for (let i = 0; i < 3; i++) {
        const a = this.spawnEnemy(Kind.Swarmer, e.x + this.rng.range(-30, 30), e.y + this.rng.range(-30, 30), 18);
        a.kx = this.rng.range(-5, 5);
        a.ky = this.rng.range(-5, 5);
      }
    }
    if (e.kind === Kind.Boss) {
      this.bossAlive--;
      this.bosses++;
      for (let i = 0; i < 8; i++) this.dropGem(e.x + this.drng.range(-60, 60), e.y + this.drng.range(-60, 60), 5, false);
      this.dropGem(e.x, e.y, 0, true);
      this.ebullets.length = 0;
      this.ev(Ev.BossDead, e.x, e.y);
    } else if ((e.kind === Kind.Shooter || e.kind === Kind.Dasher || e.kind === Kind.Tank) && this.drng.next() < 0.045) {
      this.dropGem(e.x, e.y, 0, true);
    }
    const vk = VAMP_KILLS[this.ups[UP.vamp!]!]!;
    if (vk > 0 && ++this.vampCount >= vk) {
      this.vampCount = 0;
      this.heal(1);
    }
  }

  private dropGem(x: number, y: number, v: number, heart: boolean): void {
    if (this.gems.length >= MAX_GEMS && !heart) {
      this.gems[this.gems.length - 1]!.v += v;
      return;
    }
    this.gems.push({ x, y, v, pulled: false, vx: 0, vy: 0, heart });
  }

  private heal(n: number): void {
    const p = this.player;
    if (p.hp < p.maxHp) {
      p.hp = Math.min(p.maxHp, p.hp + n);
      this.ev(Ev.Heal, p.x, p.y);
    }
  }

  /** Returns true when damage was actually applied. */
  private hurt(): boolean {
    const p = this.player;
    if (p.iframes > 0 || p.dashT > 0) return false;
    p.hp--;
    p.iframes = PLAYER.iframes;
    this.combo = this.combo >> 1;
    this.ev(Ev.Hurt, p.x, p.y);
    // shove nearby enemies away to give breathing room
    for (const e of this.enemies) {
      if (e.dead || e.spawn > 0 || e.kind === Kind.Boss) continue;
      const dx = e.x - p.x;
      const dy = e.y - p.y;
      if (dx * dx + dy * dy < 140 * 140) {
        const l = Math.sqrt(dx * dx + dy * dy) || 1;
        e.kx += (dx / l) * 9;
        e.ky += (dy / l) * 9;
      }
    }
    if (p.hp <= 0) this.die();
    return true;
  }

  private die(): void {
    this.state = 'dead';
    this.ev(Ev.Death, this.player.x, this.player.y);
  }

  private contactDamage(): void {
    const p = this.player;
    if (p.iframes > 0 || p.dashT > 0) return;
    for (const e of this.enemies) {
      if (e.dead || e.spawn > 0) continue;
      if (e.kind === Kind.Dasher && e.state === 1) continue;
      const dx = p.x - e.x;
      const dy = p.y - e.y;
      const rr = PLAYER.r + e.r * 0.85;
      if (dx * dx + dy * dy < rr * rr) {
        this.hurt();
        return;
      }
    }
  }

  private updateGems(): void {
    const p = this.player;
    const gs = this.gems;
    for (let i = 0; i < gs.length; i++) {
      const g = gs[i]!;
      const dx = p.x - g.x;
      const dy = p.y - g.y;
      const d2 = dx * dx + dy * dy;
      if (!g.pulled && d2 < this.magnet * this.magnet) g.pulled = true;
      if (g.pulled) {
        const d = Math.sqrt(d2) || 1;
        const sp = 7 + (d < 200 ? 6 : 0);
        g.vx = (dx / d) * sp;
        g.vy = (dy / d) * sp;
        g.x += g.vx;
        g.y += g.vy;
      }
      const rr = PLAYER.r + PLAYER.gemR + 4;
      if (d2 < rr * rr) {
        if (g.heart) {
          this.heal(1);
          this.ev(Ev.Heart, g.x, g.y);
        } else {
          this.xp += g.v;
          this.ev(Ev.Gem, g.x, g.y, g.v);
          while (this.xp >= this.xpNeed) {
            this.xp -= this.xpNeed;
            this.level++;
            this.pending++;
          }
        }
        g.v = -1;
      }
    }
  }

  private cleanup(): void {
    let w = 0;
    const es = this.enemies;
    for (let i = 0; i < es.length; i++) if (!es[i]!.dead) es[w++] = es[i]!;
    es.length = w;
    w = 0;
    const bs = this.bullets;
    for (let i = 0; i < bs.length; i++) if (bs[i]!.life > 0) bs[w++] = bs[i]!;
    bs.length = w;
    w = 0;
    const eb = this.ebullets;
    for (let i = 0; i < eb.length; i++) if (eb[i]!.life > 0) eb[w++] = eb[i]!;
    eb.length = w;
    w = 0;
    const gs = this.gems;
    for (let i = 0; i < gs.length; i++) if (gs[i]!.v >= 0) gs[w++] = gs[i]!;
    gs.length = w;
  }

  // ───────── upgrades ─────────
  private openChoice(): void {
    const cands: number[] = [];
    const ws: number[] = [];
    for (let i = 0; i < UPGRADES.length; i++) {
      if (this.ups[i]! < UPGRADES[i]!.max) {
        cands.push(i);
        ws.push(UPGRADES[i]!.weight);
      }
    }
    this.offers = [];
    const n = Math.min(3, cands.length);
    for (let k = 0; k < n; k++) {
      let sum = 0;
      for (const w of ws) sum += w;
      let roll = this.urng.next() * sum;
      let idx = 0;
      for (let i = 0; i < ws.length; i++) {
        roll -= ws[i]!;
        if (roll <= 0) {
          idx = i;
          break;
        }
        idx = i;
      }
      this.offers.push(cands[idx]!);
      cands.splice(idx, 1);
      ws.splice(idx, 1);
    }
    if (this.offers.length === 0) this.offers.push(-1);
    this.state = 'choose';
    this.ev(Ev.LevelUp);
  }

  choose(i: number): boolean {
    if (this.state !== 'choose' || i < 0 || i >= this.offers.length) return false;
    const id = this.offers[i]!;
    const p = this.player;
    if (id === -1) {
      this.score += 1500;
      this.overloads++;
      this.heal(1);
    } else {
      this.ups[id]!++;
      this.recalc();
      if (UPGRADES[id]!.id === 'shield') {
        p.maxHp++;
        this.heal(1);
      }
      if (UPGRADES[id]!.id === 'glass') {
        p.maxHp = Math.max(1, p.maxHp - 1);
        if (p.hp > p.maxHp) p.hp = p.maxHp;
      }
    }
    this.pending--;
    this.offers = [];
    this.state = 'play';
    p.iframes = Math.max(p.iframes, 60);
    this.ev(Ev.Choose);
    if (this.pending > 0) this.openChoice();
    return true;
  }

  /** Dev-only: grants upgrade levels directly (breaks replay verification, never used in production). */
  debugGrant(id: string, level: number): void {
    this.ups[UP[id]!] = level;
    this.recalc();
  }

  private recalc(): void {
    const u = (id: string) => this.ups[UP[id]!]!;
    this.glass = u('glass') > 0;
    this.fireInt = FIRE_INT[u('rapid')]!;
    this.dmg = DMG[u('heavy')]! * (this.glass ? 1.5 : 1);
    this.shots = 1 + u('twin');
    this.pierce = u('pierce');
    this.bounce = u('bounce');
    this.blades = u('orbit');
    this.novaLv = u('nova');
    this.arcLv = u('arc');
    this.speed = PLAYER.speed * (1 + 0.1 * u('swift'));
    this.dashCdMax = DASH_CD[u('dash')]!;
    this.phaseDash = u('dash');
    this.magnet = 110 * (1 + 0.45 * u('magnet'));
  }
}
