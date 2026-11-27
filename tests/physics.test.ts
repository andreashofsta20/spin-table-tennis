import { describe, expect, it } from 'vitest';
import { BALL_R, H, TABLE, newBall, predict, step, type Ball, type PhysEvent, newPaddle } from '../src/sim/physics';

function fly(b: Ball, seconds: number, ev: PhysEvent[] = []) {
  for (let t = 0; t < seconds; t += H) step(b, [], ev);
}

describe('ball physics', () => {
  it('falls under gravity and bounces on the table with restitution < 1', () => {
    const b = newBall();
    b.x = 0; b.z = 0.5; b.y = TABLE.y + 0.4;
    const ev: PhysEvent[] = [];
    fly(b, 0.4, ev);
    const bounce = ev.find((e) => e.t === 'table');
    expect(bounce).toBeTruthy();
    expect(b.vy).toBeGreaterThan(0);
    expect(b.y).toBeLessThan(TABLE.y + 0.4);
  });

  it('topspin makes the ball dip, backspin makes it float', () => {
    const run = (wx: number) => {
      const b = newBall();
      b.x = 0; b.y = TABLE.y + 0.3; b.z = 1.2;
      b.vz = -8; b.vy = 1;
      b.wx = wx; // negative wx = topspin for a ball travelling toward -z (top surface moves forward)
      return predict(b);
    };
    const flat = run(0);
    const top = run(-250);
    const back = run(250);
    expect(top.z).toBeGreaterThan(flat.z); // lands shorter (further from -z end)
    expect(back.z).toBeLessThan(flat.z); // floats long
  });

  it('sidespin curves the ball sideways', () => {
    const b = newBall();
    b.x = 0; b.y = TABLE.y + 0.3; b.z = 1.2; b.vz = -7; b.vy = 1; b.wy = 250;
    const l = predict(b);
    expect(Math.abs(l.x)).toBeGreaterThan(0.03);
  });

  it('is stopped or deflected by the net', () => {
    const b = newBall();
    b.x = 0; b.y = TABLE.y + 0.08; b.z = 0.2; b.vz = -6; b.vy = 0;
    expect(predict(b).kind).toBe('net');
  });

  it('a stationary paddle returns the ball', () => {
    const b = newBall();
    b.x = 0; b.y = TABLE.y + 0.25; b.z = 1.5; b.vz = 5; b.vy = 0;
    const p = newPaddle(0);
    p.active = true; p.x = 0; p.y = TABLE.y + 0.25; p.z = 1.7; p.nz = -0.9889; p.ny = 0.1483;
    const ev: PhysEvent[] = [];
    for (let t = 0; t < 0.5; t += H) step(b, [p], ev);
    expect(ev.some((e) => e.t === 'paddle')).toBe(true);
    expect(b.vz).toBeLessThan(0);
  });

  it('ball radius sanity', () => {
    expect(BALL_R).toBeGreaterThan(0.015);
  });
});
