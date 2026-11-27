import { ARENA, SIM_VERSION, MAX_TICKS } from './constants';
import { Sim, type InputFrame, type Summary } from './sim';

export type ReplayMode = 0 | 1; // 0 = free run, 1 = daily

/** Flat event list: [tick, type, a, b, c] where type 0 = input(mx,my,flags), 1 = choose(index). */
export class Recorder {
  events: number[] = [];
  private mx = 0;
  private my = 0;
  private fl = 0;

  input(tick: number, f: InputFrame): void {
    if (f.mx !== this.mx || f.my !== this.my || f.flags !== this.fl) {
      this.events.push(tick, 0, f.mx | 0, f.my | 0, f.flags | 0);
      this.mx = f.mx;
      this.my = f.my;
      this.fl = f.flags;
    }
  }

  choose(tick: number, index: number): void {
    this.events.push(tick, 1, index, 0, 0);
  }
}

export interface ReplayHeader {
  version: number;
  seed: number;
  mode: ReplayMode;
  ticks: number;
  score: number;
}

function pushVar(out: number[], n: number): void {
  while (n >= 0x80) {
    out.push((n & 0x7f) | 0x80);
    n = Math.floor(n / 128);
  }
  out.push(n);
}

export function encodeReplay(h: ReplayHeader, events: number[]): string {
  const out: number[] = [];
  pushVar(out, h.version);
  pushVar(out, h.seed);
  out.push(h.mode);
  pushVar(out, h.ticks);
  pushVar(out, h.score);
  pushVar(out, events.length / 5);
  let last = 0;
  for (let i = 0; i < events.length; i += 5) {
    const tick = events[i]!;
    pushVar(out, tick - last);
    last = tick;
    const type = events[i + 1]!;
    out.push(type);
    if (type === 0) out.push(events[i + 2]! & 0xff, events[i + 3]! & 0xff, events[i + 4]!);
    else out.push(events[i + 2]!);
  }
  let bin = '';
  for (let i = 0; i < out.length; i += 0x8000) bin += String.fromCharCode(...out.slice(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeReplay(str: string): { header: ReplayHeader; events: number[] } {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  let pos = 0;
  const readVar = (): number => {
    let n = 0;
    let mul = 1;
    for (;;) {
      if (pos >= buf.length) throw new Error('truncated');
      const b = buf[pos++]!;
      n += (b & 0x7f) * mul;
      if (b < 0x80) return n;
      mul *= 128;
    }
  };
  const readByte = (): number => {
    if (pos >= buf.length) throw new Error('truncated');
    return buf[pos++]!;
  };
  const version = readVar();
  const seed = readVar();
  const mode = readByte() as ReplayMode;
  const ticks = readVar();
  const score = readVar();
  const count = readVar();
  if (count > 400000) throw new Error('too many events');
  const events: number[] = [];
  let tick = 0;
  for (let i = 0; i < count; i++) {
    tick += readVar();
    const type = readByte();
    if (type === 0) {
      const mx = (readByte() << 24) >> 24;
      const my = (readByte() << 24) >> 24;
      events.push(tick, 0, mx, my, readByte());
    } else events.push(tick, 1, readByte(), 0, 0);
  }
  return { header: { version, seed, mode, ticks, score }, events };
}

export interface VerifyResult {
  ok: boolean;
  reason?: string;
  summary?: Summary;
}

/** Re-simulates a run from its input log. Used by the server to validate leaderboard submissions. */
export function verifyReplay(str: string): VerifyResult {
  let dec;
  try {
    dec = decodeReplay(str);
  } catch (e) {
    return { ok: false, reason: `decode: ${(e as Error).message}` };
  }
  const { header, events } = dec;
  if (header.version !== SIM_VERSION) return { ok: false, reason: 'version' };
  if (header.ticks > MAX_TICKS) return { ok: false, reason: 'too long' };
  const sim = new Sim(header.seed, { emit: false });
  const input: InputFrame = { mx: 0, my: 0, flags: 0 };
  let ei = 0;
  let guard = 0;
  while (sim.state !== 'dead' && sim.tick <= header.ticks) {
    while (ei < events.length && events[ei]! <= sim.tick) {
      if (events[ei + 1] === 0) {
        input.mx = Math.max(-127, Math.min(127, events[ei + 2]!));
        input.my = Math.max(-127, Math.min(127, events[ei + 3]!));
        input.flags = events[ei + 4]! & 1;
      } else if (!sim.choose(events[ei + 2]!)) return { ok: false, reason: 'bad choice' };
      ei += 5;
    }
    if (sim.state === 'choose') return { ok: false, reason: 'unresolved choice' };
    sim.step(input);
    if (++guard > MAX_TICKS + 10) return { ok: false, reason: 'runaway' };
  }
  const s = sim.summary();
  if (sim.state !== 'dead') return { ok: false, reason: 'did not end', summary: s };
  if (s.ticks !== header.ticks || s.score !== header.score) return { ok: false, reason: `mismatch ${s.ticks}/${header.ticks} ${s.score}/${header.score}`, summary: s };
  return { ok: true, summary: s };
}

export { ARENA };
