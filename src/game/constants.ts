export const W = 1600;
export const H = 900;
export const STEP = 1 / 120;

export const PADDLE = { w: 22, h: 150, margin: 56, maxSpeed: 1500, accel: 18000, followGain: 28, followMax: 2600 };
export const BALL = { r: 14, speed0: 780, speedMax: 2000, speedPerHit: 42, maxAngle: (56 * Math.PI) / 180 };

export const RANKED_POINTS = 7;

export type Difficulty = 'easy' | 'normal' | 'hard' | 'insane';
export type Mode = 'bot' | 'local' | 'demo';
export type Side = 0 | 1;

export interface DifficultyConfig {
  label: string;
  blurb: string;
  multiplier: number;
  maxSpeed: number;
  reaction: number;
  error: number;
  lookahead: number;
}

export const DIFFICULTIES: Record<Difficulty, DifficultyConfig> = {
  easy: { label: 'Rookie', blurb: 'Slow reflexes. Perfect for warming up.', multiplier: 1, maxSpeed: 620, reaction: 0.26, error: 120, lookahead: 0.6 },
  normal: { label: 'Pro', blurb: 'Solid reads and clean returns.', multiplier: 1.5, maxSpeed: 920, reaction: 0.16, error: 70, lookahead: 0.8 },
  hard: { label: 'Elite', blurb: 'Fast, precise and rarely misses.', multiplier: 2.2, maxSpeed: 1250, reaction: 0.09, error: 34, lookahead: 1 },
  insane: { label: 'Volt', blurb: 'Near-perfect. Good luck.', multiplier: 3.5, maxSpeed: 1480, reaction: 0.04, error: 12, lookahead: 1 },
};

export const DIFFICULTY_ORDER: Difficulty[] = ['easy', 'normal', 'hard', 'insane'];
