import { BALL_R, TABLE, copyBall, newBall, predict, type Ball } from './physics';

export interface ShotSpec {
  from: { x: number; y: number; z: number };
  spin: { wx: number; wy: number; wz: number };
  speed: number;
  target: { x: number; z: number };
  /** which half the ball must land on: 0 = player (+z), 1 = opponent (-z) */
  targetSide: 0 | 1;
  minClear?: number;
}

/** Finds a launch velocity so the ball clears the net and first bounces at the target. Returns null when impossible. */
export function solveShot(s: ShotSpec): Ball | null {
  const dirZ = s.targetSide === 0 ? 1 : -1;
  const dx = s.target.x - s.from.x;
  const dz = (s.target.z - s.from.z) * dirZ;
  let az = Math.atan2(dx, dz);
  const minClear = s.minClear ?? 0.025;
  let best: { ball: Ball; err: number } | null = null;

  const make = (az: number, el: number): Ball => {
    const b = newBall();
    b.x = s.from.x;
    b.y = s.from.y;
    b.z = s.from.z;
    const ch = Math.cos(el);
    b.vx = Math.sin(az) * ch * s.speed;
    b.vz = Math.cos(az) * ch * s.speed * dirZ;
    b.vy = Math.sin(el) * s.speed;
    b.wx = s.spin.wx;
    b.wy = s.spin.wy;
    b.wz = s.spin.wz;
    return b;
  };

  for (let iter = 0; iter < 3; iter++) {
    // scan elevation for the one that lands closest to the target depth
    let scanBest: { el: number; err: number; x: number } | null = null;
    for (let el = -0.35; el <= 0.75; el += 0.035) {
      const l = predict(make(az, el), 2);
      if (l.kind !== 'table' || l.side !== s.targetSide || l.netClear < minClear) continue;
      const err = Math.abs((l.z - s.target.z) * dirZ);
      if (!scanBest || err < scanBest.err) scanBest = { el, err, x: l.x };
    }
    if (!scanBest) return null;
    // refine elevation locally
    let lo = scanBest.el - 0.035;
    let hi = scanBest.el + 0.035;
    let bestEl = scanBest.el;
    let bestErr = scanBest.err;
    let lx = scanBest.x;
    for (let k = 0; k < 7; k++) {
      const mid = (lo + hi) / 2;
      const l = predict(make(az, mid), 2);
      if (l.kind === 'table' && l.side === s.targetSide && l.netClear >= minClear) {
        const signed = (l.z - s.target.z) * dirZ; // >0 = too far
        const err = Math.abs(signed);
        if (err < bestErr) {
          bestErr = err;
          bestEl = mid;
          lx = l.x;
        }
        if (signed > 0) hi = mid;
        else lo = mid;
      } else hi = mid;
    }
    // correct azimuth for lateral error (spin curvature)
    const lateral = s.target.x - lx;
    const dist = Math.max(0.5, dz);
    az += lateral / dist;
    if (!best || bestErr < best.err) best = { ball: make(az, bestEl), err: bestErr };
    if (Math.abs(lateral) < 0.02 && bestErr < 0.04) break;
  }
  return best ? best.ball : null;
}

export const HALF_TARGET = (side: 0 | 1, depth: number, x: number) => ({ x, z: (side === 0 ? 1 : -1) * depth });

export function clampTarget(x: number, z: number, side: 0 | 1): { x: number; z: number } {
  const m = 0.08;
  const cx = Math.max(-TABLE.hw + m, Math.min(TABLE.hw - m, x));
  const cz = side === 0 ? Math.max(0.15, Math.min(TABLE.hl - m, z)) : Math.min(-0.15, Math.max(-TABLE.hl + m, z));
  return { x: cx, z: cz };
}

export { copyBall, BALL_R };
