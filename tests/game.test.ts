import { describe, expect, it } from 'vitest';
import { predictY } from '../src/game/ai';
import { BALL, H, STEP, W } from '../src/game/constants';
import { computeScore } from '../src/core/leaderboard';
import { Game } from '../src/game/game';

describe('predictY', () => {
  it('travels straight when no wall is hit', () => {
    expect(predictY({ x: 0, y: 400, vx: 1000, vy: 100 }, 1000)).toBeCloseTo(500, 5);
  });
  it('reflects off the walls and stays inside the field', () => {
    for (let i = 0; i < 200; i++) {
      const y = predictY({ x: 100, y: Math.random() * H, vx: 800, vy: (Math.random() - 0.5) * 3000 }, W - 80);
      expect(y).toBeGreaterThanOrEqual(BALL.r - 1e-6);
      expect(y).toBeLessThanOrEqual(H - BALL.r + 1e-6);
    }
  });
  it('mirrors a single bounce correctly', () => {
    // starts at y=100 heading up at 1000px/s, reaches target after 1s => bounces at r then ends at (1000-(100-r)) + r
    const y = predictY({ x: 0, y: 100, vx: 1000, vy: -500 }, 1000);
    expect(y).toBeCloseTo(BALL.r + (500 - (100 - BALL.r)), 5);
  });
});

describe('scoring', () => {
  const base = { mode: 'bot' as const, pointsToWin: 7, seconds: 90, maxRally: 10 };
  it('rewards wins and higher difficulty', () => {
    const win = computeScore({ ...base, difficulty: 'normal', scores: [7, 3], winner: 0 }).total;
    const loss = computeScore({ ...base, difficulty: 'normal', scores: [3, 7], winner: 1 }).total;
    const hardWin = computeScore({ ...base, difficulty: 'insane', scores: [7, 3], winner: 0 }).total;
    expect(win).toBeGreaterThan(loss);
    expect(hardWin).toBeGreaterThan(win);
  });
  it('never returns negative', () => {
    const s = computeScore({ ...base, difficulty: 'easy', scores: [0, 7], winner: 1, maxRally: 0 }).total;
    expect(s).toBeGreaterThanOrEqual(0);
  });
});

describe('game simulation', () => {
  it('bot eventually wins against an idle player and the match ends', () => {
    const g = new Game({ mode: 'bot', difficulty: 'insane', pointsToWin: 7 }, () => ({ axis: 0, target: null }));
    let over = false;
    g.events.over = () => (over = true);
    for (let i = 0; i < 120 * 600 && !over; i++) g.update(STEP);
    expect(over).toBe(true);
    expect(g.scores[1]).toBe(7);
  });
  it('keeps the ball inside vertical bounds', () => {
    const g = new Game({ mode: 'demo', difficulty: 'normal', pointsToWin: 7 }, () => ({ axis: 0, target: null }));
    for (let i = 0; i < 120 * 60; i++) {
      g.update(STEP);
      expect(g.ball.y).toBeGreaterThanOrEqual(0);
      expect(g.ball.y).toBeLessThanOrEqual(H);
    }
  });
  it('a perfectly tracking player can return the ball', () => {
    const g = new Game({ mode: 'bot', difficulty: 'easy', pointsToWin: 7 }, () => ({ axis: 0, target: g.ball.y }));
    for (let i = 0; i < 120 * 20; i++) g.update(STEP);
    expect(g.maxRally).toBeGreaterThan(2);
  });
});
