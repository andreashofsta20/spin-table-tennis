export interface UpgradeDef {
  id: string;
  name: string;
  max: number;
  weight: number;
  icon: string;
  desc: (level: number) => string;
}

export const FIRE_INT = [18, 16, 14, 12, 10, 9, 8];
export const DMG = [12, 15, 18, 21, 24, 27, 30];
export const NOVA_INT = [0, 420, 360, 300, 250, 210];
export const ARC_INT = [0, 80, 70, 60, 50, 42];
export const DASH_CD = [130, 112, 96, 82, 70];
export const VAMP_KILLS = [0, 40, 28, 18];

export const UPGRADES: UpgradeDef[] = [
  { id: 'rapid', name: 'Rapid Fire', max: 6, weight: 1, icon: 'rapid', desc: (l) => `Fire ${Math.round((1 - FIRE_INT[l]! / FIRE_INT[l - 1]!) * 100)}% faster` },
  { id: 'heavy', name: 'Heavy Rounds', max: 6, weight: 1, icon: 'heavy', desc: () => '+25% bullet damage' },
  { id: 'twin', name: 'Multishot', max: 4, weight: 0.9, icon: 'twin', desc: (l) => `Fire ${l + 1} bullets per volley` },
  { id: 'pierce', name: 'Piercing', max: 4, weight: 0.8, icon: 'pierce', desc: (l) => `Bullets pass through ${l} enemies` },
  { id: 'bounce', name: 'Ricochet', max: 3, weight: 0.7, icon: 'bounce', desc: (l) => `Bullets bounce off walls ${l}×` },
  { id: 'orbit', name: 'Orbit Blades', max: 5, weight: 0.9, icon: 'orbit', desc: (l) => `${l} spinning blade${l > 1 ? 's' : ''} circle you` },
  { id: 'nova', name: 'Shock Nova', max: 5, weight: 0.8, icon: 'nova', desc: (l) => (l === 1 ? 'Periodic blast that also erases enemy bullets' : 'Bigger, stronger, more frequent blasts') },
  { id: 'arc', name: 'Chain Arc', max: 5, weight: 0.8, icon: 'arc', desc: (l) => `Lightning strikes ${l + 1} nearby enemies` },
  { id: 'swift', name: 'Swift Feet', max: 5, weight: 0.8, icon: 'swift', desc: () => '+10% move speed' },
  { id: 'dash', name: 'Phase Dash', max: 4, weight: 0.8, icon: 'dash', desc: () => 'Dash recharges faster and damages enemies you pass through' },
  { id: 'magnet', name: 'Magnet', max: 4, weight: 0.6, icon: 'magnet', desc: () => '+45% pickup range' },
  { id: 'shield', name: 'Extra Core', max: 3, weight: 0.5, icon: 'shield', desc: () => '+1 max health and heal 1' },
  { id: 'vamp', name: 'Leech', max: 3, weight: 0.5, icon: 'vamp', desc: (l) => `Heal 1 every ${VAMP_KILLS[l]} kills` },
  { id: 'glass', name: 'Glass Cannon', max: 1, weight: 0.35, icon: 'glass', desc: () => '+50% damage, but −1 max health' },
];

export const OVERLOAD: UpgradeDef = {
  id: 'overload',
  name: 'Overload',
  max: 999,
  weight: 0,
  icon: 'nova',
  desc: () => '+1500 score and heal 1',
};

export const UP = Object.fromEntries(UPGRADES.map((u, i) => [u.id, i])) as Record<string, number>;
