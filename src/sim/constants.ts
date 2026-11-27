/**
 * SIMULATION RULES (determinism): this folder may only use + - * / and Math.sqrt/abs/min/max/floor/ceil/round.
 * No Math.sin/cos/atan2/pow/hypot/random, no Date, no floating iteration over unordered collections.
 */
export const SIM_VERSION = 1;
export const TPS = 60;
export const ARENA = 1400;
export const MAX_ENEMIES = 240;
export const MAX_GEMS = 140;
export const MAX_TICKS = TPS * 60 * 20;

export const PLAYER = { r: 14, speed: 6.8, hp: 3, iframes: 90, dashTicks: 11, dashSpeed: 27, dashCd: 130, gemR: 8 };

export const Kind = { Drifter: 0, Swarmer: 1, Dasher: 2, Tank: 3, Shooter: 4, Boss: 5 } as const;

export interface EnemyDef {
  hp: number;
  speed: number;
  r: number;
  xp: number;
  score: number;
  cost: number;
}

export const ENEMIES: EnemyDef[] = [
  { hp: 18, speed: 1.9, r: 16, xp: 1, score: 10, cost: 1 },
  { hp: 9, speed: 3.6, r: 10, xp: 0.5, score: 5, cost: 0.5 },
  { hp: 40, speed: 2.2, r: 17, xp: 2, score: 30, cost: 3 },
  { hp: 190, speed: 1.15, r: 34, xp: 6, score: 80, cost: 8 },
  { hp: 34, speed: 1.6, r: 15, xp: 3, score: 45, cost: 3 },
  { hp: 2400, speed: 0.55, r: 62, xp: 40, score: 3000, cost: 0 },
];

export const BOSS_EVERY = TPS * 120;

export const Ev = {
  Shoot: 0,
  Hit: 1,
  Kill: 2,
  Hurt: 3,
  Gem: 4,
  LevelUp: 5,
  Dash: 6,
  Nova: 7,
  Arc: 8,
  BossWarn: 9,
  BossSpawn: 10,
  BossDead: 11,
  Death: 12,
  Heal: 13,
  EnemyShoot: 14,
  Spawn: 15,
  Minute: 16,
  Blade: 17,
  Choose: 18,
  Heart: 19,
} as const;

// Precomputed rotation constants (cos, sin) – literals so every engine agrees to the last bit.
export const SPREAD: [number, number][] = [
  [1.0, 0.0],
  [0.996917333733128, 0.07845909572784494],
  [0.9876883405951378, 0.15643446504023087],
  [0.9723699203976766, 0.2334453638559054],
  [0.9510565162951535, 0.3090169943749474],
];
export const ORBIT_STEP: [number, number] = [0.9975640502598242, 0.0697564737441253];
export const BLADE_SPACING: Record<number, [number, number]> = {
  2: [-1.0, 0.0],
  3: [-0.5, 0.8660254037844387],
  4: [0.0, 1.0],
  5: [0.30901699437494745, 0.9510565162951535],
};
export const RING_STEP: [number, number] = [0.9238795325112867, 0.3826834323650898];
export const BOSS_TURN: [number, number] = [0.992546151641322, 0.12186934340514748];
