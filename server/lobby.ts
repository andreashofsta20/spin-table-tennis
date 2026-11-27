/**
 * Matchmaking + relay + Elo. Transport-agnostic: the Node dev server and the Cloudflare Durable Object both wrap this class.
 * Gameplay itself is simulated by the host client; the server only pairs players, relays messages and rates results.
 */
export interface Conn {
  id: string;
  send(msg: string): void;
}

export interface Store {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  list<T>(prefix: string): Promise<[string, T][]>;
}

export interface PlayerRecord {
  name: string;
  rating: number;
  games: number;
  wins: number;
  updated: number;
}

interface Peer {
  conn: Conn;
  pid: string;
  name: string;
  rating: number;
  room: Room | null;
  role: 'host' | 'guest' | null;
}

interface Room {
  host: Peer;
  guest: Peer;
  results: Partial<Record<'host' | 'guest', { winner: 0 | 1; forfeit?: boolean }>>;
  done: boolean;
  timer?: ReturnType<typeof setTimeout>;
}

export class MemoryStore implements Store {
  private m = new Map<string, unknown>();
  async get<T>(k: string): Promise<T | undefined> {
    return this.m.get(k) as T | undefined;
  }
  async put(k: string, v: unknown): Promise<void> {
    this.m.set(k, v);
  }
  async list<T>(prefix: string): Promise<[string, T][]> {
    return [...this.m.entries()].filter(([k]) => k.startsWith(prefix)) as [string, T][];
  }
}

export const K = 32;
export const START_RATING = 1000;

export function eloDelta(ra: number, rb: number, scoreA: 0 | 1): number {
  const expected = 1 / (1 + Math.pow(10, (rb - ra) / 400));
  return Math.round(K * (scoreA - expected));
}

const cleanName = (s: unknown) => String(s ?? 'PLAYER').replace(/[^\p{L}\p{N} _.\-]/gu, '').trim().slice(0, 14) || 'PLAYER';

export class Lobby {
  private queue: Peer[] = [];
  private peers = new Map<string, Peer>();

  constructor(
    private readonly store: Store,
    private readonly resultTimeoutMs = 8000,
  ) {}

  onClose(conn: Conn): void {
    const p = this.peers.get(conn.id);
    if (!p) return;
    this.peers.delete(conn.id);
    this.queue = this.queue.filter((q) => q !== p);
    const room = p.room;
    if (room && !room.done) {
      const other = room.host === p ? room.guest : room.host;
      this.send(other, { t: 'peer-left' });
    }
  }

  async onMessage(conn: Conn, raw: string): Promise<void> {
    let msg: { t?: string; [k: string]: unknown };
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (raw.length > 6000) return;
    switch (msg.t) {
      case 'join':
        await this.join(conn, msg);
        break;
      case 'leave':
        this.queue = this.queue.filter((q) => q.conn.id !== conn.id);
        break;
      case 'relay': {
        const p = this.peers.get(conn.id);
        if (!p?.room || p.room.done) return;
        const other = p.room.host === p ? p.room.guest : p.room.host;
        other.conn.send(JSON.stringify({ t: 'relay', d: msg.d }));
        break;
      }
      case 'result':
        await this.result(conn, msg);
        break;
    }
  }

  private send(p: Peer, m: unknown): void {
    p.conn.send(JSON.stringify(m));
  }

  private async join(conn: Conn, msg: { [k: string]: unknown }): Promise<void> {
    const pid = String(msg.id ?? '').slice(0, 64);
    if (pid.length < 8) return;
    const old = this.peers.get(conn.id);
    if (old) this.queue = this.queue.filter((q) => q !== old);
    const rec = await this.store.get<PlayerRecord>(`p:${pid}`);
    const peer: Peer = { conn, pid, name: cleanName(msg.name), rating: rec?.rating ?? START_RATING, room: null, role: null };
    this.peers.set(conn.id, peer);
    const other = this.queue.find((q) => q.pid !== pid && q.conn.id !== conn.id);
    if (!other) {
      this.queue.push(peer);
      this.send(peer, { t: 'queued', rating: peer.rating });
      return;
    }
    this.queue = this.queue.filter((q) => q !== other);
    const room: Room = { host: other, guest: peer, results: {}, done: false };
    other.room = peer.room = room;
    other.role = 'host';
    peer.role = 'guest';
    this.send(other, { t: 'matched', role: 'host', opp: { name: peer.name, rating: peer.rating }, rating: other.rating });
    this.send(peer, { t: 'matched', role: 'guest', opp: { name: other.name, rating: other.rating }, rating: peer.rating });
  }

  private async result(conn: Conn, msg: { [k: string]: unknown }): Promise<void> {
    const p = this.peers.get(conn.id);
    const room = p?.room;
    if (!p || !room || room.done || !p.role) return;
    const w = msg.winner === 0 || msg.winner === 1 ? (msg.winner as 0 | 1) : null;
    if (w === null) return;
    // normalise to host perspective: winner 0 = the reporter
    room.results[p.role] = { winner: w, forfeit: !!msg.forfeit };
    const both = room.results.host && room.results.guest;
    if (both) await this.finish(room);
    else if (!room.timer) room.timer = setTimeout(() => void this.finish(room), this.resultTimeoutMs);
  }

  private async finish(room: Room): Promise<void> {
    if (room.done) return;
    room.done = true;
    if (room.timer) clearTimeout(room.timer);
    const h = room.results.host;
    const g = room.results.guest;
    // host winner 0 = host wins; guest winner 0 = guest wins
    const hostWon = h ? h.winner === 0 : g ? g.winner === 1 : null;
    if (h && g && (h.winner === 0) === (g.winner === 0)) {
      // both claim the same side won => disputed
      this.send(room.host, { t: 'rating', disputed: true, rating: room.host.rating, delta: 0 });
      this.send(room.guest, { t: 'rating', disputed: true, rating: room.guest.rating, delta: 0 });
      return;
    }
    if (hostWon === null) return;
    const dh = eloDelta(room.host.rating, room.guest.rating, hostWon ? 1 : 0);
    const dg = -dh;
    await this.apply(room.host, dh, hostWon);
    await this.apply(room.guest, dg, !hostWon);
    this.send(room.host, { t: 'rating', rating: room.host.rating, delta: dh, oppRating: room.guest.rating });
    this.send(room.guest, { t: 'rating', rating: room.guest.rating, delta: dg, oppRating: room.host.rating });
  }

  private async apply(p: Peer, delta: number, won: boolean): Promise<void> {
    const prev = (await this.store.get<PlayerRecord>(`p:${p.pid}`)) ?? { name: p.name, rating: START_RATING, games: 0, wins: 0, updated: 0 };
    const rec: PlayerRecord = { name: p.name, rating: Math.max(100, prev.rating + delta), games: prev.games + 1, wins: prev.wins + (won ? 1 : 0), updated: Date.now() };
    await this.store.put(`p:${p.pid}`, rec);
    p.rating = rec.rating;
  }

  async top(limit = 50): Promise<{ name: string; rating: number; games: number; wins: number }[]> {
    const all = await this.store.list<PlayerRecord>('p:');
    return all
      .map(([, v]) => v)
      .sort((a, b) => b.rating - a.rating)
      .slice(0, limit)
      .map((v) => ({ name: v.name, rating: v.rating, games: v.games, wins: v.wins }));
  }
}
