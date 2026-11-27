import { Bot, LEVELS, solveServe, type BotLevel, type Rand } from './bot';
import { BALL_R, H, TABLE, TIME_SCALE, copyBall, newBall, newPaddle, step, type Ball, type Paddle, type PhysEvent } from './physics';
import { PLAYER_PLANE, applySwing, assistReturn } from './swing';

export type Phase = 'serve' | 'toss' | 'rally' | 'point' | 'over';

export type MatchEvent =
  | { t: 'hit'; side: 0 | 1; speed: number; spin: number; x: number; y: number; z: number }
  | { t: 'bounce'; side: 0 | 1; x: number; z: number; speed: number }
  | { t: 'net' }
  | { t: 'floor' }
  | { t: 'point'; winner: 0 | 1; reason: string; rally: number }
  | { t: 'serve'; server: 0 | 1 }
  | { t: 'toss' }
  | { t: 'let' }
  | { t: 'over'; winner: 0 | 1 };

export interface MatchConfig {
  pointsToWin: number;
  level: BotLevel;
  assist: number; // 0..1 aim assist for the human
  firstServer: 0 | 1;
  rand?: Rand;
  autoPlayer?: boolean; // tests: side 0 is also a scripted bot
  easyServe?: boolean; // one click = a valid, gentle serve
  remote?: { assist: number }; // side 1 is a human on the network instead of a bot
}

/** The subset of Match that the renderer and HUD read – implemented by Match (host) and RemoteView (guest). */
export type MatchView = Pick<Match, 'ball' | 'player' | 'opp' | 'phase' | 'score' | 'rally' | 'bestRally' | 'winner' | 'time' | 'totalPoints' | 'events'>;

export interface PlayerInput {
  x: number; // desired paddle x (m)
  y: number; // desired paddle y (m)
  serve: boolean; // toss request (edge-triggered by caller)
}

export class Match {
  ball: Ball = newBall();
  player: Paddle = newPaddle(0);
  opp: Paddle = newPaddle(1);
  score: [number, number] = [0, 0];
  server: 0 | 1;
  phase: Phase = 'serve';
  hitter: 0 | 1 | -1 = -1;
  bounces: [number, number] = [0, 0];
  serveStage = 2;
  rally = 0;
  bestRally = 0;
  time = 0;
  events: MatchEvent[] = [];
  winner: 0 | 1 | -1 = -1;
  readonly bot: Bot;
  private readonly auto: Bot | null;
  private readonly rand: Rand;
  private phaseTimer = 0;
  private fx = 0; // smoothed paddle velocity
  private fy = 0;
  lastPointReason = '';
  private acc = 0;
  remoteIn = { x: 0, y: 0.95, serve: false };
  private rfx = 0;
  private rfy = 0;
  private serveWait = 0;

  constructor(readonly cfg: MatchConfig) {
    this.rand = cfg.rand ?? Math.random;
    this.server = cfg.firstServer;
    this.bot = new Bot(cfg.level, 1, this.rand);
    this.auto = cfg.autoPlayer ? new Bot(cfg.level, 0, this.rand) : null;
    this.beginServe();
  }

  private emit(e: MatchEvent): void {
    this.events.push(e);
  }

  get totalPoints(): number {
    return this.score[0] + this.score[1];
  }

  private computeServer(): 0 | 1 {
    const w = this.cfg.pointsToWin;
    const total = this.totalPoints;
    if (this.score[0] >= w - 1 && this.score[1] >= w - 1) return ((this.cfg.firstServer + total) % 2) as 0 | 1;
    return ((this.cfg.firstServer + Math.floor(total / 2)) % 2) as 0 | 1;
  }

  private beginServe(): void {
    this.server = this.computeServer();
    this.phase = 'serve';
    this.serveWait = 0;
    this.phaseTimer = this.server === 1 || this.auto ? 1.1 : 0;
    this.hitter = -1;
    this.bounces = [0, 0];
    this.serveStage = 0;
    this.rally = 0;
    this.player.active = false;
    this.opp.active = false;
    this.bot.reset();
    this.auto?.reset();
    this.placeBallAtHand();
    this.emit({ t: 'serve', server: this.server });
  }

  private handPos(): { x: number; y: number; z: number } {
    if (this.server === 0) return { x: Math.max(-0.6, Math.min(0.6, this.player.x)), y: TABLE.y + 0.28, z: 1.5 };
    if (this.cfg.remote) return { x: Math.max(-0.6, Math.min(0.6, this.opp.x)), y: TABLE.y + 0.3, z: -1.5 };
    return { x: 0.1, y: TABLE.y + 0.3, z: -1.5 };
  }

  private placeBallAtHand(): void {
    const h = this.handPos();
    const b = this.ball;
    b.x = h.x; b.y = h.y; b.z = h.z;
    b.vx = b.vy = b.vz = 0;
    b.wx = b.wy = b.wz = 0;
  }

  /** Real-time update. dt in real seconds. */
  update(dt: number, input: PlayerInput): void {
    this.acc += dt * TIME_SCALE;
    let n = 0;
    while (this.acc >= H && n < 80) {
      this.stepOnce(input);
      this.acc -= H;
      n++;
    }
    if (n === 80) this.acc = 0;
  }

  private stepOnce(input: PlayerInput): void {
    this.time += H;
    this.updatePlayerPaddle(input);
    if (this.phase === 'over') return;

    if (this.phase === 'point') {
      this.phaseTimer -= H / TIME_SCALE;
      this.freeBall();
      if (this.phaseTimer <= 0) {
        if (this.winner === 0 || this.winner === 1) {
          this.phase = 'over';
          this.emit({ t: 'over', winner: this.winner });
        } else this.beginServe();
      }
      return;
    }

    if (this.phase === 'serve') {
      this.phaseTimer -= H / TIME_SCALE;
      this.placeBallAtHand();
      this.serveWait += H / TIME_SCALE;
      if (this.cfg.remote && this.server === 1) {
        if (this.remoteIn.serve || this.serveWait > 7) this.easyServeHit(1);
        this.remoteIn.serve = false;
      } else if (this.server === 0 && !this.auto) {
        const swipe = Math.sqrt(this.fx * this.fx + this.fy * this.fy) * TIME_SCALE;
        const swiped = !!this.cfg.easyServe && this.serveWait > 0.6 && swipe > 1.7;
        if (this.cfg.remote && this.serveWait > 7) this.easyServeHit(0);
        else if (input.serve || swiped) {
          if (this.cfg.easyServe) this.easyServeHit(0);
          else {
            this.phase = 'toss';
            this.ball.vy = 3.4;
            this.emit({ t: 'toss' });
          }
        }
      } else if (this.phaseTimer <= 0) this.scriptedServe();
      return;
    }

    if (this.phase === 'toss') this.player.active = true;
    if (this.cfg.remote) this.updateRemote();
    else this.updateBots();

    const ev: PhysEvent[] = [];
    step(this.ball, [this.player, this.opp], ev);
    for (const e of ev) this.onPhys(e);
  }

  private freeBall(): void {
    const ev: PhysEvent[] = [];
    step(this.ball, [], ev);
    if (this.ball.y < BALL_R + 0.001 && Math.abs(this.ball.vy) < 0.3) {
      this.ball.vx *= 0.99;
      this.ball.vz *= 0.99;
    }
  }

  private updatePlayerPaddle(input: PlayerInput): void {
    const p = this.player;
    if (this.auto) {
      this.auto.update(H / TIME_SCALE, this.ball, this.phase === 'rally' && this.hitter === 1 && this.ball.vz > 0, this.rally);
      p.x = this.auto.px;
      p.y = this.auto.py;
      p.z = 1.82;
      return;
    }
    const tx = Math.max(PLAYER_PLANE.minX, Math.min(PLAYER_PLANE.maxX, input.x));
    const overTable = p.z < 1.42;
    const ty = Math.max(overTable ? TABLE.y + 0.06 : PLAYER_PLANE.minY, Math.min(PLAYER_PLANE.maxY, input.y));
    const k = 1 - Math.exp(-H * 70);
    const ox = p.x;
    const oy = p.y;
    p.x += (tx - p.x) * k;
    p.y += (ty - p.y) * k;
    const vx = (p.x - ox) / H;
    const vy = (p.y - oy) / H;
    const a = 1 - Math.exp(-H * 90);
    this.fx += (vx - this.fx) * a;
    this.fy += (vy - this.fy) * a;
    // depth follows the ball while it is coming at us so the stroke contacts it wherever it is
    const b = this.ball;
    if (p.active || this.canHit(0)) p.z = Math.max(PLAYER_PLANE.minZ, Math.min(PLAYER_PLANE.maxZ, b.z + 0.04));
    else p.z += (PLAYER_PLANE.idleZ - p.z) * 0.02;
    // the virtual speed scales with real time, so convert from sim to real velocity feel
    applySwing(p, this.fx * TIME_SCALE * 1.0, this.fy * TIME_SCALE * 1.0, -1);
    p.active = this.canHit(0) || this.phase === 'toss';
  }

  private canHit(side: 0 | 1): boolean {
    if (this.phase === 'toss') return side === this.server;
    if (this.phase !== 'rally') return false;
    return this.hitter === 1 - side && this.bounces[side] === 1 && this.serveStage === 2;
  }

  private updateBots(): void {
    const dtReal = H / TIME_SCALE;
    const b = this.ball;
    const tracking = this.phase === 'rally' && this.hitter === 0 && b.vz < 0;
    const incoming = this.canHit(1) && b.vz < 0;
    this.bot.update(dtReal, b, tracking, this.rally);
    const p = this.opp;
    p.x = this.bot.px;
    p.y = this.bot.py;
    p.z = this.bot.plane;
    p.vx = this.bot.vx;
    p.vy = this.bot.vy;
    if (incoming && b.z <= this.bot.plane + 0.02) this.botSwing(this.bot, 1);
    if (this.auto) {
      const inc0 = this.canHit(0) && b.vz > 0;
      if (inc0 && b.z >= this.auto.plane - 0.02) this.botSwing(this.auto, 0);
    }
  }

  /** A networked human drives side 1 exactly like the local player drives side 0. */
  private updateRemote(): void {
    const p = this.opp;
    const inp = this.remoteIn;
    // guest coordinates are mirrored (they see the table from the other end)
    const tx = Math.max(-PLAYER_PLANE.maxX, Math.min(PLAYER_PLANE.maxX, -inp.x));
    const overTable = p.z > -1.42;
    const ty = Math.max(overTable ? TABLE.y + 0.06 : PLAYER_PLANE.minY, Math.min(PLAYER_PLANE.maxY, inp.y));
    const k = 1 - Math.exp(-H * 70);
    const ox = p.x;
    const oy = p.y;
    p.x += (tx - p.x) * k;
    p.y += (ty - p.y) * k;
    const a = 1 - Math.exp(-H * 90);
    this.rfx += ((p.x - ox) / H - this.rfx) * a;
    this.rfy += ((p.y - oy) / H - this.rfy) * a;
    const b = this.ball;
    const can = this.canHit(1);
    if (p.active || can) p.z = Math.min(-PLAYER_PLANE.minZ, Math.max(-PLAYER_PLANE.maxZ, b.z - 0.04));
    else p.z += (-PLAYER_PLANE.idleZ - p.z) * 0.02;
    applySwing(p, this.rfx * TIME_SCALE, this.rfy * TIME_SCALE, 1);
    p.active = can;
  }

  private botSwing(bot: Bot, side: 0 | 1): void {
    const b = this.ball;
    if (!bot.reaches(b)) return; // keep waiting; ball sails past and the point resolves
    const opponentX = side === 1 ? this.player.x : this.opp.x;
    const shot = bot.chooseShot(b, opponentX);
    if (!shot) {
      // cannot find a good shot: simple block
      b.vz = side === 1 ? 3.5 : -3.5;
      b.vy = 1.8;
      b.vx = 0;
    } else {
      b.vx = shot.vx; b.vy = shot.vy; b.vz = shot.vz;
      b.wx = shot.wx; b.wy = shot.wy; b.wz = shot.wz;
    }
    this.registerHit(side, b.x, b.y, b.z);
  }

  private easyServeHit(side: 0 | 1 = 0): void {
    const hand = this.handPos();
    const px = side === 0 ? this.player.x : this.opp.x;
    const bias = side === 0 ? this.fx * TIME_SCALE * 0.07 : 0;
    const tx = Math.max(-0.45, Math.min(0.45, px * 0.4 + bias));
    const s = solveServe(side, this.rand, hand, tx, 30, 4.4) ?? solveServe(side, this.rand, hand, 0, 0, 5.4);
    const b = this.ball;
    if (s) {
      b.vx = s.vx; b.vy = s.vy; b.vz = s.vz; b.wx = s.wx; b.wy = s.wy; b.wz = s.wz;
    } else {
      b.vz = side === 0 ? -3.4 : 3.4;
      b.vy = -0.8;
    }
    this.phase = 'rally';
    this.registerHit(side, b.x, b.y, b.z, true);
  }

  private scriptedServe(): void {
    const side = this.server;
    const bot = side === 1 ? this.bot : this.auto!;
    const hand = this.handPos();
    const s = solveServe(side, this.rand, hand, (this.rand() * 2 - 1) * 0.5, bot.level.spin * 0.6, 3.6 + bot.level.power[0] * 0.2 + (bot.level.power[1] - 7) * 0.1) ?? solveServe(side, this.rand, hand, 0, 0);
    const b = this.ball;
    if (s) {
      b.vx = s.vx; b.vy = s.vy; b.vz = s.vz; b.wx = s.wx; b.wy = s.wy; b.wz = s.wz;
    } else {
      b.vz = side === 1 ? 3 : -3;
      b.vy = -1;
    }
    this.phase = 'rally';
    this.registerHit(side, b.x, b.y, b.z, true);
  }

  private registerHit(side: 0 | 1, x: number, y: number, z: number, isServe = false): void {
    const b = this.ball;
    const speed = Math.sqrt(b.vx * b.vx + b.vy * b.vy + b.vz * b.vz);
    const spin = Math.sqrt(b.wx * b.wx + b.wy * b.wy + b.wz * b.wz);
    if (this.phase === 'toss') {
      this.phase = 'rally';
      this.serveStage = 0;
    } else if (!isServe && this.serveStage < 2) {
      this.serveStage = 2;
    }
    this.hitter = side;
    this.bounces = [0, 0];
    this.player.active = false;
    this.opp.active = false;
    if (this.serveStage === 2) {
      this.rally++;
      this.bestRally = Math.max(this.bestRally, this.rally);
    }
    this.emit({ t: 'hit', side, speed, spin, x, y, z });
  }

  private onPhys(e: PhysEvent): void {
    const b = this.ball;
    switch (e.t) {
      case 'paddle':
        if (e.side === 0 && !this.auto) assistReturn(b, this.cfg.assist);
        else if (e.side === 1 && this.cfg.remote) assistReturn(b, this.cfg.remote.assist);
        this.registerHit(e.side, e.x, e.y, e.z);
        break;
      case 'net':
        this.emit({ t: 'net' });
        if (this.serveStage < 2 && this.phase === 'rally') {
          // a let: replay the serve
          this.emit({ t: 'let' });
          this.beginServe();
        }
        break;
      case 'table':
        this.emit({ t: 'bounce', side: e.side, x: e.x, z: e.z, speed: e.speed });
        this.onTable(e.side, e.z);
        break;
      case 'floor':
        this.emit({ t: 'floor' });
        this.onFloor();
        break;
    }
    void b;
  }

  private onTable(side: 0 | 1, z: number): void {
    if (this.phase === 'toss') {
      // toss bounced without a hit: re-serve
      this.beginServe();
      return;
    }
    if (this.phase !== 'rally') return;
    this.bounces[side]++;
    if (this.bounces[side] === 1) {
      if (side === 1) this.bot.setBounce(z);
      else this.auto?.setBounce(z);
    }
    if (this.serveStage === 0) {
      if (side === this.server) this.serveStage = 1;
      else this.award((1 - this.server) as 0 | 1, 'Serve fault');
      return;
    }
    if (this.serveStage === 1) {
      if (side !== this.server) this.serveStage = 2;
      else this.award((1 - this.server) as 0 | 1, 'Serve fault');
      return;
    }
    const h = this.hitter as 0 | 1;
    if (side === h) this.award((1 - h) as 0 | 1, 'Own-side bounce');
    else if (this.bounces[side] >= 2) this.award(h, 'Winner');
  }

  private onFloor(): void {
    if (this.phase === 'toss') {
      this.beginServe();
      return;
    }
    if (this.phase !== 'rally') return;
    const h = this.hitter as 0 | 1;
    if (this.serveStage < 2) {
      this.award((1 - this.server) as 0 | 1, 'Serve fault');
      return;
    }
    if (this.bounces[1 - h] >= 1) this.award(h, 'Winner');
    else this.award((1 - h) as 0 | 1, h === 0 ? 'Out' : 'Opponent out');
  }

  private award(winner: 0 | 1, reason: string): void {
    if (this.phase === 'point' || this.phase === 'over') return;
    this.score[winner]++;
    this.lastPointReason = reason;
    this.phase = 'point';
    this.phaseTimer = 1.5;
    this.player.active = false;
    this.opp.active = false;
    const w = this.cfg.pointsToWin;
    const [a, b] = this.score;
    if ((a >= w || b >= w) && Math.abs(a - b) >= 2) this.winner = a > b ? 0 : 1;
    this.emit({ t: 'point', winner, reason, rally: this.rally });
  }

  snapshot(): Ball {
    return copyBall(this.ball);
  }
}

export { LEVELS };
export type { Ball };
