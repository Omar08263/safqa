/** Font, palette and design-system ids. Keep in sync with public/appearance.js. */
export const FONT_KEY = 'safqa.font';
export const SKIN_KEY = 'safqa.skin';
export const DESIGN_KEY = 'safqa.design';
export const THEME_KEY = 'safqa.theme';

export type FontId = 'plex' | 'cairo' | 'tajawal' | 'kufi' | 'readex' | 'system';
export type SkinId = 'sand' | 'white' | 'mint' | 'rose' | 'dark' | 'navy' | 'oled' | 'nile';
export type DesignId =
  | 'obsidian'
  | 'classic'
  | 'glass'
  | 'soft'
  | 'minimal'
  | 'neon'
  | 'pharaonic'
  | 'andalusian'
  | 'aurora'
  | 'material'
  | 'paper';
export type Mode = 'light' | 'dark';

export const FONTS: Record<FontId, { ar: string; en: string; family: string; lazy?: string }> = {
  plex: { ar: 'خط صفقة (IBM Plex Sans Arabic)', en: 'Safqa font (IBM Plex Sans Arabic)', family: '"IBM Plex Sans Arabic", "Segoe UI", Tahoma, sans-serif' },
  cairo: { ar: 'القاهرة (Cairo)', en: 'Cairo', family: '"Cairo", "Segoe UI", Tahoma, sans-serif', lazy: '/fonts/cairo.css' },
  tajawal: { ar: 'تجوّال (Tajawal)', en: 'Tajawal', family: '"Tajawal", "Segoe UI", Tahoma, sans-serif', lazy: '/fonts/tajawal.css' },
  kufi: { ar: 'كوفي (Noto Kufi Arabic)', en: 'Noto Kufi Arabic', family: '"Noto Kufi Arabic", "Segoe UI", Tahoma, sans-serif', lazy: '/fonts/kufi.css' },
  readex: { ar: 'ريدكس (Readex Pro)', en: 'Readex Pro', family: '"Readex Pro", "Segoe UI", Tahoma, sans-serif', lazy: '/fonts/readex.css' },
  system: { ar: 'الافتراضي للنظام', en: 'System default', family: 'system-ui, "Segoe UI", Tahoma, sans-serif' },
};

/** Legacy palettes (still honoured if stored). New UI picks a design system instead. */
export const SKINS: Record<SkinId, { ar: string; en: string; dark: boolean; swatch: string; icon: string }> = {
  sand: { ar: 'رملي (صفقة)', en: 'Sand (Safqa)', dark: false, swatch: '#F3EEE4', icon: '🏜️' },
  white: { ar: 'أبيض', en: 'White', dark: false, swatch: '#FFFFFF', icon: '🤍' },
  dark: { ar: 'أوبسيديان وذهب', en: 'Obsidian & Gold', dark: true, swatch: '#0A0907', icon: '🌙' },
  navy: { ar: 'ليلي كحلي', en: 'Navy night', dark: true, swatch: '#0B1220', icon: '🌌' },
  mint: { ar: 'نعناع', en: 'Mint', dark: false, swatch: '#EAF5EF', icon: '🌿' },
  rose: { ar: 'وردي هادي', en: 'Soft rose', dark: false, swatch: '#FBEFF0', icon: '🌸' },
  oled: { ar: 'أسود تمامًا (يوفّر البطارية)', en: 'Pure black (OLED)', dark: true, swatch: '#000000', icon: '🖤' },
  nile: { ar: 'النيل بالليل', en: 'Nile night', dark: true, swatch: '#071B1E', icon: '🌊' },
};

export type DesignPreview = { bg: string; elev: string; ink: string; line: string; chip: string; cta: string; cta2: string; nav: string };

export const DESIGNS: Record<DesignId, {
  ar: string; en: string; blurbAr: string; blurbEn: string; icon: string; lazy: boolean;
  light: DesignPreview; dark: DesignPreview;
}> = {
  obsidian: {
    ar: 'أوبسيديان وذهب', en: 'Obsidian & Gold', icon: '🌙', lazy: false,
    blurbAr: 'الافتراضي الفاخر: أسطح داكنة وحلقات ذهب وصور ثلاثية الأبعاد.',
    blurbEn: 'The default luxury look: dark surfaces, gold rings and 3D gold art.',
    light: { bg: '#F6EFE3', elev: '#FFF9F0', ink: '#1A1306', line: '#E8D7B0', chip: '#F3E6C8', cta: '#E8BC55', cta2: '#C08A24', nav: '#FFF9F0' },
    dark: { bg: '#0A0907', elev: '#14110C', ink: '#F6F0E6', line: '#3A3120', chip: '#1C1810', cta: '#F4D68A', cta2: '#C08A24', nav: '#0A0907' },
  },
  classic: {
    ar: 'كلاسيكي', en: 'Classic', icon: '🏜️', lazy: true,
    blurbAr: 'شكل صفقة الأصلي: الرمل بالنهار والفحم الدافئ بالليل.',
    blurbEn: 'The original Safqa look: sand by day, warm charcoal by night.',
    light: { bg: '#F3EEE4', elev: '#FFFAF3', ink: '#1C1915', line: '#E4D8C6', chip: '#EFE4D2', cta: '#E39A12', cta2: '#E4572E', nav: '#FFFAF3' },
    dark: { bg: '#12110E', elev: '#1C1915', ink: '#F6F0E6', line: '#322C25', chip: '#2A251E', cta: '#F5B524', cta2: '#FB8A3C', nav: '#1C1915' },
  },
  glass: {
    ar: 'زجاج', en: 'Glass', icon: '🫧', lazy: true,
    blurbAr: 'طبقات مثلّجة وضباب خفيف وأزرار هوائية.',
    blurbEn: 'Frosted layers, soft blur and airy buttons.',
    light: { bg: '#DCE7F4', elev: '#F4F8FF', ink: '#152033', line: '#C5D6EE', chip: '#E8F0FA', cta: '#4F8EF0', cta2: '#7A5CFF', nav: '#F4F8FF' },
    dark: { bg: '#0B1220', elev: '#152038', ink: '#E8EEF8', line: '#2A3C5C', chip: '#1A2740', cta: '#7EB0FF', cta2: '#B59CFF', nav: '#101A30' },
  },
  soft: {
    ar: 'ناعم', en: 'Neumorphic Soft', icon: '☁️', lazy: true,
    blurbAr: 'أسطح بارزة وظلال مزدوجة من غير حروف حادة.',
    blurbEn: 'Soft extruded surfaces and twin shadows, no hard edges.',
    light: { bg: '#E6E2F0', elev: '#E6E2F0', ink: '#2C2740', line: '#D4CEE4', chip: '#DED9EC', cta: '#7B6CFF', cta2: '#5A4AE0', nav: '#E6E2F0' },
    dark: { bg: '#1C1A24', elev: '#1C1A24', ink: '#EFEAF8', line: '#2A2634', chip: '#262230', cta: '#A99CFF', cta2: '#7B6CFF', nav: '#1C1A24' },
  },
  minimal: {
    ar: 'بسيط', en: 'Minimal', icon: '', lazy: true,
    blurbAr: 'مساحات واسعة، خطوط رفيعة، وخط هادي زي أسلوب آبل.',
    blurbEn: 'Generous space, hairline rules and calm Apple-like type.',
    light: { bg: '#F5F5F7', elev: '#FFFFFF', ink: '#1D1D1F', line: '#D2D2D7', chip: '#F5F5F7', cta: '#0071E3', cta2: '#147CE5', nav: '#FFFFFF' },
    dark: { bg: '#000000', elev: '#1C1C1E', ink: '#F5F5F7', line: '#38383A', chip: '#2C2C2E', cta: '#0A84FF', cta2: '#409CFF', nav: '#1C1C1E' },
  },
  neon: {
    ar: 'نيون', en: 'Neon Cyber', icon: '⚡', lazy: true,
    blurbAr: 'شبكة ليلية بتوهج سماوي ووردي كهربائي.',
    blurbEn: 'A night grid with electric cyan and magenta glow.',
    light: { bg: '#F3F4FB', elev: '#FFFFFF', ink: '#12121C', line: '#C9C9E6', chip: '#ECECFF', cta: '#7C3AED', cta2: '#06B6D4', nav: '#FFFFFF' },
    dark: { bg: '#07080D', elev: '#0E1018', ink: '#E8FBFF', line: '#1C3140', chip: '#121826', cta: '#22F0FF', cta2: '#FF2BD6', nav: '#07080D' },
  },
  pharaonic: {
    ar: 'فرعوني', en: 'Pharaonic', icon: '𓂀', lazy: true,
    blurbAr: 'حجر رملي، لازورد، وذهب أوراق بروح مصر القديمة.',
    blurbEn: 'Sandstone, lapis and gold leaf in an Egyptian key.',
    light: { bg: '#E9D7B0', elev: '#F6E8C6', ink: '#2A1C0B', line: '#C9A56A', chip: '#EFD9A4', cta: '#D4B04A', cta2: '#8A5A14', nav: '#F6E8C6' },
    dark: { bg: '#0B1C3A', elev: '#14284C', ink: '#F3E6C4', line: '#2E4A7A', chip: '#1A3260', cta: '#E0C56A', cta2: '#C9A227', nav: '#14284C' },
  },
  andalusian: {
    ar: 'أندلسي', en: 'Andalusian', icon: '✦', lazy: true,
    blurbAr: 'عاج وتركواز وزخارف هندسية إسلامية.',
    blurbEn: 'Ivory, teal and Islamic geometric ornament.',
    light: { bg: '#F4EAD6', elev: '#FBF6EA', ink: '#1C2A24', line: '#C9B896', chip: '#ECE1C8', cta: '#0F6B5C', cta2: '#B45309', nav: '#FBF6EA' },
    dark: { bg: '#0E2A28', elev: '#163835', ink: '#F4EAD6', line: '#2C5550', chip: '#1A403C', cta: '#3DBE9A', cta2: '#E8B86D', nav: '#163835' },
  },
  aurora: {
    ar: 'شفق', en: 'Aurora', icon: '🌌', lazy: true,
    blurbAr: 'سماوات متدرجة بنفسجي وتركواز ووردي.',
    blurbEn: 'Flowing violet, teal and rose gradient skies.',
    light: { bg: '#ECF0FF', elev: '#FFFFFF', ink: '#1B1640', line: '#C9C0F0', chip: '#F0ECFF', cta: '#7C5CFF', cta2: '#F43F8C', nav: '#FFFFFF' },
    dark: { bg: '#0B0720', elev: '#141030', ink: '#F0ECFF', line: '#3A2E70', chip: '#1C1638', cta: '#B9A4FF', cta2: '#F472B6', nav: '#141030' },
  },
  material: {
    ar: 'مادي', en: 'Material You', icon: '◻', lazy: true,
    blurbAr: 'أسطح لونية وزوايا مريحة على طريقة Material.',
    blurbEn: 'Tonal surfaces and comfortable Material You rounds.',
    light: { bg: '#F7F2FA', elev: '#FFFBFF', ink: '#1D1B20', line: '#CAC4D0', chip: '#E8DEF8', cta: '#6750A4', cta2: '#7F67BE', nav: '#FFFBFF' },
    dark: { bg: '#141218', elev: '#211F26', ink: '#E6E1E8', line: '#49454E', chip: '#4A4458', cta: '#D0BCFF', cta2: '#E8DEF8', nav: '#211F26' },
  },
  paper: {
    ar: 'ورق', en: 'Paper', icon: '📄', lazy: true,
    blurbAr: 'ورق دافئ، حبر، وأزرار كأنها مختومة.',
    blurbEn: 'Warm paper, ink typography and stamped buttons.',
    light: { bg: '#F3EAD7', elev: '#FAF4E6', ink: '#1A1510', line: '#D7C8A8', chip: '#EFE4C8', cta: '#6A3F16', cta2: '#8B5A2B', nav: '#FAF4E6' },
    dark: { bg: '#1C1812', elev: '#2A241B', ink: '#F3EAD7', line: '#463C2C', chip: '#3A3226', cta: '#E0B56A', cta2: '#C0843C', nav: '#2A241B' },
  },
};

export const SKIN_TO_DESIGN: Record<SkinId, DesignId> = {
  dark: 'obsidian', sand: 'classic', white: 'classic', mint: 'classic', rose: 'classic',
  navy: 'classic', oled: 'classic', nile: 'classic',
};

/** #30 «وضع كبار السن»: bigger text, bigger tap targets, no motion, simpler home. Applied by public/appearance.js. */
export const BIG_KEY = 'safqa.big';
export function readBig(): boolean { try { return window.localStorage.getItem(BIG_KEY) === '1'; } catch { return false; } }
export function setBig(on: boolean) {
  try { window.localStorage.setItem(BIG_KEY, on ? '1' : '0'); } catch {}
  if (on) document.documentElement.dataset.big = '1'; else delete document.documentElement.dataset.big;
  window.dispatchEvent(new Event('safqa:big'));
}

export const FONT_IDS = Object.keys(FONTS) as FontId[];
export const SKIN_IDS = Object.keys(SKINS) as SkinId[];
export const DESIGN_IDS = Object.keys(DESIGNS) as DesignId[];

export const PREVIEW = 'Aa أفضل سعر 6,500 ج.م';

export function isFontId(v: string | null | undefined): v is FontId { return !!v && v in FONTS; }
export function isSkinId(v: string | null | undefined): v is SkinId { return !!v && v in SKINS; }
export function isDesignId(v: string | null | undefined): v is DesignId { return !!v && v in DESIGNS; }

export function readFont(): FontId {
  try { const v = window.localStorage.getItem(FONT_KEY); return isFontId(v) ? v : 'plex'; } catch { return 'plex'; }
}

export function readSkin(): SkinId {
  try {
    const v = window.localStorage.getItem(SKIN_KEY);
    if (isSkinId(v)) return v;
    return window.localStorage.getItem(THEME_KEY) === 'light' ? 'sand' : 'dark';
  } catch { return 'dark'; }
}

export function readDesign(): DesignId {
  try {
    const d = window.localStorage.getItem(DESIGN_KEY);
    if (isDesignId(d)) return d;
    const s = window.localStorage.getItem(SKIN_KEY);
    if (isSkinId(s)) return SKIN_TO_DESIGN[s];
  } catch {}
  return 'obsidian';
}

export function readMode(): Mode {
  try {
    const t = window.localStorage.getItem(THEME_KEY);
    if (t === 'light' || t === 'dark') return t;
    const s = readSkin();
    return SKINS[s].dark ? 'dark' : 'light';
  } catch { return 'dark'; }
}

export function loadFont(id: FontId) {
  const href = FONTS[id].lazy;
  if (!href || document.querySelector(`link[data-safqa-font="${id}"]`)) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = href;
  l.dataset.safqaFont = id;
  document.head.appendChild(l);
}

export function loadDesignCss(id: DesignId) {
  if (!DESIGNS[id].lazy) return;
  if (document.querySelector(`link[data-safqa-design="${id}"]`)) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = `/designs/${id}.css`;
  l.dataset.safqaDesign = id;
  document.head.appendChild(l);
}

export function applyAppearance(design: DesignId, font: FontId, mode: Mode = readMode()) {
  const root = document.documentElement;
  root.dataset.design = design;
  root.dataset.font = font;
  root.classList.toggle('dark', mode === 'dark');
  // Keep a legacy data-theme so older palette CSS (mint, navy…) still applies when it was stored.
  const skin = readSkin();
  root.dataset.theme = isSkinId(skin) && SKIN_TO_DESIGN[skin] === design ? skin : (mode === 'dark' && design === 'obsidian' ? 'dark' : design === 'classic' && mode === 'light' ? 'sand' : design);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', DESIGNS[design][mode].bg);
  loadFont(font);
  loadDesignCss(design);
}
