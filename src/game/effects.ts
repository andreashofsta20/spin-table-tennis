export enum Tint {
  Cyan = 0,
  Magenta = 1,
  White = 2,
}

const MAX_PARTICLES = 320;
const MAX_RINGS = 10;

export class Effects {
  px = new Float32Array(MAX_PARTICLES);
  py = new Float32Array(MAX_PARTICLES);
  pvx = new Float32Array(MAX_PARTICLES);
  pvy = new Float32Array(MAX_PARTICLES);
  life = new Float32Array(MAX_PARTICLES);
  maxLife = new Float32Array(MAX_PARTICLES);
  size = new Float32Array(MAX_PARTICLES);
  tint = new Uint8Array(MAX_PARTICLES);
  private cursor = 0;

  ringX = new Float32Array(MAX_RINGS);
  ringY = new Float32Array(MAX_RINGS);
  ringAge = new Float32Array(MAX_RINGS).fill(1);
  ringTint = new Uint8Array(MAX_RINGS);
  private ringCursor = 0;

  shake = 0;
  goalFlash: [number, number] = [0, 0];

  density = 1;
  motion = 1;

  burst(x: number, y: number, dirX: number, count: number, speed: number, tint: Tint): void {
    const n = Math.round(count * this.density);
    for (let i = 0; i < n; i++) {
      const k = this.cursor++ % MAX_PARTICLES;
      const a = (Math.random() - 0.5) * Math.PI * 1.1;
      const s = speed * (0.35 + Math.random() * 0.75);
      this.px[k] = x;
      this.py[k] = y;
      this.pvx[k] = Math.cos(a) * s * dirX;
      this.pvy[k] = Math.sin(a) * s;
      this.maxLife[k] = this.life[k] = 0.35 + Math.random() * 0.45;
      this.size[k] = 2 + Math.random() * 3.5;
      this.tint[k] = Math.random() < 0.22 ? Tint.White : tint;
    }
  }

  explode(x: number, y: number, count: number, speed: number, tint: Tint): void {
    const n = Math.round(count * this.density);
    for (let i = 0; i < n; i++) {
      const k = this.cursor++ % MAX_PARTICLES;
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.2 + Math.random() * 0.9);
      this.px[k] = x;
      this.py[k] = y;
      this.pvx[k] = Math.cos(a) * s;
      this.pvy[k] = Math.sin(a) * s;
      this.maxLife[k] = this.life[k] = 0.5 + Math.random() * 0.7;
      this.size[k] = 2 + Math.random() * 4;
      this.tint[k] = Math.random() < 0.2 ? Tint.White : tint;
    }
  }

  ring(x: number, y: number, tint: Tint): void {
    const k = this.ringCursor++ % MAX_RINGS;
    this.ringX[k] = x;
    this.ringY[k] = y;
    this.ringAge[k] = 0;
    this.ringTint[k] = tint;
  }

  addShake(amount: number): void {
    this.shake = Math.min(1, this.shake + amount * this.motion);
  }

  update(dt: number): void {
    const drag = Math.exp(-2.4 * dt);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      this.px[i] += this.pvx[i] * dt;
      this.py[i] += this.pvy[i] * dt;
      this.pvx[i] *= drag;
      this.pvy[i] *= drag;
    }
    for (let i = 0; i < MAX_RINGS; i++) if (this.ringAge[i] < 1) this.ringAge[i] += dt * 3.2;
    this.shake = Math.max(0, this.shake - dt * 3.5);
    this.goalFlash[0] = Math.max(0, this.goalFlash[0] - dt * 2.2);
    this.goalFlash[1] = Math.max(0, this.goalFlash[1] - dt * 2.2);
  }

  clear(): void {
    this.life.fill(0);
    this.ringAge.fill(1);
    this.shake = 0;
    this.goalFlash = [0, 0];
  }

  get particleCount(): number {
    return MAX_PARTICLES;
  }
  get ringCount(): number {
    return MAX_RINGS;
  }
}
