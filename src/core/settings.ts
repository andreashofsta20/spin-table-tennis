export type QualitySetting = 'auto' | 'high' | 'low';

export interface Settings {
  sound: boolean;
  volume: number;
  music: boolean;
  musicVolume: number;
  quality: QualitySetting;
  reducedMotion: boolean;
  haptics: boolean;
}

const KEY = 'surge:settings:v1';

export function defaultSettings(): Settings {
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  return { sound: true, volume: 0.8, music: true, musicVolume: 0.5, quality: 'auto', reducedMotion: reduced, haptics: true };
}

export function loadSettings(): Settings {
  const d = defaultSettings();
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    const num = (v: unknown, def: number) => (typeof v === 'number' ? Math.min(1, Math.max(0, v)) : def);
    const bool = (v: unknown, def: boolean) => (typeof v === 'boolean' ? v : def);
    return {
      sound: bool(p.sound, d.sound),
      volume: num(p.volume, d.volume),
      music: bool(p.music, d.music),
      musicVolume: num(p.musicVolume, d.musicVolume),
      quality: p.quality === 'high' || p.quality === 'low' || p.quality === 'auto' ? p.quality : d.quality,
      reducedMotion: bool(p.reducedMotion, d.reducedMotion),
      haptics: bool(p.haptics, d.haptics),
    };
  } catch {
    return d;
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable */
  }
}
