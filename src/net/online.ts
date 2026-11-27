import { TABLE, TIME_SCALE, newBall, newPaddle, step, type Ball, type Paddle } from '../sim/physics';
import type { MatchEvent, MatchView, Phase } from '../sim/match';
import { PLAYER_PLANE, applySwing } from '../sim/swing';

const envUrl = import.meta.env.VITE_WS_URL as string | undefined;
export const WS_URL = envUrl || (['localhost', '127.0.0.1'].includes(location.hostname) ? 'ws://127.0.0.1:8787/ws' : '');
export const HTTP_URL = WS_URL.replace(/^ws/, 'http').replace(/\/ws$/, '');
export const onlineAvailable = !!WS_URL;

export interface Matched {
  role: 'host' | 'guest';
  opp: { name: string; rating: number };
  rating: number;
}

export interface RatingMsg {
  rating: number;
  delta: number;
  oppRating?: number;
  disputed?: boolean;
}

type Handlers = {
  queued?: (rating: number) => void;
  matched?: (m: Matched) => void;
  relay?: (d: any) => void;
  peerLeft?: () => void;
  rating?: (r: RatingMsg) => void;
  close?: () => void;
};

export class OnlineClient {
  private ws: WebSocket | null = null;
  h: Handlers = {};

  get open(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!WS_URL) return reject(new Error('not configured'));
      const ws = new WebSocket(WS_URL);
      this.ws = ws;
      const t = setTimeout(() => {
        reject(new Error('timeout'));
        ws.close();
      }, 8000);
      ws.onopen = () => {
        clearTimeout(t);
        resolve();
      };
      ws.onerror = () => {
        clearTimeout(t);
        reject(new Error('connection failed'));
      };
      ws.onclose = () => this.h.close?.();
      ws.onmessage = (e) => {
        let m: any;
        try {
          m = JSON.parse(String(e.data));
        } catch {
          return;
        }
        switch (m.t) {
          case 'queued':
            this.h.queued?.(m.rating);
            break;
          case 'matched':
            this.h.matched?.(m as Matched);
            break;
          case 'relay':
            this.h.relay?.(m.d);
            break;
          case 'peer-left':
            this.h.peerLeft?.();
            break;
          case 'rating':
            this.h.rating?.(m as RatingMsg);
            break;
        }
      };
    });
  }

  private raw(o: unknown): void {
    if (this.open) this.ws!.send(JSON.stringify(o));
  }
  join(id: string, name: string): void {
    this.raw({ t: 'join', id, name });
  }
  leave(): void {
    this.raw({ t: 'leave' });
  }
  relay(d: unknown): void {
    this.raw({ t: 'relay', d });
  }
  result(winner: 0 | 1, forfeit = false): void {
    this.raw({ t: 'result', winner, forfeit });
  }
  close(): void {
    this.ws?.close();
    this.ws = null;
  }
}

export function playerId(): string {
  if (import.meta.env.DEV) {
    const forced = new URLSearchParams(location.search).get('pid');
    if (forced) return forced.padEnd(8, '0');
  }
  const k = 'spin:pid';
  try {
    let v = localStorage.getItem(k);
    if (!v) {
      v = crypto.randomUUID();
      localStorage.setItem(k, v);
    }
    return v;
  } catch {
    return `anon-${Math.random().toString(36).slice(2, 12)}`;
  }
}

// ───────── snapshots ─────────
const PHASES: Phase[] = ['serve', 'toss', 'rally', 'point', 'over'];
const r3 = (n: number) => Math.round(n * 1000) / 1000;

export interface Snapshot {
  t: 's';
  b: number[];
  p: number[]; // host's own paddle (side 0)
  o: number[]; // guest's paddle (side 1)
  ph: number;
  sc: [number, number];
  sv: number;
  rl: number;
  br: number;
  w: number;
  tm: number;
  ev: MatchEvent[];
}

export function makeSnapshot(m: { ball: Ball; player: Paddle; opp: Paddle; phase: Phase; score: [number, number]; server: 0 | 1; rally: number; bestRally: number; winner: -1 | 0 | 1; time: number }, ev: MatchEvent[]): Snapshot {
  const b = m.ball;
  const pad = (p: Paddle) => [r3(p.x), r3(p.y), r3(p.z), r3(p.nx), r3(p.ny), r3(p.nz)];
  return {
    t: 's',
    b: [b.x, b.y, b.z, b.vx, b.vy, b.vz, b.wx, b.wy, b.wz].map(r3),
    p: pad(m.player),
    o: pad(m.opp),
    ph: PHASES.indexOf(m.phase),
    sc: [m.score[0], m.score[1]],
    sv: m.server,
    rl: m.rally,
    br: m.bestRally,
    w: m.winner,
    tm: r3(m.time),
    ev,
  };
}

function mirrorEvent(e: MatchEvent): MatchEvent {
  switch (e.t) {
    case 'hit':
      return { ...e, side: (1 - e.side) as 0 | 1, x: -e.x, z: -e.z };
    case 'bounce':
      return { ...e, side: (1 - e.side) as 0 | 1, x: -e.x, z: -e.z };
    case 'point':
      return { ...e, winner: (1 - e.winner) as 0 | 1 };
    case 'serve':
      return { ...e, server: (1 - e.server) as 0 | 1 };
    case 'over':
      return { ...e, winner: (1 - e.winner) as 0 | 1 };
    default:
      return e;
  }
}

/** Guest-side stand-in for Match: shows the host's simulation rotated 180° so the guest also plays from the near end. */
export class RemoteView implements MatchView {
  ball: Ball = newBall();
  player: Paddle = newPaddle(0);
  opp: Paddle = newPaddle(1);
  phase: Phase = 'serve';
  score: [number, number] = [0, 0];
  rally = 0;
  bestRally = 0;
  winner: -1 | 0 | 1 = -1;
  time = 0;
  events: MatchEvent[] = [];
  server: 0 | 1 = 1;
  private target = { x: 0, y: 0, z: -1.9, nx: 0, ny: 0, nz: 1 };
  private fx = 0;
  private fy = 0;
  private serveWait = 0;
  got = false;
  serveFlag = false;

  get totalPoints(): number {
    return this.score[0] + this.score[1];
  }

  apply(s: Snapshot): void {
    this.got = true;
    const [x, y, z, vx, vy, vz, wx, wy, wz] = s.b as [number, number, number, number, number, number, number, number, number];
    Object.assign(this.ball, { x: -x, y, z: -z, vx: -vx, vy, vz: -vz, wx: -wx, wy, wz: -wz });
    // host's own paddle (side 0) is our opponent, mirrored
    const [px, py, pz, nx, ny, nz] = s.p as [number, number, number, number, number, number];
    this.target = { x: -px, y: py, z: -pz, nx: -nx, ny, nz: -nz };
    this.phase = PHASES[s.ph] ?? 'rally';
    this.score = [s.sc[1], s.sc[0]];
    this.server = (1 - s.sv) as 0 | 1;
    this.rally = s.rl;
    this.bestRally = s.br;
    this.winner = s.w === -1 ? -1 : ((1 - s.w) as 0 | 1);
    this.time = s.tm;
    for (const e of s.ev) this.events.push(mirrorEvent(e));
  }

  /** Advance locally between snapshots and drive our own paddle from the pointer. Returns the input to send. */
  update(dt: number, ix: number, iy: number): { x: number; y: number; serve: boolean } {
    const sdt = dt * TIME_SCALE;
    const H = 1 / 480;
    let t = sdt;
    const ev: never[] = [];
    // coast the ball with the same physics so 30 Hz snapshots look smooth
    if (this.phase === 'rally' || this.phase === 'toss' || this.phase === 'point') {
      while (t >= H) {
        step(this.ball, [], ev as never[]);
        t -= H;
      }
    }
    // opponent paddle: ease toward the latest snapshot
    const k = 1 - Math.exp(-dt * 30);
    const o = this.opp;
    o.x += (this.target.x - o.x) * k;
    o.y += (this.target.y - o.y) * k;
    o.z += (this.target.z - o.z) * k;
    o.nx = this.target.nx;
    o.ny = this.target.ny;
    o.nz = this.target.nz;
    // our paddle (local, immediate)
    const p = this.player;
    const tx = Math.max(PLAYER_PLANE.minX, Math.min(PLAYER_PLANE.maxX, ix));
    const overTable = p.z < 1.42;
    const ty = Math.max(overTable ? TABLE.y + 0.06 : PLAYER_PLANE.minY, Math.min(PLAYER_PLANE.maxY, iy));
    const kk = 1 - Math.exp(-dt * 70 * TIME_SCALE);
    const ox = p.x;
    const oy = p.y;
    p.x += (tx - p.x) * kk;
    p.y += (ty - p.y) * kk;
    const vx = (p.x - ox) / Math.max(dt, 1e-3);
    const vy = (p.y - oy) / Math.max(dt, 1e-3);
    this.fx += (vx - this.fx) * 0.35;
    this.fy += (vy - this.fy) * 0.35;
    const b = this.ball;
    if (b.vz > 0 && b.z > 0.2 && this.phase !== 'serve') p.z = Math.max(PLAYER_PLANE.minZ, Math.min(PLAYER_PLANE.maxZ, b.z + 0.04));
    else p.z += (PLAYER_PLANE.idleZ - p.z) * 0.05;
    applySwing(p, this.fx, this.fy, -1);

    let serve = false;
    if (this.phase === 'serve' && this.server === 0) {
      this.serveWait += dt;
      const swipe = Math.sqrt(this.fx * this.fx + this.fy * this.fy);
      if (this.serveFlag || (this.serveWait > 0.6 && swipe > 1.7)) serve = true;
    } else this.serveWait = 0;
    this.serveFlag = false;
    return { x: ix, y: iy, serve };
  }
}
