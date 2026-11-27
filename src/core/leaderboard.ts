import { DIFFICULTIES, type Difficulty } from '../game/constants';
import type { MatchResult } from '../game/game';

export interface Entry {
  id: string;
  name: string;
  score: number;
  difficulty: Difficulty;
  won: boolean;
  playerPoints: number;
  botPoints: number;
  seconds: number;
  maxRally: number;
  date: number;
}

export interface ScoreBreakdown {
  points: number;
  win: number;
  margin: number;
  rally: number;
  speed: number;
  multiplier: number;
  total: number;
}

/** Human (side 0) vs bot score. Ranked bot matches are always first to 7. */
export function computeScore(r: MatchResult): ScoreBreakdown {
  const [me, bot] = r.scores;
  const won = r.winner === 0;
  const multiplier = DIFFICULTIES[r.difficulty].multiplier;
  const points = me * 100;
  const win = won ? 500 : 0;
  const margin = won ? Math.max(0, me - bot) * 120 : 0;
  const rally = Math.min(r.maxRally, 40) * 15;
  const speed = won ? Math.max(0, Math.round(150 - r.seconds)) * 4 : 0;
  const total = Math.round((points + win + margin + rally + speed) * multiplier);
  return { points, win, margin, rally, speed, multiplier, total };
}

export interface LeaderboardProvider {
  list(): Promise<Entry[]>;
  submit(entry: Entry): Promise<void>;
  clear(): Promise<void>;
}

const KEY = 'volt:leaderboard:v1';
const MAX_ENTRIES = 100;

export class LocalLeaderboard implements LeaderboardProvider {
  private read(): Entry[] {
    try {
      const raw = localStorage.getItem(KEY);
      const arr = raw ? (JSON.parse(raw) as unknown) : [];
      if (!Array.isArray(arr)) return [];
      return arr.filter(
        (e): e is Entry => !!e && typeof e.score === 'number' && typeof e.name === 'string' && e.difficulty in DIFFICULTIES,
      );
    } catch {
      return [];
    }
  }

  async list(): Promise<Entry[]> {
    return this.read().sort((a, b) => b.score - a.score || a.date - b.date);
  }

  async clear(): Promise<void> {
    try {
      localStorage.removeItem(KEY);
    } catch {
      /* ignore */
    }
  }

  async submit(entry: Entry): Promise<void> {
    const all = this.read();
    all.push(entry);
    all.sort((a, b) => b.score - a.score || a.date - b.date);
    try {
      localStorage.setItem(KEY, JSON.stringify(all.slice(0, MAX_ENTRIES)));
    } catch {
      /* storage full / unavailable */
    }
  }
}

export function sanitizeName(raw: string): string {
  const clean = raw.replace(/[^\p{L}\p{N} _.\-]/gu, '').trim().slice(0, 12);
  return clean || 'PLAYER';
}

export function makeEntry(name: string, r: MatchResult): Entry {
  const b = computeScore(r);
  return {
    id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
    name: sanitizeName(name),
    score: b.total,
    difficulty: r.difficulty,
    won: r.winner === 0,
    playerPoints: r.scores[0],
    botPoints: r.scores[1],
    seconds: Math.round(r.seconds),
    maxRally: r.maxRally,
    date: Date.now(),
  };
}
