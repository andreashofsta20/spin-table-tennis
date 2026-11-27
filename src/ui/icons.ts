const S = (body: string) => `<svg viewBox="0 0 48 48" width="44" height="44" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS: Record<string, string> = {
  rapid: S('<path d="M10 12l10 12-10 12M24 12l10 12-10 12M38 12l-4 4"/>'),
  heavy: S('<circle cx="24" cy="24" r="8" fill="currentColor"/><circle cx="24" cy="24" r="16"/>'),
  twin: S('<path d="M24 40V26M24 26L10 10M24 26V8M24 26L38 10"/>'),
  pierce: S('<path d="M6 24h36M34 16l8 8-8 8"/><circle cx="20" cy="24" r="6"/>'),
  bounce: S('<path d="M8 36L20 12l10 24 10-20"/>'),
  orbit: S('<circle cx="24" cy="24" r="5" fill="currentColor"/><circle cx="24" cy="24" r="16" stroke-dasharray="4 5"/><circle cx="40" cy="24" r="3.5" fill="currentColor"/>'),
  nova: S('<circle cx="24" cy="24" r="5" fill="currentColor"/><circle cx="24" cy="24" r="12"/><circle cx="24" cy="24" r="19" stroke-dasharray="3 4"/>'),
  arc: S('<path d="M28 5L12 27h11l-3 16 16-23H25z" fill="currentColor"/>'),
  swift: S('<path d="M6 16h16M2 24h22M6 32h16M28 12l14 12-14 12"/>'),
  dash: S('<path d="M4 24h8M16 24h8M28 24h14M34 16l8 8-8 8"/>'),
  magnet: S('<path d="M12 8v16a12 12 0 0024 0V8h-8v16a4 4 0 01-8 0V8z"/><path d="M12 14h8M28 14h8"/>'),
  shield: S('<path d="M24 40C8 28 8 14 16 11c4-1 7 1 8 4 1-3 4-5 8-4 8 3 8 17-8 29z" fill="currentColor"/>'),
  vamp: S('<path d="M24 6c8 10 12 15 12 22a12 12 0 01-24 0c0-7 4-12 12-22z" fill="currentColor"/>'),
  glass: S('<path d="M24 5l15 14-15 24L9 19z"/><path d="M24 5v38M9 19h30" stroke-dasharray="3 4"/>'),
};

export const HEART = `<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M12 21C3 14 3 7 7.5 5.5 10 4.7 11.5 6 12 7.5c.5-1.500 2-2.800 4.500-2C21 7 21 14 12 21z" fill="currentColor"/></svg>`;
