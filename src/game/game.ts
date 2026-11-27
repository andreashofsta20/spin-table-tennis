import { Bot } from './ai';
import { BALL, H, PADDLE, RANKED_POINTS, W, type Difficulty, type Mode, type Side } from './constants';
import { Effects, Tint } from './effects';

export interface PaddleState {
  x: number;
  y: number;
  prevY: number;
  vy: number;
  flash: number;
}

export interface BallState {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  speed: number;
  tint: Tint;
}

export interface PaddleCommand {
  axis: number;
  target: number | null;
}

export interface MatchResult {
  mode: Mode;
  difficulty: Difficulty;
  pointsToWin: number;
  scores: [number, number];
  winner: Side;
  seconds: number;
  maxRally: number;
}

export interface GameEvents {
  hit(side: Side, speedRatio: number, x: number): void;
  wall(x: number, speedRatio: number): void;
  score(side: Side, scores: [number, number]): void;
  countdown(n: number): void;
  go(): void;
  over(result: MatchResult): void;
  rally(n: number, speedRatio: number): void;
}

export interface GameConfig {
  mode: Mode;
  difficulty: Difficulty;
  pointsToWin: number;
}

export type GameState = 'serving' | 'playing' | 'paused' | 'over';

const TRAIL_LENGTH = 22;

export class Game {
  readonly paddles: [PaddleState, PaddleState];
  readonly ball: BallState;
  readonly effects = new Effects();
  readonly trail = new Float32Array(TRAIL_LENGTH * 2);
  trailCount = 0;
  scores: [number, number] = [0, 0];
  state: GameState = 'serving';
  rally = 0;
  maxRally = 0;
  seconds = 0;

  private serveTimer = 0;
  private lastCount = -1;
  private serveDir: 1 | -1 = 1;
  private trailTick = 0;
  private readonly bots: [Bot | null, Bot | null];
  private prevState: GameState = 'serving';
  private winnerSide: Side = 0;
  readonly events: Partial<GameEvents> = {};

  constructor(
    readonly config: GameConfig,
    private readonly getCommand: (side: Side) => PaddleCommand,
  ) {
    const lx = PADDLE.margin;
    const rx = W - PADDLE.margin - PADDLE.w;
    this.paddles = [
      { x: lx, y: H / 2, prevY: H / 2, vy: 0, flash: 0 },
      { x: rx, y: H / 2, prevY: H / 2, vy: 0, flash: 0 },
    ];
    this.ball = { x: W / 2, y: H / 2, prevX: W / 2, prevY: H / 2, vx: 0, vy: 0, speed: BALL.speed0, tint: Tint.White };
    const demoDiff: Difficulty = 'normal';
    const botDiff = config.mode === 'demo' ? demoDiff : config.difficulty;
    this.bots = [
      config.mode === 'demo' ? new Bot(demoDiff, 0, lx + PADDLE.w) : null,
      config.mode !== 'local' ? new Bot(botDiff, 1, rx) : null,
    ];
    this.serveDir = Math.random() < 0.5 ? 1 : -1;
    this.beginServe(config.mode === 'demo' ? 0.6 : 3);
  }

  get speedRatio(): number {
    return Math.min(1, (this.ball.speed - BALL.speed0) / (BALL.speedMax - BALL.speed0));
  }

  get isRanked(): boolean {
    return this.config.mode === 'bot';
  }

  pause(): void {
    if (this.state === 'serving' || this.state === 'playing') {
      this.prevState = this.state;
      this.state = 'paused';
    }
  }

  resume(): void {
    if (this.state === 'paused') this.state = this.prevState;
  }

  private beginServe(delay: number): void {
    this.state = 'serving';
    this.serveTimer = delay;
    this.lastCount = delay > 1.5 ? Math.ceil(delay) + 1 : -1;
    this.rally = 0;
    this.ball.x = this.ball.prevX = W / 2;
    this.ball.y = this.ball.prevY = H / 2;
    this.ball.vx = this.ball.vy = 0;
    this.ball.speed = BALL.speed0;
    this.ball.tint = Tint.White;
    this.trailCount = 0;
    this.bots.forEach((b) => b?.reset());
  }

  private launch(): void {
    const angle = (Math.random() * 2 - 1) * 0.42;
    this.ball.vx = Math.cos(angle) * BALL.speed0 * this.serveDir;
    this.ball.vy = Math.sin(angle) * BALL.speed0;
    this.state = 'playing';
  }

  update(dt: number): void {
    if (this.state === 'paused') return;
    if (this.state === 'over') {
      this.effects.update(dt);
      return;
    }
    const { ball, paddles } = this;
    ball.prevX = ball.x;
    ball.prevY = ball.y;
    for (const p of paddles) p.prevY = p.y;

    this.movePaddles(dt);
    this.effects.update(dt);
    for (const p of paddles) p.flash = Math.max(0, p.flash - dt * 5);

    if (this.state === 'serving') {
      this.serveTimer -= dt;
      const n = Math.ceil(this.serveTimer);
      if (this.lastCount > 0 && n < this.lastCount && n >= 1) {
        this.lastCount = n;
        this.events.countdown?.(n);
      }
      if (this.serveTimer <= 0) {
        this.launch();
        if (this.lastCount > 0) this.events.go?.();
      }
      return;
    }

    this.seconds += dt;
    this.moveBall(dt);
  }

  private movePaddles(dt: number): void {
    for (const side of [0, 1] as const) {
      const p = this.paddles[side];
      const bot = this.bots[side];
      let nextVy: number;
      if (bot) {
        const desired = bot.update(dt, this.ball, p.y);
        const a = PADDLE.accel * dt;
        nextVy = p.vy + Math.max(-a, Math.min(a, desired - p.vy));
      } else {
        const cmd = this.getCommand(side);
        if (cmd.target !== null) {
          const desired = Math.max(-PADDLE.followMax, Math.min(PADDLE.followMax, (cmd.target - p.y) * PADDLE.followGain));
          nextVy = desired;
        } else {
          const desired = cmd.axis * PADDLE.maxSpeed;
          const a = PADDLE.accel * dt;
          nextVy = p.vy + Math.max(-a, Math.min(a, desired - p.vy));
        }
      }
      p.vy = nextVy;
      p.y += p.vy * dt;
      const half = PADDLE.h / 2;
      if (p.y < half) {
        p.y = half;
        p.vy = Math.max(0, p.vy);
      } else if (p.y > H - half) {
        p.y = H - half;
        p.vy = Math.min(0, p.vy);
      }
    }
  }

  private moveBall(dt: number): void {
    const b = this.ball;
    b.x += b.vx * dt;
    b.y += b.vy * dt;

    if (b.y - BALL.r < 0) {
      b.y = BALL.r;
      b.vy = Math.abs(b.vy);
      this.onWall(b.x);
    } else if (b.y + BALL.r > H) {
      b.y = H - BALL.r;
      b.vy = -Math.abs(b.vy);
      this.onWall(b.x);
    }

    if (b.vx < 0) this.tryHit(0);
    else if (b.vx > 0) this.tryHit(1);

    if (b.x < -BALL.r * 2) this.point(1);
    else if (b.x > W + BALL.r * 2) this.point(0);

    if ((this.trailTick++ & 1) === 0) {
      const t = this.trail;
      t.copyWithin(2, 0, (TRAIL_LENGTH - 1) * 2);
      t[0] = b.x;
      t[1] = b.y;
      this.trailCount = Math.min(TRAIL_LENGTH, this.trailCount + 1);
    }
  }

  private onWall(x: number): void {
    this.effects.explode(x, this.ball.y < H / 2 ? 0 : H, 5, 240, Tint.White);
    this.effects.addShake(0.05);
    this.events.wall?.(x, this.speedRatio);
  }

  private tryHit(side: Side): void {
    const b = this.ball;
    const p = this.paddles[side];
    const inner = side === 0 ? p.x + PADDLE.w : p.x;
    const dir = side === 0 ? 1 : -1;
    const touching = side === 0 ? b.x - BALL.r <= inner && b.x > p.x : b.x + BALL.r >= inner && b.x < p.x + PADDLE.w;
    if (!touching) return;
    const reach = PADDLE.h / 2 + BALL.r * 0.7;
    const offset = b.y - p.y;
    if (Math.abs(offset) > reach) return;

    const rel = Math.max(-1, Math.min(1, offset / reach));
    let angle = rel * BALL.maxAngle + Math.max(-1, Math.min(1, p.vy / PADDLE.maxSpeed)) * 0.16;
    const lim = BALL.maxAngle * 1.12;
    angle = Math.max(-lim, Math.min(lim, angle));

    this.rally++;
    this.maxRally = Math.max(this.maxRally, this.rally);
    b.speed = Math.min(BALL.speedMax, BALL.speed0 + this.rally * BALL.speedPerHit);
    b.vx = Math.cos(angle) * b.speed * dir;
    b.vy = Math.sin(angle) * b.speed;
    b.x = side === 0 ? inner + BALL.r : inner - BALL.r;
    b.tint = side === 0 ? Tint.Cyan : Tint.Magenta;
    p.flash = 1;

    const ratio = this.speedRatio;
    this.effects.burst(b.x, b.y, dir, 10 + Math.round(ratio * 14), 380 + ratio * 520, b.tint);
    this.effects.ring(b.x, b.y, b.tint);
    this.effects.addShake(0.12 + ratio * 0.28);
    this.events.hit?.(side, ratio, b.x);
    this.events.rally?.(this.rally, ratio);
  }

  private point(side: Side): void {
    const b = this.ball;
    this.scores[side]++;
    const tint = side === 0 ? Tint.Cyan : Tint.Magenta;
    const edgeX = side === 0 ? W : 0;
    this.effects.explode(edgeX + (side === 0 ? -20 : 20), Math.max(40, Math.min(H - 40, b.y)), 46, 900, tint);
    this.effects.goalFlash[side === 0 ? 1 : 0] = 1;
    this.effects.addShake(0.6);
    this.events.score?.(side, [...this.scores]);

    const target = this.config.mode === 'demo' ? Infinity : this.config.mode === 'bot' ? RANKED_POINTS : this.config.pointsToWin;
    if (this.scores[side] >= target) {
      this.state = 'over';
      this.winnerSide = side;
      b.vx = b.vy = 0;
      this.events.over?.(this.result());
      return;
    }
    this.serveDir = side === 0 ? 1 : -1;
    this.beginServe(1.1);
  }

  result(): MatchResult {
    return {
      mode: this.config.mode,
      difficulty: this.config.difficulty,
      pointsToWin: this.config.mode === 'bot' ? RANKED_POINTS : this.config.pointsToWin,
      scores: [...this.scores],
      winner: this.winnerSide,
      seconds: this.seconds,
      maxRally: this.maxRally,
    };
  }
}
