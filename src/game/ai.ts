import { BALL, DIFFICULTIES, H, PADDLE, type Difficulty } from './constants';

export interface BallLike {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/** Analytically predict the y position where a ball reaches `targetX`, including wall bounces. */
export function predictY(ball: BallLike, targetX: number): number {
  if (ball.vx === 0) return ball.y;
  const t = (targetX - ball.x) / ball.vx;
  if (t < 0) return ball.y;
  const min = BALL.r;
  const span = H - BALL.r * 2;
  const period = span * 2;
  let y = (ball.y + ball.vy * t - min) % period;
  if (y < 0) y += period;
  if (y > span) y = period - y;
  return y + min;
}

export class Bot {
  private target = H / 2;
  private timer = 0;
  private readonly cfg;

  constructor(
    difficulty: Difficulty,
    private readonly side: 0 | 1,
    private readonly paddleX: number,
    private readonly rng: () => number = Math.random,
  ) {
    this.cfg = DIFFICULTIES[difficulty];
  }

  reset(): void {
    this.timer = 0;
  }

  /** Returns desired velocity for the paddle (px/s). */
  update(dt: number, ball: BallLike, paddleY: number): number {
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = this.cfg.reaction;
      const incoming = this.side === 1 ? ball.vx > 0 : ball.vx < 0;
      if (incoming) {
        const eta = Math.abs((this.paddleX - ball.x) / (ball.vx || 1));
        const noise = (this.rng() * 2 - 1) * this.cfg.error * Math.min(1, eta * 1.6 + 0.25);
        this.target = predictY(ball, this.paddleX) + noise;
      } else {
        this.target = H / 2 + (this.target - H / 2) * 0.3;
      }
    }
    const diff = this.target - paddleY;
    const dead = 8;
    if (Math.abs(diff) < dead) return 0;
    const desired = diff * 14;
    const max = Math.min(this.cfg.maxSpeed, PADDLE.maxSpeed);
    return Math.max(-max, Math.min(max, desired));
  }
}
