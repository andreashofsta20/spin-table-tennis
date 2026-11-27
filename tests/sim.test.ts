import { describe, expect, it } from 'vitest';
import { botChoose, botInput } from '../src/sim/bot';
import { ARENA, TPS } from '../src/sim/constants';
import { Recorder, decodeReplay, encodeReplay, verifyReplay } from '../src/sim/replay';
import { dailySeed } from '../src/sim/rng';
import { Sim } from '../src/sim/sim';

function playBot(seed: number, maxSeconds = 1200) {
  const sim = new Sim(seed, { emit: false });
  const rec = new Recorder();
  while (sim.state !== 'dead' && sim.tick < maxSeconds * TPS) {
    if (sim.state === 'choose') {
      const c = botChoose(sim);
      rec.choose(sim.tick, c);
      sim.choose(c);
      continue;
    }
    const f = botInput(sim);
    rec.input(sim.tick, f);
    sim.step(f);
  }
  return { sim, rec };
}

describe('simulation', () => {
  it('is deterministic for a given seed', () => {
    const a = playBot(12345, 120).sim.summary();
    const b = playBot(12345, 120).sim.summary();
    expect(a).toEqual(b);
  });

  it('different seeds differ', () => {
    expect(playBot(1, 90).sim.score).not.toBe(playBot(2, 90).sim.score);
  });

  it('keeps all entities inside the arena', () => {
    const sim = new Sim(77, { emit: false });
    for (let i = 0; i < TPS * 60 && sim.state !== 'dead'; i++) {
      if (sim.state === 'choose') sim.choose(0);
      sim.step(botInput(sim));
      for (const e of sim.enemies) {
        expect(e.x).toBeGreaterThanOrEqual(0);
        expect(e.x).toBeLessThanOrEqual(ARENA);
      }
      expect(sim.player.x).toBeGreaterThanOrEqual(0);
      expect(sim.player.y).toBeLessThanOrEqual(ARENA);
    }
  });

  it('an idle player dies quickly', () => {
    const sim = new Sim(5, { emit: false });
    while (sim.state !== 'dead' && sim.tick < TPS * 300) {
      if (sim.state === 'choose') sim.choose(0);
      sim.step({ mx: 0, my: 0, flags: 0 });
    }
    expect(sim.state).toBe('dead');
    expect(sim.time).toBeLessThan(120);
  });
});

describe('replays', () => {
  it('encode/decode round-trips', () => {
    const { sim, rec } = playBot(99, 60);
    const s = sim.summary();
    const enc = encodeReplay({ version: 1, seed: 99, mode: 0, ticks: s.ticks, score: s.score }, rec.events);
    const dec = decodeReplay(enc);
    expect(dec.header.seed).toBe(99);
    expect(dec.events).toEqual(rec.events);
  });

  it('a recorded run verifies, a tampered run does not', () => {
    const { sim, rec } = playBot(2024, 600);
    expect(sim.state).toBe('dead');
    const s = sim.summary();
    const enc = encodeReplay({ version: 1, seed: 2024, mode: 1, ticks: s.ticks, score: s.score }, rec.events);
    expect(verifyReplay(enc).ok).toBe(true);
    const fake = encodeReplay({ version: 1, seed: 2024, mode: 1, ticks: s.ticks, score: s.score + 1000 }, rec.events);
    expect(verifyReplay(fake).ok).toBe(false);
  });

  it('daily seed is stable per date', () => {
    expect(dailySeed('2026-11-27')).toBe(dailySeed('2026-11-27'));
    expect(dailySeed('2026-11-27')).not.toBe(dailySeed('2026-11-28'));
  });
});

describe('balance (bot)', () => {
  it('bot survives a meaningful amount of time, but not forever', () => {
    const times: number[] = [];
    const scores: number[] = [];
    const levels: number[] = [];
    for (let seed = 1; seed <= 12; seed++) {
      const { sim } = playBot(seed * 7919);
      times.push(Math.round(sim.time));
      scores.push(sim.score);
      levels.push(sim.level);
    }
    process.stderr.write(`\ntimes ${times.join(',')}\nscores ${scores.join(',')}\nlevels ${levels.join(',')}\n`);
    const avg = times.reduce((a, b) => a + b, 0) / times.length;
    expect(avg).toBeGreaterThan(40);
    expect(avg).toBeLessThan(900);
  }, 120000);
});
