import { ARENA } from './constants';
import type { InputFrame, Sim } from './sim';

/** Deterministic auto-pilot. Used for the menu attract-mode and for balance tests. */
export function botInput(sim: Sim): InputFrame {
  const p = sim.player;
  let ax = 0;
  let ay = 0;
  let nearest = 1e9;
  for (const e of sim.enemies) {
    if (e.dead || e.spawn > 0) continue;
    const dx = p.x - e.x;
    const dy = p.y - e.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < nearest) nearest = d2;
    const range = 230 + e.r;
    if (d2 < range * range) {
      const d = Math.sqrt(d2) || 1;
      const w = (range - d) / range;
      ax += (dx / d) * w * w * 3;
      ay += (dy / d) * w * w * 3;
    }
    if (e.kind === 2 && e.state === 2) {
      // dasher charging: strafe perpendicular to its heading
      ax += -e.fy * 1.2;
      ay += e.fx * 1.2;
    }
  }
  for (const b of sim.ebullets) {
    const dx = p.x - b.x;
    const dy = p.y - b.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < 170 * 170) {
      const d = Math.sqrt(d2) || 1;
      const w = (170 - d) / 170;
      // dodge sideways relative to the bullet's motion
      const sx = -b.vy;
      const sy = b.vx;
      const side = sx * dx + sy * dy >= 0 ? 1 : -1;
      const l = Math.sqrt(sx * sx + sy * sy) || 1;
      ax += (sx / l) * side * w * 3 + (dx / d) * w;
      ay += (sy / l) * side * w * 3 + (dy / d) * w;
    }
  }
  // walls
  const wm = 160;
  if (p.x < wm) ax += (wm - p.x) / wm;
  if (p.x > ARENA - wm) ax -= (p.x - (ARENA - wm)) / wm;
  if (p.y < wm) ay += (wm - p.y) / wm;
  if (p.y > ARENA - wm) ay -= (p.y - (ARENA - wm)) / wm;
  // gems
  let gd = 340 * 340;
  let gx = 0;
  let gy = 0;
  for (const g of sim.gems) {
    const dx = g.x - p.x;
    const dy = g.y - p.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < gd) {
      gd = d2;
      gx = dx;
      gy = dy;
    }
  }
  const threat = Math.sqrt(ax * ax + ay * ay);
  if (gd < 340 * 340 && threat < 1.2) {
    const d = Math.sqrt(gd) || 1;
    ax += (gx / d) * 0.8;
    ay += (gy / d) * 0.8;
  }
  // drift toward centre when idle so we don't get cornered
  if (threat < 0.2) {
    ax += (ARENA / 2 - p.x) / ARENA;
    ay += (ARENA / 2 - p.y) / ARENA;
  }
  const l = Math.sqrt(ax * ax + ay * ay);
  let mx = 0;
  let my = 0;
  if (l > 0.02) {
    mx = Math.round((ax / (l > 1 ? l : 1)) * 127);
    my = Math.round((ay / (l > 1 ? l : 1)) * 127);
  }
  const dash = (nearest < 40 * 40 && p.dashCd === 0 && p.iframes === 0 ? 1 : 0) | 0;
  return { mx: mx | 0, my: my | 0, flags: dash };
}

export function botChoose(sim: Sim): number {
  // simple priority: damage/fire/multishot first, then survivability
  const prio = ['twin', 'rapid', 'heavy', 'orbit', 'nova', 'arc', 'pierce', 'shield', 'swift', 'dash', 'magnet', 'vamp', 'bounce', 'glass'];
  let best = 0;
  let bestScore = 1e9;
  sim.offers.forEach((o, i) => {
    const id = o;
    const name = id < 0 ? 'x' : sim_up_id(id);
    const s = prio.indexOf(name);
    const sc = s < 0 ? 99 : s;
    if (sc < bestScore) {
      bestScore = sc;
      best = i;
    }
  });
  return best;
}

import { UPGRADES } from './upgrades';
function sim_up_id(i: number): string {
  return UPGRADES[i]!.id;
}
