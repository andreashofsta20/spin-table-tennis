const MAX_P = 800;
const MAX_RINGS = 24;
const MAX_BOLTS = 32;

export const PAL = {
  theme: 0,
  white: 1,
  drifter: 2,
  swarmer: 3,
  dasher: 4,
  tank: 5,
  shooter: 6,
  boss: 7,
  ebullet: 8,
  gem: 9,
  heart: 10,
} as const;

/** Purely cosmetic effects. Uses Math.random – never feeds back into the simulation. */
export class Fx {
  px = new Float32Array(MAX_P);
  py = new Float32Array(MAX_P);
  vx = new Float32Array(MAX_P);
  vy = new Float32Array(MAX_P);
  life = new Float32Array(MAX_P);
  maxLife = new Float32Array(MAX_P);
  size = new Float32Array(MAX_P);
  col = new Uint8Array(MAX_P);
  private cur = 0;

  rx = new Float32Array(MAX_RINGS);
  ry = new Float32Array(MAX_RINGS);
  rAge = new Float32Array(MAX_RINGS).fill(1);
  rMax = new Float32Array(MAX_RINGS);
  rSpeed = new Float32Array(MAX_RINGS);
  rCol = new Uint8Array(MAX_RINGS);
  private rc = 0;

  bx1 = new Float32Array(MAX_BOLTS);
  by1 = new Float32Array(MAX_BOLTS);
  bx2 = new Float32Array(MAX_BOLTS);
  by2 = new Float32Array(MAX_BOLTS);
  bLife = new Float32Array(MAX_BOLTS);
  private bc = 0;

  shake = 0;
  density = 1;
  motion = 1;

  get maxParticles(): number {
    return MAX_P;
  }
  get maxRings(): number {
    return MAX_RINGS;
  }
  get maxBolts(): number {
    return MAX_BOLTS;
  }

  burst(x: number, y: number, n: number, speed: number, col: number, life = 0.5): void {
    const count = Math.max(1, Math.round(n * this.density));
    for (let i = 0; i < count; i++) {
      const k = this.cur++ % MAX_P;
      const a = Math.random() * 6.2832;
      const s = speed * (0.25 + Math.random() * 0.85);
      this.px[k] = x;
      this.py[k] = y;
      this.vx[k] = Math.cos(a) * s;
      this.vy[k] = Math.sin(a) * s;
      this.maxLife[k] = this.life[k] = life * (0.5 + Math.random() * 0.7);
      this.size[k] = 2 + Math.random() * 3.5;
      this.col[k] = Math.random() < 0.2 ? 1 : col;
    }
  }

  ring(x: number, y: number, maxR: number, col: number, speed = 3): void {
    const k = this.rc++ % MAX_RINGS;
    this.rx[k] = x;
    this.ry[k] = y;
    this.rAge[k] = 0;
    this.rMax[k] = maxR;
    this.rSpeed[k] = speed;
    this.rCol[k] = col;
  }

  bolt(x1: number, y1: number, x2: number, y2: number): void {
    const k = this.bc++ % MAX_BOLTS;
    this.bx1[k] = x1;
    this.by1[k] = y1;
    this.bx2[k] = x2;
    this.by2[k] = y2;
    this.bLife[k] = 1;
  }

  addShake(a: number): void {
    this.shake = Math.min(1.2, this.shake + a * this.motion);
  }

  update(dt: number): void {
    const drag = Math.exp(-3 * dt);
    for (let i = 0; i < MAX_P; i++) {
      if (this.life[i]! <= 0) continue;
      this.life[i]! -= dt;
      this.px[i]! += this.vx[i]! * dt;
      this.py[i]! += this.vy[i]! * dt;
      this.vx[i]! *= drag;
      this.vy[i]! *= drag;
    }
    for (let i = 0; i < MAX_RINGS; i++) if (this.rAge[i]! < 1) this.rAge[i]! += dt * this.rSpeed[i]!;
    for (let i = 0; i < MAX_BOLTS; i++) if (this.bLife[i]! > 0) this.bLife[i]! -= dt * 7;
    this.shake = Math.max(0, this.shake - dt * 3);
  }

  clear(): void {
    this.life.fill(0);
    this.rAge.fill(1);
    this.bLife.fill(0);
    this.shake = 0;
  }
}
