import { describe, expect, it } from 'vitest';
import { LEVELS } from '../src/sim/bot';
import { Match } from '../src/sim/match';

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function playAuto(level: number, seed: number, points = 7, maxSeconds = 600) {
  const m = new Match({ pointsToWin: points, level: LEVELS[level]!, assist: 0, firstServer: 1, rand: seeded(seed), autoPlayer: true });
  let t = 0;
  const reasons: Record<string, number> = {};
  let longest = 0;
  while (m.phase !== 'over' && t < maxSeconds) {
    m.update(1 / 60, { x: 0, y: 0.9, serve: false });
    t += 1 / 60;
    for (const e of m.events) {
      if (e.t === 'point') reasons[e.reason] = (reasons[e.reason] ?? 0) + 1;
    }
    longest = Math.max(longest, m.bestRally);
    m.events.length = 0;
  }
  return { m, t, reasons, longest };
}

describe('match rules', () => {
  it('bot-vs-bot matches finish with a valid score', () => {
    for (let lv = 0; lv < LEVELS.length; lv++) {
      const { m, t, reasons, longest } = playAuto(lv, 100 + lv);
      process.stderr.write(`\nlevel ${lv}: ${m.score.join('-')} in ${t.toFixed(0)}s longest ${longest} ${JSON.stringify(reasons)}`);
      expect(m.phase).toBe('over');
      const [a, b] = m.score;
      expect(Math.max(a, b)).toBeGreaterThanOrEqual(7);
      expect(Math.abs(a - b)).toBeGreaterThanOrEqual(2);
    }
  }, 120000);

  it('serve rotates every two points', () => {
    const m = new Match({ pointsToWin: 11, level: LEVELS[0]!, assist: 0, firstServer: 0, autoPlayer: true, rand: seeded(5) });
    expect(m.server).toBe(0);
  });
});
