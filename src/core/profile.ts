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
  [1, 'Rookie'], [3, 'Spark'], [5, 'Pulse'], [8, 'Arc'], [12, 'Voltage'], [16, 'Surge'], [20, 'Overload'], [25, 'Apex'],
];

export interface Profile {
  name: string;
  xp: number;
  runs: number;
  kills: number;
  seconds: number;
  bosses: number;
  bestScore: number;
  bestTime: number;
  streak: number;
  lastDailyDay: string;
  dailyBest: Record<string, number>;
  theme: string;
}

const KEY = 'surge:profile:v1';

export function emptyProfile(): Profile {
  return { name: '', xp: 0, runs: 0, kills: 0, seconds: 0, bosses: 0, bestScore: 0, bestTime: 0, streak: 0, lastDailyDay: '', dailyBest: {}, theme: 'volt' };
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

export function xpForLevel(level: number): number {
  return 120 + (level - 1) * 60;
}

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

export function runXp(score: number, seconds: number, kills: number, bosses: number): number {
  return Math.floor(score / 90 + seconds / 5 + kills / 12 + bosses * 40);
}

function dayDiff(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
}

export interface RunResult {
  mode: 'daily' | 'free';
  day: string;
  score: number;
  seconds: number;
  kills: number;
  bosses: number;
}

export function applyRun(p: Profile, r: RunResult): { gained: number; levelBefore: number; levelAfter: number; unlocked: Theme[]; newBest: boolean } {
  const before = levelInfo(p.xp).level;
  let gained = runXp(r.score, r.seconds, r.kills, r.bosses);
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
  p.runs++;
  p.kills += r.kills;
  p.seconds += r.seconds;
  p.bosses += r.bosses;
  const newBest = r.score > p.bestScore;
  p.bestScore = Math.max(p.bestScore, r.score);
  p.bestTime = Math.max(p.bestTime, r.seconds);
  const after = levelInfo(p.xp).level;
  const unlocked = THEMES.filter((t) => t.level > before && t.level <= after);
  return { gained, levelBefore: before, levelAfter: after, unlocked, newBest };
}
