export type QualitySetting = 'auto' | 'high' | 'low';

export interface Settings {
  sound: boolean;
  volume: number;
  quality: QualitySetting;
  reducedMotion: boolean;
  haptics: boolean;
  pointsToWin: number;
  name: string;
}

const KEY = 'volt:settings:v1';

export function defaultSettings(): Settings {
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  return { sound: true, volume: 0.7, quality: 'auto', reducedMotion: reduced, haptics: true, pointsToWin: 7, name: '' };
}

export function loadSettings(): Settings {
  const d = defaultSettings();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return d;
    const p = JSON.parse(raw) as Partial<Settings>;
    return {
      sound: typeof p.sound === 'boolean' ? p.sound : d.sound,
      volume: typeof p.volume === 'number' ? Math.min(1, Math.max(0, p.volume)) : d.volume,
      quality: p.quality === 'high' || p.quality === 'low' || p.quality === 'auto' ? p.quality : d.quality,
      reducedMotion: typeof p.reducedMotion === 'boolean' ? p.reducedMotion : d.reducedMotion,
      haptics: typeof p.haptics === 'boolean' ? p.haptics : d.haptics,
      pointsToWin: [3, 5, 7, 11].includes(p.pointsToWin as number) ? (p.pointsToWin as number) : d.pointsToWin,
      name: typeof p.name === 'string' ? p.name.slice(0, 12) : d.name,
    };
  } catch {
    return d;
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable (private mode) – settings stay in memory */
  }
}
