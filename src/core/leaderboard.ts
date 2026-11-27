export interface Row {
  id: string;
  name: string;
  score: number;
  ticks: number;
  level: number;
  kills: number;
  day: string;
  mode: 'daily' | 'free';
  at: number;
}

export interface BoardQuery {
  scope: 'daily' | 'all';
  day: string;
}

export interface Submission {
  name: string;
  replay: string;
  mode: 'daily' | 'free';
  day: string;
  score: number;
  ticks: number;
  level: number;
  kills: number;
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
  clear?(): Promise<void>;
}

export function sanitizeName(raw: string): string {
  const clean = raw.replace(/[^\p{L}\p{N} _.\-]/gu, '').trim().slice(0, 14);
  return clean || 'PLAYER';
}

const matches = (r: Row, q: BoardQuery) => (q.scope === 'all' ? true : r.mode === 'daily' && r.day === q.day);

/** Scores kept on this device. Always available, never verified. */
export class LocalBoard implements Board {
  readonly kind = 'local' as const;
  private readonly key = 'surge:board:v1';

  private read(): Row[] {
    try {
      const arr = JSON.parse(localStorage.getItem(this.key) ?? '[]') as Row[];
      return Array.isArray(arr) ? arr.filter((r) => r && typeof r.score === 'number') : [];
    } catch {
      return [];
    }
  }

  async top(q: BoardQuery, limit = 50): Promise<Row[]> {
    return this.read()
      .filter((r) => matches(r, q))
      .sort((a, b) => b.score - a.score || a.at - b.at)
      .slice(0, limit);
  }

  async submit(s: Submission): Promise<SubmitResult> {
    const all = this.read();
    const row: Row = {
      id: `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      name: sanitizeName(s.name), score: s.score, ticks: s.ticks, level: s.level, kills: s.kills, day: s.day, mode: s.mode, at: Date.now(),
    };
    all.push(row);
    all.sort((a, b) => b.score - a.score);
    try {
      localStorage.setItem(this.key, JSON.stringify(all.slice(0, 200)));
    } catch {
      /* storage full */
    }
    const scope: BoardQuery = s.mode === 'daily' ? { scope: 'daily', day: s.day } : { scope: 'all', day: s.day };
    const list = all.filter((r) => matches(r, scope));
    return { ok: true, rank: list.findIndex((r) => r.id === row.id) + 1, total: list.length };
  }

  async clear(): Promise<void> {
    try {
      localStorage.removeItem(this.key);
    } catch {
      /* ignore */
    }
  }
}

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/$/, '');
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const remoteConfigured = !!(SUPABASE_URL && SUPABASE_KEY);

/** Global board backed by Supabase. Scores are only accepted via the `submit-run` edge function, which re-simulates the replay. */
export class RemoteBoard implements Board {
  readonly kind = 'remote' as const;

  private headers(): HeadersInit {
    return { apikey: SUPABASE_KEY!, Authorization: `Bearer ${SUPABASE_KEY!}`, 'Content-Type': 'application/json' };
  }

  async top(q: BoardQuery, limit = 50): Promise<Row[]> {
    const filter = q.scope === 'daily' ? `&mode=eq.daily&day=eq.${encodeURIComponent(q.day)}` : '';
    const url = `${SUPABASE_URL}/rest/v1/runs?select=id,name,score,ticks,level,kills,day,mode,created_at&order=score.desc&limit=${limit}${filter}`;
    const res = await fetch(url, { headers: this.headers() });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rows = (await res.json()) as (Row & { created_at: string })[];
    return rows.map((r) => ({ ...r, at: Date.parse(r.created_at) || 0 }));
  }

  async submit(s: Submission): Promise<SubmitResult> {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/submit-run`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ name: sanitizeName(s.name), replay: s.replay, mode: s.mode, day: s.day }),
    });
    const body = (await res.json().catch(() => ({}))) as SubmitResult;
    if (!res.ok) return { ok: false, error: body.error ?? `HTTP ${res.status}` };
    return body;
  }
}
