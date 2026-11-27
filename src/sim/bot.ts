import { BALL_R, H, TABLE, copyBall, newBall, predict, step, type Ball, type PhysEvent } from './physics';
import { clampTarget, solveShot } from './shot';

export interface BotLevel {
  name: string;
  maxSpeed: number; // m/s paddle travel
  reach: number; // m – how far from the ball the paddle can still connect
  reaction: number; // s before it starts moving after a bounce
  noise: number; // m std-dev of interception/aim error
  power: [number, number]; // outgoing speed range m/s
  spin: number; // rad/s typical spin
  miss: number; // probability of a mistimed swing
  tactics: number; // 0..1 chance to aim away from the opponent
}

export const LEVELS: BotLevel[] = [
  { name: 'Rookie', maxSpeed: 3.4, reach: 0.145, reaction: 0.16, noise: 0.1, power: [5.2, 7], spin: 70, miss: 0.06, tactics: 0.1 },
  { name: 'Club', maxSpeed: 4.2, reach: 0.15, reaction: 0.12, noise: 0.065, power: [5.8, 8.6], spin: 140, miss: 0.035, tactics: 0.4 },
  { name: 'Pro', maxSpeed: 5, reach: 0.155, reaction: 0.09, noise: 0.045, power: [6.8, 10.5], spin: 230, miss: 0.02, tactics: 0.75 },
  { name: 'Elite', maxSpeed: 6, reach: 0.16, reaction: 0.05, noise: 0.028, power: [7.8, 12], spin: 320, miss: 0.01, tactics: 0.95 },
];

export interface Rand {
  (): number;
}

const gauss = (r: Rand) => Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(6.2832 * r());

/** Where (x, y, time) will the ball be when it reaches the plane z = zPlane? */
export function predictAtPlane(start: Ball, zPlane: number, maxT = 2): { x: number; y: number; t: number } | null {
  const b = copyBall(start);
  const ev: PhysEvent[] = [];
  let t = 0;
  const dir = Math.sign(zPlane - b.z) || 1;
  while (t < maxT) {
    step(b, [], ev);
    t += H;
    ev.length = 0;
    if ((zPlane - b.z) * dir <= 0) return { x: b.x, y: b.y, t };
    if (b.y < BALL_R * 1.2) return null;
  }
  return null;
}

export interface BotShot {
  vx: number; vy: number; vz: number;
  wx: number; wy: number; wz: number;
}

export class Bot {
  px = 0;
  py = TABLE.y + 0.25;
  private tx = 0;
  private ty = TABLE.y + 0.25;
  private timer = 0;
  private offX = 0;
  private offY = 0;
  private wasIncoming = false;
  private willMiss = false;
  vx = 0;
  vy = 0;

  constructor(
    readonly level: BotLevel,
    readonly side: 0 | 1,
    private readonly rand: Rand = Math.random,
  ) {
    this.px = 0;
  }

  private planeAbs = 1.82;

  get plane(): number {
    return this.side === 1 ? -this.planeAbs : this.planeAbs;
  }

  /** After the ball bounces on our half, choose where along the table we strike it. */
  setBounce(z: number): void {
    this.planeAbs = Math.max(1.0, Math.min(1.9, Math.abs(z) + 0.28));
  }

  resetPlane(): void {
    this.planeAbs = 1.82;
  }

  reset(): void {
    this.wasIncoming = false;
    this.timer = 0;
    this.planeAbs = 1.82;
  }

  /** Move toward the predicted interception. `canHit`: ball has legally bounced on our side and is coming to us. */
  update(dt: number, ball: Ball, canHit: boolean, rally = 0): void {
    const L = this.level;
    if (canHit) {
      if (!this.wasIncoming) {
        this.wasIncoming = true;
        this.timer = L.reaction;
        const sp = Math.sqrt(ball.vx * ball.vx + ball.vy * ball.vy + ball.vz * ball.vz);
        const spin = Math.sqrt(ball.wx * ball.wx + ball.wy * ball.wy + ball.wz * ball.wz);
        const pressure = Math.max(0, Math.min(1.5, (sp - 6) / 8)) + spin / 700;
        // returning a serve should be reliable at every level
        const serveEase = rally === 0 ? 0.55 : 1;
        const fatigue = (1 + rally * 0.015) * serveEase;
        this.offX = gauss(this.rand) * L.noise * (1 + pressure * 1.4) * fatigue;
        this.offY = gauss(this.rand) * L.noise * 0.6 * (1 + pressure) * fatigue;
        this.willMiss = this.rand() < L.miss * (1 + pressure * 2.5) * (rally === 0 ? 0.3 : 1) + Math.max(0, rally - 14) * 0.012;
      }
      this.timer -= dt;
      if (this.timer <= 0) {
        const p = predictAtPlane(ball, this.plane);
        if (p) {
          this.tx = p.x + this.offX;
          this.ty = Math.max(this.planeAbs < 1.42 ? TABLE.y + 0.06 : TABLE.y - 0.3, Math.min(TABLE.y + 0.85, p.y + this.offY));
          if (this.willMiss) this.tx += (this.tx > this.px ? 1 : -1) * 0.35;
        }
      }
    } else {
      this.wasIncoming = false;
      this.tx = this.px + (0 - this.px) * 0.02; // drift to centre
      this.ty = TABLE.y + 0.22;
    }
    const dx = this.tx - this.px;
    const dy = this.ty - this.py;
    const d = Math.sqrt(dx * dx + dy * dy);
    const maxStep = L.maxSpeed * dt;
    if (d > 1e-5) {
      const k = Math.min(1, maxStep / d);
      this.vx = (dx * k) / dt;
      this.vy = (dy * k) / dt;
      this.px += dx * k;
      this.py += dy * k;
    } else this.vx = this.vy = 0;
  }

  reaches(ball: Ball): boolean {
    const dx = ball.x - this.px;
    const dy = ball.y - this.py;
    return dx * dx + dy * dy <= (this.level.reach + BALL_R) ** 2;
  }

  /** Choose and solve a return shot from the current ball position. */
  chooseShot(ball: Ball, opponentX: number): BotShot | null {
    const L = this.level;
    const r = this.rand;
    const own = this.side;
    const target = 1 - own;
    const speed = L.power[0] + (L.power[1] - L.power[0]) * r();
    // aim: away from the opponent with probability `tactics`, otherwise anywhere
    let tx: number;
    if (r() < L.tactics) tx = (opponentX >= 0 ? -1 : 1) * (0.25 + r() * 0.4);
    else tx = (r() * 2 - 1) * 0.5;
    const depth = 0.35 + r() * 0.75 + (speed - L.power[0]) * 0.03;
    tx += gauss(r) * L.noise * 0.8;
    const t = clampTarget(tx, (target === 0 ? 1 : -1) * depth, target as 0 | 1);
    const kind = r();
    const spin = L.spin * (0.5 + r() * 0.7);
    // for balls travelling toward -z topspin is wx<0; toward +z topspin is wx>0
    const dirSign = target === 1 ? -1 : 1;
    let wx = 0;
    if (kind < 0.5) wx = spin * dirSign; // topspin
    else if (kind < 0.75) wx = -spin * dirSign * 0.7; // backspin
    const wy = r() < 0.3 ? (r() * 2 - 1) * spin * 0.6 : 0;
    for (const sp of [speed, speed * 0.85, speed * 1.2, speed * 0.7]) {
      for (const sw of [[wx, wy], [wx * 0.5, 0], [0, 0]] as const) {
        const b = solveShot({ from: { x: ball.x, y: ball.y, z: ball.z }, spin: { wx: sw[0], wy: sw[1], wz: 0 }, speed: sp, target: t, targetSide: target as 0 | 1 });
        if (b) return { vx: b.vx, vy: b.vy, vz: b.vz, wx: b.wx, wy: b.wy, wz: b.wz };
      }
    }
    return null;
  }
}

/** Serve for a bot: first bounce on its own half, second on the opponent's. */
export function solveServe(side: 0 | 1, rand: Rand, hand: { x: number; y: number; z: number }, targetX: number, spin: number, maxSpeed = 5.2): BotShot | null {
  const dir = side === 1 ? 1 : -1; // direction of travel (toward the opponent)
  const cands: BotShot[] = [];
  for (let el = -0.9; el <= 0.05; el += 0.04) {
    for (const speed of [3.6, 4.4, 5.2, 5.8, 6.4].filter((v) => v <= maxSpeed + 0.01)) {
      const az = Math.atan2(targetX - hand.x, 2.2);
      const b = newBall();
      b.x = hand.x; b.y = hand.y; b.z = hand.z;
      const ch = Math.cos(el);
      b.vx = Math.sin(az) * ch * speed;
      b.vz = Math.cos(az) * ch * speed * dir;
      b.vy = Math.sin(el) * speed;
      b.wx = spin * dir * (rand() < 0.5 ? 1 : -0.5);
      const first = predict(b, 1);
      if (first.kind !== 'table' || first.side !== side) continue;
      // run on to the second bounce
      const c = copyBall(b);
      const ev: PhysEvent[] = [];
      let bounces = 0;
      let netClear = 9;
      let ok = false;
      for (let t = 0; t < 2.2; t += H) {
        const pz = c.z;
        step(c, [], ev);
        if ((pz > 0) !== (c.z > 0) && Math.abs(c.x) < TABLE.netHw) netClear = Math.min(netClear, c.y - BALL_R - TABLE.netTop);
        for (const e of ev) {
          if (e.t === 'table') {
            bounces++;
            if (bounces === 2) ok = e.side !== side && netClear > 0.025 && Math.abs(e.x) < TABLE.hw - 0.05 && Math.abs(e.z) < TABLE.hl - 0.1;
          }
          if (e.t === 'net' || e.t === 'floor') bounces = 99;
        }
        ev.length = 0;
        if (bounces >= 2) break;
      }
      if (ok) cands.push({ vx: b.vx, vy: b.vy, vz: b.vz, wx: b.wx, wy: b.wy, wz: b.wz });
    }
  }
  if (!cands.length) return null;
  return cands[Math.floor(rand() * cands.length)]!;
}
