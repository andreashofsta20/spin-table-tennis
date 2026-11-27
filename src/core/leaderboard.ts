export interface Row {
  id: string;
  name: string;
  score: number;
  level: number; // bot level index 0..3
  won: boolean;
  pf: number;
  pa: number;
  rally: number;
  mode: 'quick' | 'tournament' | 'daily';
  day: string;
  at: number;
}

export interface BoardQuery {
  scope: 'daily' | 'all';
  day: string;
}

export interface Submission {
  name: string;
  score: number;
  level: number;
  won: boolean;
  pf: number;
  pa: number;
  rally: number;
  mode: 'quick' | 'tournament' | 'daily';
  day: string;
  seconds: number;
}

export interface SubmitResult {
  ok: boolean;
  rank?: number;
  total?: number;
  error?: string;
}

export interface Board {
  readonly kind: 'local' | 'remote';
  top(q: BoardQuery, limit?: number): Promise<Row[]>;
  submit(s: Submission): Promise<SubmitResult>;
}

export function sanitizeName(raw: string): string {
  const clean = raw.replace(/[^\p{L}\p{N} _.\-]/gu, '').trim().slice(0, 14);
  return clean || 'PLAYER';
}

const matches = (r: Row, q: BoardQuery) => (q.scope === 'all' ? true : r.mode === 'daily' && r.day === q.day);

export class LocalBoard implements Board {
  readonly kind = 'local' as const;
  private readonly key = 'spin:board:v1';

  private read(): Row[] {
    try {
      const arr = JSON.parse(localStorage.getItem(this.key) ?? '[]') as Row[];
      return Array.isArray(arr) ? arr.filter((r) => r && typeof r.score === 'number') : [];
    } catch {
      return [];
    }
  }

  async top(q: BoardQuery, limit = 50): Promise<Row[]> {
    return this.read().filter((r) => matches(r, q)).sort((a, b) => b.score - a.score || a.at - b.at).slice(0, limit);
  }

  async submit(s: Submission): Promise<SubmitResult> {
    const all = this.read();
    const row: Row = { id: `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: sanitizeName(s.name), score: s.score, level: s.level, won: s.won, pf: s.pf, pa: s.pa, rally: s.rally, mode: s.mode, day: s.day, at: Date.now() };
    all.push(row);
    all.sort((a, b) => b.score - a.score);
    try {
      localStorage.setItem(this.key, JSON.stringify(all.slice(0, 200)));
    } catch {
      /* ignore */
    }
    const scope: BoardQuery = s.mode === 'daily' ? { scope: 'daily', day: s.day } : { scope: 'all', day: s.day };
    const list = all.filter((r) => matches(r, scope));
    return { ok: true, rank: list.findIndex((r) => r.id === row.id) + 1, total: list.length };
  }
}

const URL_ = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/$/, '');
const KEY_ = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const remoteConfigured = !!(URL_ && KEY_);

/** Global board on Supabase. Writes go through the `submit-score` edge function, which validates and rate-limits. */
export class RemoteBoard implements Board {
  readonly kind = 'remote' as const;

  private headers(): HeadersInit {
    return { apikey: KEY_!, Authorization: `Bearer ${KEY_!}`, 'Content-Type': 'application/json' };
  }

  async top(q: BoardQuery, limit = 50): Promise<Row[]> {
    const filter = q.scope === 'daily' ? `&mode=eq.daily&day=eq.${encodeURIComponent(q.day)}` : '';
    const res = await fetch(`${URL_}/rest/v1/scores?select=*&order=score.desc&limit=${limit}${filter}`, { headers: this.headers() });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rows = (await res.json()) as (Row & { created_at: string })[];
    return rows.map((r) => ({ ...r, at: Date.parse(r.created_at) || 0 }));
  }

  async submit(s: Submission): Promise<SubmitResult> {
    const res = await fetch(`${URL_}/functions/v1/submit-score`, { method: 'POST', headers: this.headers(), body: JSON.stringify({ ...s, name: sanitizeName(s.name) }) });
    const body = (await res.json().catch(() => ({}))) as SubmitResult;
    if (!res.ok) return { ok: false, error: body.error ?? `HTTP ${res.status}` };
    return body;
  }
}
