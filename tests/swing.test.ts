import { describe, expect, it } from 'vitest';
import { H, newPaddle, step, predict, speedOf, type Ball, type PhysEvent, TABLE } from '../src/sim/physics';
import { solveShot } from '../src/sim/shot';
import { applySwing, assistReturn } from '../src/sim/swing';

/** Ball served by the opponent toward the player landing at (tx, tz) on the player's half, then bounce, until z≈1.7 */
function incoming(tx: number, tz: number, speed: number, spin: [number, number, number]): Ball | null {
  const b = solveShot({ from: { x: 0.1, y: TABLE.y + 0.22, z: -1.7 }, spin: { wx: spin[0], wy: spin[1], wz: spin[2] }, speed, target: { x: tx, z: tz }, targetSide: 0 });
  return b;
}

function playerReturn(b0: Ball, vx: number, vy: number) {
  const b = { ...b0 };
  const ev: PhysEvent[] = [];
  const p = newPaddle(0);
  // advance until the ball bounced and reaches z = 1.75 plane
  let bounced = false;
  for (let i = 0; i < 4000; i++) {
    step(b, [], ev);
    if (ev.some((e) => e.t === 'table' && e.side === 0)) bounced = true;
    ev.length = 0;
    if (bounced && b.z > 1.75) break;
  }
  if (!bounced) return { kind: 'nobounce' as const, speed: 0 };
  p.active = true;
  p.x = b.x; p.y = b.y; p.z = b.z + 0.02;
  applySwing(p, vx, vy);
  for (let i = 0; i < 400; i++) {
    step(b, [p], ev);
    if (ev.some((e) => e.t === 'paddle')) break;
    p.z = b.z + 0.04; // auto depth keeps the paddle in front of the ball
  }
  if (!ev.some((e) => e.t === 'paddle')) return { kind: 'nohit' as const, speed: 0 };
  p.active = false;
  assistReturn(b, ASSIST);
  const l = predict(b, 2);
  return { kind: l.kind, side: l.side, z: l.z, x: l.x, speed: speedOf(b), clear: l.netClear };
}

let ASSIST = 0;
describe('swing model', () => {
  it('prints a table of outcomes for various swings', () => {
    for (const a of [0, 0.6, 1]) {
    ASSIST = a;
    const swings: [string, number, number][] = [
      ['block', 0, 0], ['push', 0.5, -0.5], ['drive', 3, 1.5], ['loop', 3.5, 4], ['smash', 6, -1], ['flick', 5, 3], ['lob up', 0, 5],
    ];
    const shots: [number, number, number, [number, number, number]][] = [
      [0, 0.8, 7, [0, 0, 0]], [0.4, 0.9, 8, [150, 0, 0]], [-0.3, 1.0, 6, [-120, 0, 0]], [0, 0.6, 7, [250, 100, 0]],
    ];
    const lines: string[] = [];
    let ok = 0, total = 0;
    for (const [name, vx, vy] of swings) {
      const res: string[] = [];
      for (const [tx, tz, sp, spin] of shots) {
        const inc = incoming(tx, tz, sp, spin);
        if (!inc) { res.push('  n/a'); continue; }
        const r = playerReturn(inc, vx, vy);
        total++;
        const good = r.kind === 'table' && r.side === 1;
        if (good) ok++;
        res.push(good ? `OK@${(r.z as number).toFixed(2)}/${r.speed.toFixed(0)}` : `${r.kind}@${((r as {z?: number}).z ?? 0).toFixed(1)}/${r.speed.toFixed(0)}`);
      }
      lines.push(`${name.padEnd(8)} ${res.join(' | ')}`);
    }
    process.stderr.write(`\nassist ${a}\n` + lines.join('\n') + `\n${ok}/${total}\n`);
    }
    expect(true).toBe(true);
  });
});
