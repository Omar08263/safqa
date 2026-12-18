// 4 genuinely distinct luxury 3D themes for Safqa Named Invites (/invite/:code).
// Randomized on each visit, with optional live scene cycling and URL preview override (?theme=...).

export type InviteThemeId =
  | 'royal-gold'
  | 'celestial-sapphire'
  | 'imperial-emerald'
  | 'phoenix-ember';

export type BeamGeometry = 'prism' | 'aurora' | 'spotlight' | 'halo';
export type ParticleStyle = 'gold-dust' | 'starlight' | 'emerald-sparks' | 'phoenix-embers';
export type FinaleStyle = 'molten-portal' | 'star-warp' | 'jade-mandala' | 'phoenix-supernova';

export interface CloudLayerPalette {
  core: [number, number, number];
  rim: [number, number, number];
  shadow: [number, number, number];
  opacity: number;
}

export interface Invite3DTheme {
  id: InviteThemeId;
  nameAr: string;
  subtitleAr: string;
  badgeIcon: string;
  skyStops: [string, string, string];
  cloudLayers: [CloudLayerPalette, CloudLayerPalette, CloudLayerPalette];
  beamGeometry: BeamGeometry;
  beamRgb: [number, number, number];
  beamSecondaryRgb: [number, number, number];
  particleStyle: ParticleStyle;
  particleRgb: [number, number, number];
  particleAltRgb: [number, number, number];
  finaleStyle: FinaleStyle;
  finaleFlashRgb: [number, number, number];
  cssVars: Record<string, string>;
}

export const INVITE_3D_THEMES: readonly Invite3DTheme[] = [
  {
    id: 'royal-gold',
    nameAr: 'بوابة الذهب الملكي',
    subtitleAr: 'أوبسيديان ملكي وذهب منصهر',
    badgeIcon: '👑',
    skyStops: ['#050403', '#161006', '#2a1c08'],
    cloudLayers: [
      { core: [95, 68, 26], rim: [248, 212, 118], shadow: [18, 12, 6], opacity: 0.42 },
      { core: [135, 96, 36], rim: [255, 226, 148], shadow: [26, 18, 8], opacity: 0.38 },
      { core: [182, 134, 52], rim: [255, 240, 190], shadow: [38, 26, 10], opacity: 0.28 },
    ],
    beamGeometry: 'prism',
    beamRgb: [245, 198, 88],
    beamSecondaryRgb: [255, 232, 165],
    particleStyle: 'gold-dust',
    particleRgb: [255, 218, 120],
    particleAltRgb: [255, 245, 205],
    finaleStyle: 'molten-portal',
    finaleFlashRgb: [255, 220, 128],
    cssVars: {
      '--inv-accent': '#f0c45c',
      '--inv-accent-2': '#fff0bc',
      '--inv-glow': 'rgba(240, 196, 92, 0.38)',
      '--inv-card-bg': 'rgba(18, 14, 8, 0.72)',
      '--inv-border': 'rgba(240, 196, 92, 0.34)',
      '--inv-plaque-bg': 'rgba(34, 25, 11, 0.82)',
      '--inv-cta-from': '#f6d374',
      '--inv-cta-mid': '#d99f33',
      '--inv-cta-to': '#b47818',
      '--inv-cta-text': '#140d03',
      '--inv-aura': 'rgba(246, 206, 102, 0.55)',
      '--inv-pill-bg': 'rgba(240, 196, 92, 0.11)',
    },
  },
  {
    id: 'celestial-sapphire',
    nameAr: 'خزنة النجوم السماوية',
    subtitleAr: 'ياقوت سماوي وشفق نجمي',
    badgeIcon: '🌌',
    skyStops: ['#030612', '#091533', '#122854'],
    cloudLayers: [
      { core: [32, 62, 138], rim: [165, 214, 255], shadow: [6, 12, 32], opacity: 0.44 },
      { core: [56, 98, 186], rim: [224, 238, 255], shadow: [12, 24, 58], opacity: 0.38 },
      { core: [92, 134, 214], rim: [248, 224, 158], shadow: [18, 34, 78], opacity: 0.26 },
    ],
    beamGeometry: 'aurora',
    beamRgb: [130, 192, 255],
    beamSecondaryRgb: [246, 218, 146],
    particleStyle: 'starlight',
    particleRgb: [218, 236, 255],
    particleAltRgb: [255, 224, 150],
    finaleStyle: 'star-warp',
    finaleFlashRgb: [188, 224, 255],
    cssVars: {
      '--inv-accent': '#9ad0ff',
      '--inv-accent-2': '#f7e1a8',
      '--inv-glow': 'rgba(130, 192, 255, 0.38)',
      '--inv-card-bg': 'rgba(8, 16, 38, 0.74)',
      '--inv-border': 'rgba(154, 208, 255, 0.34)',
      '--inv-plaque-bg': 'rgba(12, 26, 58, 0.84)',
      '--inv-cta-from': '#b9e0ff',
      '--inv-cta-mid': '#73b3f8',
      '--inv-cta-to': '#d8b464',
      '--inv-cta-text': '#061024',
      '--inv-aura': 'rgba(142, 202, 255, 0.56)',
      '--inv-pill-bg': 'rgba(130, 192, 255, 0.12)',
    },
  },
  {
    id: 'imperial-emerald',
    nameAr: 'الختم الإمبراطوري الزمردي',
    subtitleAr: 'زمرد مخملي وذهب شامبانيا',
    badgeIcon: '💎',
    skyStops: ['#030b08', '#082218', '#0f3a29'],
    cloudLayers: [
      { core: [20, 88, 62], rim: [168, 240, 204], shadow: [5, 20, 14], opacity: 0.44 },
      { core: [34, 118, 84], rim: [244, 226, 168], shadow: [9, 32, 23], opacity: 0.38 },
      { core: [64, 146, 108], rim: [255, 242, 204], shadow: [16, 44, 32], opacity: 0.27 },
    ],
    beamGeometry: 'spotlight',
    beamRgb: [238, 212, 142],
    beamSecondaryRgb: [94, 228, 174],
    particleStyle: 'emerald-sparks',
    particleRgb: [130, 244, 194],
    particleAltRgb: [250, 224, 152],
    finaleStyle: 'jade-mandala',
    finaleFlashRgb: [166, 248, 208],
    cssVars: {
      '--inv-accent': '#5ee3ad',
      '--inv-accent-2': '#f5dfa2',
      '--inv-glow': 'rgba(94, 227, 173, 0.35)',
      '--inv-card-bg': 'rgba(7, 24, 17, 0.74)',
      '--inv-border': 'rgba(130, 234, 188, 0.32)',
      '--inv-plaque-bg': 'rgba(10, 36, 26, 0.84)',
      '--inv-cta-from': '#f6e1a8',
      '--inv-cta-mid': '#55d49f',
      '--inv-cta-to': '#289e6f',
      '--inv-cta-text': '#04160e',
      '--inv-aura': 'rgba(94, 227, 173, 0.52)',
      '--inv-pill-bg': 'rgba(94, 227, 173, 0.11)',
    },
  },
  {
    id: 'phoenix-ember',
    nameAr: 'نهضة العنقاء الذهبية',
    subtitleAr: 'جمر قرمزي وهالة العنقاء',
    badgeIcon: '🔥',
    skyStops: ['#0d0404', '#280b08', '#46150a'],
    cloudLayers: [
      { core: [128, 34, 18], rim: [255, 168, 86], shadow: [26, 6, 6], opacity: 0.44 },
      { core: [172, 58, 22], rim: [255, 206, 118], shadow: [42, 11, 8], opacity: 0.38 },
      { core: [216, 98, 34], rim: [255, 238, 174], shadow: [62, 18, 10], opacity: 0.28 },
    ],
    beamGeometry: 'halo',
    beamRgb: [255, 146, 64],
    beamSecondaryRgb: [255, 224, 134],
    particleStyle: 'phoenix-embers',
    particleRgb: [255, 152, 62],
    particleAltRgb: [255, 232, 146],
    finaleStyle: 'phoenix-supernova',
    finaleFlashRgb: [255, 188, 96],
    cssVars: {
      '--inv-accent': '#ffaa55',
      '--inv-accent-2': '#ffe5a3',
      '--inv-glow': 'rgba(255, 146, 64, 0.42)',
      '--inv-card-bg': 'rgba(26, 10, 7, 0.74)',
      '--inv-border': 'rgba(255, 168, 86, 0.36)',
      '--inv-plaque-bg': 'rgba(42, 15, 10, 0.84)',
      '--inv-cta-from': '#ffd782',
      '--inv-cta-mid': '#ff9442',
      '--inv-cta-to': '#cc441b',
      '--inv-cta-text': '#1c0703',
      '--inv-aura': 'rgba(255, 154, 68, 0.58)',
      '--inv-pill-bg': 'rgba(255, 154, 68, 0.12)',
    },
  },
] as const;

export function getThemeById(id: string | null | undefined): Invite3DTheme | null {
  if (!id) return null;
  return INVITE_3D_THEMES.find((t) => t.id === id) ?? null;
}

export function pickRandomTheme(
  excludeId?: InviteThemeId,
  rng: () => number = Math.random,
): Invite3DTheme {
  const pool = excludeId
    ? INVITE_3D_THEMES.filter((t) => t.id !== excludeId)
    : [...INVITE_3D_THEMES];
  const idx = Math.floor(Math.max(0, Math.min(0.999999, rng())) * pool.length);
  return pool[idx] ?? INVITE_3D_THEMES[0]!;
}

export function pickNextTheme(currentId: InviteThemeId): Invite3DTheme {
  const idx = INVITE_3D_THEMES.findIndex((t) => t.id === currentId);
  return INVITE_3D_THEMES[(idx + 1) % INVITE_3D_THEMES.length]!;
}

export function resolveInitialTheme(
  search = typeof window !== 'undefined' ? window.location.search : '',
  rng: () => number = Math.random,
): Invite3DTheme {
  try {
    const params = new URLSearchParams(search);
    const forced = getThemeById(params.get('theme'));
    if (forced) return forced;
  } catch {
    /* ignore malformed search */
  }
  return pickRandomTheme(undefined, rng);
}
