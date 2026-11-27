/**
 * Table-tennis physics. Pure TypeScript, no DOM – shared by the game, the bot, tests and (later) the server.
 * Units: metres, seconds, radians. x = left/right, y = up, z = along the table (player at +z, opponent at -z).
 */
export const TABLE = {
  y: 0.76,
  hl: 1.37,
  hw: 0.7625,
  netTop: 0.76 + 0.1525,
  netHw: 0.7625 + 0.1525,
};
export const BALL_R = 0.022;
export const H = 1 / 480; // physics step (sim seconds)
export const TIME_SCALE = 0.62; // sim seconds per real second – keeps the game readable

const MASS_INERTIA = (2 / 3) * BALL_R * BALL_R; // I/m for a hollow sphere
const DRAG = 0.1117;
const MAGNUS = 0.0075;
const G = 9.81;

export interface Ball {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  wx: number; wy: number; wz: number;
}

export const newBall = (): Ball => ({ x: 0, y: TABLE.y + 0.3, z: 0, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 });
export const copyBall = (b: Ball): Ball => ({ ...b });

export interface Paddle {
  side: 0 | 1;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  nx: number; ny: number; nz: number; // face normal (points at the ball)
  radius: number;
  active: boolean;
}

export const newPaddle = (side: 0 | 1): Paddle => ({
  side, x: 0, y: TABLE.y + 0.25, z: side === 0 ? 1.9 : -1.9, vx: 0, vy: 0, vz: 0,
  nx: 0, ny: 0.2, nz: side === 0 ? -1 : 1, radius: 0.135, active: false,
});

export type PhysEvent =
  | { t: 'table'; side: 0 | 1; x: number; z: number; speed: number }
  | { t: 'net'; speed: number }
  | { t: 'floor'; x: number; z: number }
  | { t: 'paddle'; side: 0 | 1; speed: number; spin: number; x: number; y: number; z: number };

export const speedOf = (b: Ball): number => Math.sqrt(b.vx * b.vx + b.vy * b.vy + b.vz * b.vz);
export const spinOf = (b: Ball): number => Math.sqrt(b.wx * b.wx + b.wy * b.wy + b.wz * b.wz);

/** Impulse-based contact with a (possibly moving) surface. Returns normal speed before impact. */
export function impact(b: Ball, nx: number, ny: number, nz: number, svx: number, svy: number, svz: number, e: number, mu: number, spinGain = 1): number {
  // contact point relative to the ball centre is -R * n
  const rx = -BALL_R * nx;
  const ry = -BALL_R * ny;
  const rz = -BALL_R * nz;
  const rvx = b.vx - svx;
  const rvy = b.vy - svy;
  const rvz = b.vz - svz;
  const vn = rvx * nx + rvy * ny + rvz * nz;
  if (vn >= 0) return 0;
  // surface velocity of the ball at the contact point: v + w x r
  const ux = rvx + (b.wy * rz - b.wz * ry);
  const uy = rvy + (b.wz * rx - b.wx * rz);
  const uz = rvz + (b.wx * ry - b.wy * rx);
  const un = ux * nx + uy * ny + uz * nz;
  let tx = ux - un * nx;
  let ty = uy - un * ny;
  let tz = uz - un * nz;
  const tl = Math.sqrt(tx * tx + ty * ty + tz * tz);
  const jn = -(1 + e) * vn;
  b.vx += jn * nx;
  b.vy += jn * ny;
  b.vz += jn * nz;
  if (tl > 1e-6) {
    tx /= tl;
    ty /= tl;
    tz /= tl;
    const jt = Math.min(mu * jn, tl / 2.5);
    const fx = -tx * jt;
    const fy = -ty * jt;
    const fz = -tz * jt;
    b.vx += fx;
    b.vy += fy;
    b.vz += fz;
    // dw = (r x J) / (I/m)
    const k = spinGain / MASS_INERTIA;
    b.wx += (ry * fz - rz * fy) * k;
    b.wy += (rz * fx - rx * fz) * k;
    b.wz += (rx * fy - ry * fx) * k;
  }
  return -vn;
}

export interface StepResult {
  events: PhysEvent[];
}

/** Advance one physics step of H seconds. Pushes events (bounces, net, paddle hits) into `out`. */
export function step(b: Ball, paddles: Paddle[], out: PhysEvent[]): void {
  const px = b.x;
  const py = b.y;
  const pz = b.z;

  // forces
  const sp = Math.sqrt(b.vx * b.vx + b.vy * b.vy + b.vz * b.vz);
  let ax = -DRAG * sp * b.vx;
  let ay = -DRAG * sp * b.vy - G;
  let az = -DRAG * sp * b.vz;
  // Magnus: w x v
  ax += MAGNUS * (b.wy * b.vz - b.wz * b.vy);
  ay += MAGNUS * (b.wz * b.vx - b.wx * b.vz);
  az += MAGNUS * (b.wx * b.vy - b.wy * b.vx);
  b.vx += ax * H;
  b.vy += ay * H;
  b.vz += az * H;
  // slow spin decay from air
  const sd = 1 - 0.25 * H;
  b.wx *= sd;
  b.wy *= sd;
  b.wz *= sd;
  b.x += b.vx * H;
  b.y += b.vy * H;
  b.z += b.vz * H;

  // table
  const surface = TABLE.y + BALL_R;
  if (b.vy < 0 && py >= surface && b.y < surface && Math.abs(b.x) <= TABLE.hw + BALL_R * 0.5 && Math.abs(b.z) <= TABLE.hl + BALL_R * 0.5) {
    const t = (py - surface) / (py - b.y || 1);
    b.x = px + (b.x - px) * t;
    b.z = pz + (b.z - pz) * t;
    b.y = surface;
    const s = impact(b, 0, 1, 0, 0, 0, 0, 0.91, 0.26);
    out.push({ t: 'table', side: b.z > 0 ? 0 : 1, x: b.x, z: b.z, speed: s });
  }

  // net
  if ((pz > 0) !== (b.z > 0) && Math.abs(b.x) < TABLE.netHw && b.y - BALL_R < TABLE.netTop && b.y > TABLE.y - 0.02) {
    const s = Math.sqrt(b.vx * b.vx + b.vz * b.vz);
    b.z = pz > 0 ? BALL_R * 0.6 : -BALL_R * 0.6;
    b.vz = -b.vz * 0.18;
    b.vx *= 0.4;
    b.vy *= 0.5;
    b.wx *= 0.4;
    b.wy *= 0.4;
    b.wz *= 0.4;
    out.push({ t: 'net', speed: s });
  }

  // floor
  if (b.y < BALL_R && b.vy < 0) {
    b.y = BALL_R;
    b.vy = -b.vy * 0.55;
    b.vx *= 0.85;
    b.vz *= 0.85;
    out.push({ t: 'floor', x: b.x, z: b.z });
  }

  // paddles
  for (const p of paddles) {
    if (!p.active) continue;
    const dx = b.x - p.x;
    const dy = b.y - p.y;
    const dz = b.z - p.z;
    const d = dx * p.nx + dy * p.ny + dz * p.nz;
    if (d > BALL_R + 0.012 || d < -0.14) continue;
    const rx = dx - d * p.nx;
    const ry = dy - d * p.ny;
    const rz = dz - d * p.nz;
    if (rx * rx + ry * ry + rz * rz > (p.radius + BALL_R * 0.6) ** 2) continue;
    const rel = (b.vx - p.vx) * p.nx + (b.vy - p.vy) * p.ny + (b.vz - p.vz) * p.nz;
    if (rel >= 0) continue;
    const s = impact(b, p.nx, p.ny, p.nz, p.vx, p.vy, p.vz, 0.82, 1.1, 1.25);
    // push the ball clear of the face so it can't re-trigger
    const push = BALL_R + 0.014 - d;
    if (push > 0) {
      b.x += p.nx * push;
      b.y += p.ny * push;
      b.z += p.nz * push;
    }
    out.push({ t: 'paddle', side: p.side, speed: speedOf(b), spin: spinOf(b), x: b.x, y: b.y, z: b.z });
    void s;
  }
}

/** Simulate until the first table bounce / net / floor. Used by AI and aim-assist. */
export interface Landing {
  kind: 'table' | 'net' | 'floor' | 'timeout';
  x: number;
  z: number;
  side: 0 | 1;
  netClear: number; // height above the net top when crossing (negative = hit)
  time: number;
}

export function predict(start: Ball, maxTime = 2.5): Landing {
  const b = copyBall(start);
  const ev: PhysEvent[] = [];
  let netClear = 9;
  let t = 0;
  while (t < maxTime) {
    const pz = b.z;
    step(b, [], ev);
    t += H;
    if ((pz > 0) !== (b.z > 0) && Math.abs(b.x) < TABLE.netHw) netClear = Math.min(netClear, b.y - BALL_R - TABLE.netTop);
    if (ev.length) {
      const e = ev[0]!;
      if (e.t === 'table') return { kind: 'table', x: e.x, z: e.z, side: e.side, netClear, time: t };
      if (e.t === 'net') return { kind: 'net', x: b.x, z: b.z, side: b.z > 0 ? 0 : 1, netClear, time: t };
      if (e.t === 'floor') return { kind: 'floor', x: e.x, z: e.z, side: e.z > 0 ? 0 : 1, netClear, time: t };
    }
  }
  return { kind: 'timeout', x: b.x, z: b.z, side: b.z > 0 ? 0 : 1, netClear, time: t };
}
