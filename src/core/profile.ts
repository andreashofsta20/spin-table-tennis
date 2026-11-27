export interface Theme {
  id: string;
  name: string;
  color: string;
  level: number;
}

export const THEMES: Theme[] = [
  { id: 'volt', name: 'Volt', color: '#22e5ff', level: 1 },
  { id: 'neon', name: 'Neon', color: '#ff3d9a', level: 2 },
  { id: 'acid', name: 'Acid', color: '#a6ff3d', level: 4 },
  { id: 'amber', name: 'Amber', color: '#ffb02e', level: 6 },
  { id: 'ultra', name: 'Ultra', color: '#a98bff', level: 8 },
  { id: 'ice', name: 'Ice', color: '#e6f6ff', level: 11 },
  { id: 'blood', name: 'Blood', color: '#ff4040', level: 14 },
  { id: 'aurora', name: 'Aurora', color: '#3dffa0', level: 18 },
];

export const TITLES: [number, string][] = [
  [1, 'Rookie'], [3, 'Club player'], [6, 'Spinner'], [10, 'Smasher'], [15, 'Pro'], [20, 'Champion'], [28, 'Legend'],
];

export interface Profile {
  name: string;
  xp: number;
  matches: number;
  wins: number;
  points: number;
  bestScore: number;
  bestRally: number;
  streak: number;
  lastDailyDay: string;
  dailyBest: Record<string, number>;
  tournamentStage: number; // 0..4 – opponents beaten in the current run
  tournamentsWon: number;
  theme: string;
  tutorialDone: boolean;
  rating?: number;
}

const KEY = 'spin:profile:v1';

export function emptyProfile(): Profile {
  return { name: '', xp: 0, matches: 0, wins: 0, points: 0, bestScore: 0, bestRally: 0, streak: 0, lastDailyDay: '', dailyBest: {}, tournamentStage: 0, tournamentsWon: 0, theme: 'volt', tutorialDone: false };
}

export function loadProfile(): Profile {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Profile>;
    return { ...emptyProfile(), ...p, dailyBest: p.dailyBest && typeof p.dailyBest === 'object' ? p.dailyBest : {} };
  } catch {
    return emptyProfile();
  }
}

export function saveProfile(p: Profile): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* ignore */
  }
}

export const xpForLevel = (level: number): number => 100 + (level - 1) * 50;

export function levelInfo(totalXp: number): { level: number; into: number; need: number } {
  let level = 1;
  let xp = totalXp;
  while (xp >= xpForLevel(level)) {
    xp -= xpForLevel(level);
    level++;
  }
  return { level, into: xp, need: xpForLevel(level) };
}

export function titleFor(level: number): string {
  let t = TITLES[0]![1];
  for (const [lv, name] of TITLES) if (level >= lv) t = name;
  return t;
}

export interface MatchSummary {
  mode: 'quick' | 'tournament' | 'daily';
  day: string;
  score: number;
  won: boolean;
  pointsFor: number;
  pointsAgainst: number;
  rally: number;
  opponentLevel: number;
}

const dayDiff = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

export function applyMatch(p: Profile, r: MatchSummary): { gained: number; levelBefore: number; levelAfter: number; unlocked: Theme[]; newBest: boolean } {
  const before = levelInfo(p.xp).level;
  let gained = Math.floor(r.score / 40) + (r.won ? 30 + r.opponentLevel * 15 : 8) + r.rally;
  if (r.mode === 'daily') {
    if (p.lastDailyDay !== r.day) {
      gained += 40;
      p.streak = p.lastDailyDay && dayDiff(p.lastDailyDay, r.day) === 1 ? p.streak + 1 : 1;
      p.lastDailyDay = r.day;
    }
    p.dailyBest[r.day] = Math.max(p.dailyBest[r.day] ?? 0, r.score);
    const keys = Object.keys(p.dailyBest).sort();
    while (keys.length > 21) delete p.dailyBest[keys.shift()!];
  }
  p.xp += gained;
  p.matches++;
  if (r.won) p.wins++;
  p.points += r.pointsFor;
  p.bestRally = Math.max(p.bestRally, r.rally);
  const newBest = r.score > p.bestScore;
  p.bestScore = Math.max(p.bestScore, r.score);
  const after = levelInfo(p.xp).level;
  return { gained, levelBefore: before, levelAfter: after, unlocked: THEMES.filter((t) => t.level > before && t.level <= after), newBest };
}

const MULT = [1, 1.4, 2, 3];

/** Ranked score for a finished match against a bot. */
export function matchScore(won: boolean, pointsFor: number, pointsAgainst: number, rally: number, opponentLevel: number): number {
  const base = pointsFor * 100 + (won ? 1000 + Math.max(0, pointsFor - pointsAgainst) * 150 : 0) + Math.min(rally, 60) * 30;
  return Math.round(base * (MULT[opponentLevel] ?? 1));
}
