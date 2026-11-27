import { TABLE, type Paddle } from './physics';

export const PLAYER_PLANE = {
  minX: -1.25, maxX: 1.25,
  minY: TABLE.y - 0.32, maxY: TABLE.y + 0.8,
  idleZ: 1.95, minZ: 1.0, maxZ: 2.4,
};

export const SWING = {
  baseFwd: 0.7,
  fwdGain: 0.5,
  maxFwd: 5.5,
  loft: 0.16, // radians: open face
  pitchGain: 0.07,
  yawGain: 0.075,
  maxTilt: 0.5,
};

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** Turns the paddle's lateral/vertical velocity into a forward stroke velocity and a tilted face normal. */
export function applySwing(p: Paddle, vx: number, vy: number, forward: 1 | -1 = -1): void {
  const speed = Math.sqrt(vx * vx + vy * vy);
  const fwd = Math.min(SWING.maxFwd, SWING.baseFwd + SWING.fwdGain * speed);
  p.vx = vx;
  p.vy = vy;
  p.vz = fwd * forward;
  const yaw = clamp(vx * SWING.yawGain, -SWING.maxTilt, SWING.maxTilt);
  const pitch = clamp(SWING.loft - vy * SWING.pitchGain, -0.6, 0.9);
  const cp = Math.cos(pitch);
  p.nx = Math.sin(yaw) * cp;
  p.ny = Math.sin(pitch);
  p.nz = Math.cos(yaw) * cp * forward;
}

import { TABLE as T, copyBall, predict, type Ball } from './physics';

/**
 * Gentle aim assist after a paddle hit: keeps the player's direction/speed/spin but nudges the launch angle so the
 * ball tends to clear the net and land on the opponent's half. `strength` 0 = pure physics, 1 = full assist.
 * Only used for the human player's returns.
 */
export function assistReturn(b: Ball, strength: number): void {
  if (strength <= 0) return;
  const dirZ = b.vz < 0 ? -1 : 1;
  const speed0 = Math.sqrt(b.vx * b.vx + b.vy * b.vy + b.vz * b.vz);
  if (speed0 < 0.5) return;
  const horiz = Math.sqrt(b.vx * b.vx + b.vz * b.vz) || 1e-6;
  let az = Math.atan2(b.vx, Math.abs(b.vz));
  const el0 = Math.atan2(b.vy, horiz);
  const cap = 13 + (1 - strength) * 8;
  const makeAt = (azv: number, el: number, speed: number): Ball => {
    const c = copyBall(b);
    const ch = Math.cos(el);
    c.vx = Math.sin(azv) * ch * speed;
    c.vz = Math.cos(azv) * ch * speed * dirZ;
    c.vy = Math.sin(el) * speed;
    return c;
  };
  const ok = (l: ReturnType<typeof predict>) => l.kind === 'table' && (dirZ < 0 ? l.side === 1 : l.side === 0) && l.netClear > 0.02;

  const l0 = predict(b, 2);
  if (l0.kind === 'table' || l0.kind === 'floor') {
    const lim = T.hw - 0.06;
    const ex = Math.abs(l0.x) - lim;
    if (ex > 0) az -= Math.sign(l0.x) * Math.min(0.4, ex / Math.max(0.8, Math.abs(l0.z - b.z))) * strength;
  }

  const mults = [1, 0.85, 1.2, 0.7, 1.5, 0.55, 1.9, 2.4];
  for (const m of mults) {
    const speed = Math.min(speed0 * m, cap);
    const wantDepth = Math.max(0.45, Math.min(1.2, 0.35 + 0.06 * speed));
    const zTarget = dirZ < 0 ? -wantDepth : wantDepth;
    let bestEl = NaN;
    let bestErr = Infinity;
    for (let el = -0.3; el <= 0.8; el += 0.07) {
      const l = predict(makeAt(az, el, speed), 2);
      if (!ok(l)) continue;
      const err = Math.abs(l.z - zTarget);
      if (err < bestErr) {
        bestErr = err;
        bestEl = el;
      }
    }
    if (Number.isNaN(bestEl)) continue;
    let lo = bestEl - 0.07;
    let hi = bestEl + 0.07;
    for (let k = 0; k < 5; k++) {
      const mid = (lo + hi) / 2;
      const l = predict(makeAt(az, mid, speed), 2);
      if (!ok(l)) {
        hi = mid;
        continue;
      }
      const tooShort = dirZ < 0 ? zTarget < l.z : l.z < zTarget;
      if (tooShort) lo = mid;
      else hi = mid;
      if (Math.abs(l.z - zTarget) < bestErr) {
        bestErr = Math.abs(l.z - zTarget);
        bestEl = mid;
      }
    }
    const el = el0 + (bestEl - el0) * strength;
    const sp = speed0 + (speed - speed0) * strength;
    const out = makeAt(az, el, sp);
    b.vx = out.vx;
    b.vy = out.vy;
    b.vz = out.vz;
    return;
  }
}
