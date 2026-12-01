import type { DesignId } from './store';

export const DESIGN_LABELS: Record<DesignId, { ar: string; icon: string }> = {
  obsidian: { ar: 'أوبسيديان وذهب', icon: '🌙' },
  classic: { ar: 'كلاسيكي', icon: '🏜️' },
  glass: { ar: 'زجاج', icon: '🫧' },
  soft: { ar: 'ناعم', icon: '☁️' },
  minimal: { ar: 'بسيط', icon: '◻' },
  neon: { ar: 'نيون', icon: '⚡' },
  pharaonic: { ar: 'فرعوني', icon: '𓂀' },
  andalusian: { ar: 'أندلسي', icon: '✦' },
  aurora: { ar: 'شفق', icon: '🌌' },
  material: { ar: 'مادي', icon: '▣' },
  paper: { ar: 'ورق', icon: '📄' },
};

export const DESIGN_IDS = Object.keys(DESIGN_LABELS) as DesignId[];

type Surface = { bg: string; card: string; ink: string; muted: string; line: string; chip: string; primary: string; palm: string; clay: string; onPrimary: string; tile: string; ctaFrom: string; ctaTo: string; ctaInk: string; ctaText: string };

export const DESIGN_COLORS: Record<Exclude<DesignId, 'obsidian'>, { light: Surface; dark: Surface }> = {
  classic: {
    light: { bg: '#F3EEE4', card: '#FFFAF3', ink: '#1C1915', muted: '#6E665B', line: '#E4D8C6', chip: '#EFE4D2', primary: '#C9840A', palm: '#0E6B52', clay: '#B8432F', onPrimary: '#1C1915', tile: '#FFFFFF', ctaFrom: '#E39A12', ctaTo: '#E4572E', ctaInk: '#1C1915', ctaText: '#874F00' },
    dark: { bg: '#12110E', card: '#1C1915', ink: '#F6F0E6', muted: '#B7AB9C', line: '#322C25', chip: '#2A251E', primary: '#F0B429', palm: '#3DBE9A', clay: '#F07167', onPrimary: '#1C1915', tile: '#F7F5F1', ctaFrom: '#F5B524', ctaTo: '#FB8A3C', ctaInk: '#1C1915', ctaText: '#F7C55A' },
  },
  glass: {
    light: { bg: '#DCE7F4', card: '#F4F8FF', ink: '#152033', muted: '#5B6B82', line: '#C5D6EE', chip: '#E8F0FA', primary: '#3B82D6', palm: '#0F9D8A', clay: '#E0567A', onPrimary: '#FFFFFF', tile: '#FFFFFF', ctaFrom: '#4F8EF0', ctaTo: '#7A5CFF', ctaInk: '#FFFFFF', ctaText: '#2151A0' },
    dark: { bg: '#0B1220', card: '#152038', ink: '#E8EEF8', muted: '#93A4C2', line: '#2A3C5C', chip: '#1A2740', primary: '#7EB0FF', palm: '#3DBE9A', clay: '#F07167', onPrimary: '#0B1220', tile: '#1A2740', ctaFrom: '#7EB0FF', ctaTo: '#B59CFF', ctaInk: '#0B1220', ctaText: '#C5D9FF' },
  },
  soft: {
    light: { bg: '#E6E2F0', card: '#E6E2F0', ink: '#2C2740', muted: '#6E6788', line: '#D4CEE4', chip: '#DED9EC', primary: '#7B6CFF', palm: '#2FA98C', clay: '#D15B7A', onPrimary: '#FFFFFF', tile: '#EFEAF8', ctaFrom: '#7B6CFF', ctaTo: '#5A4AE0', ctaInk: '#FFFFFF', ctaText: '#4A3DB8' },
    dark: { bg: '#1C1A24', card: '#1C1A24', ink: '#EFEAF8', muted: '#9A94B0', line: '#2A2634', chip: '#262230', primary: '#A99CFF', palm: '#3DBE9A', clay: '#F07167', onPrimary: '#1C1A24', tile: '#262230', ctaFrom: '#A99CFF', ctaTo: '#7B6CFF', ctaInk: '#1C1A24', ctaText: '#CDC6FF' },
  },
  minimal: {
    light: { bg: '#F5F5F7', card: '#FFFFFF', ink: '#1D1D1F', muted: '#6E6E73', line: '#D2D2D7', chip: '#F5F5F7', primary: '#0071E3', palm: '#28CD41', clay: '#FF3B30', onPrimary: '#FFFFFF', tile: '#FFFFFF', ctaFrom: '#0071E3', ctaTo: '#147CE5', ctaInk: '#FFFFFF', ctaText: '#0071E3' },
    dark: { bg: '#000000', card: '#1C1C1E', ink: '#F5F5F7', muted: '#A1A1A6', line: '#38383A', chip: '#2C2C2E', primary: '#0A84FF', palm: '#30D158', clay: '#FF453A', onPrimary: '#FFFFFF', tile: '#1C1C1E', ctaFrom: '#0A84FF', ctaTo: '#409CFF', ctaInk: '#FFFFFF', ctaText: '#0A84FF' },
  },
  neon: {
    light: { bg: '#F3F4FB', card: '#FFFFFF', ink: '#12121C', muted: '#5A5A78', line: '#C9C9E6', chip: '#ECECFF', primary: '#7C3AED', palm: '#0891B2', clay: '#DB2777', onPrimary: '#FFFFFF', tile: '#FFFFFF', ctaFrom: '#7C3AED', ctaTo: '#06B6D4', ctaInk: '#FFFFFF', ctaText: '#6D28D9' },
    dark: { bg: '#07080D', card: '#0E1018', ink: '#E8FBFF', muted: '#7F9AA8', line: '#1C3140', chip: '#121826', primary: '#22F0FF', palm: '#22F0FF', clay: '#FF2BD6', onPrimary: '#07080D', tile: '#0E1018', ctaFrom: '#22F0FF', ctaTo: '#FF2BD6', ctaInk: '#07080D', ctaText: '#22F0FF' },
  },
  pharaonic: {
    light: { bg: '#E9D7B0', card: '#F6E8C6', ink: '#2A1C0B', muted: '#7A5A2B', line: '#C9A56A', chip: '#EFD9A4', primary: '#C9A227', palm: '#1D6A4F', clay: '#9C2F1A', onPrimary: '#2A1C0B', tile: '#FFF8E6', ctaFrom: '#D4B04A', ctaTo: '#8A5A14', ctaInk: '#2A1C0B', ctaText: '#8A5A14' },
    dark: { bg: '#0B1C3A', card: '#14284C', ink: '#F3E6C4', muted: '#B7A47A', line: '#2E4A7A', chip: '#1A3260', primary: '#E0C56A', palm: '#3DBE9A', clay: '#F07167', onPrimary: '#0B1C3A', tile: '#F3E6C4', ctaFrom: '#E0C56A', ctaTo: '#C9A227', ctaInk: '#0B1C3A', ctaText: '#E0C56A' },
  },
  andalusian: {
    light: { bg: '#F4EAD6', card: '#FBF6EA', ink: '#1C2A24', muted: '#5D6B62', line: '#C9B896', chip: '#ECE1C8', primary: '#0F6B5C', palm: '#0F6B5C', clay: '#9F1239', onPrimary: '#FFFFFF', tile: '#FFFDF7', ctaFrom: '#0F6B5C', ctaTo: '#147E6C', ctaInk: '#FFFFFF', ctaText: '#0B4F44' },
    dark: { bg: '#0E2A28', card: '#163835', ink: '#F4EAD6', muted: '#B7C7BF', line: '#2C5550', chip: '#1A403C', primary: '#3DBE9A', palm: '#3DBE9A', clay: '#E8B86D', onPrimary: '#0E2A28', tile: '#F4EAD6', ctaFrom: '#3DBE9A', ctaTo: '#E8B86D', ctaInk: '#0E2A28', ctaText: '#9BE4CD' },
  },
  aurora: {
    light: { bg: '#ECF0FF', card: '#FFFFFF', ink: '#1B1640', muted: '#5B5680', line: '#C9C0F0', chip: '#F0ECFF', primary: '#7C5CFF', palm: '#14B8A6', clay: '#F43F8C', onPrimary: '#FFFFFF', tile: '#FFFFFF', ctaFrom: '#7C5CFF', ctaTo: '#F43F8C', ctaInk: '#FFFFFF', ctaText: '#5B3FD6' },
    dark: { bg: '#0B0720', card: '#141030', ink: '#F0ECFF', muted: '#B3A8D8', line: '#3A2E70', chip: '#1C1638', primary: '#B9A4FF', palm: '#5EEAD4', clay: '#F472B6', onPrimary: '#0B0720', tile: '#1C1638', ctaFrom: '#B9A4FF', ctaTo: '#F472B6', ctaInk: '#0B0720', ctaText: '#D6CBFF' },
  },
  material: {
    light: { bg: '#F7F2FA', card: '#FFFBFF', ink: '#1D1B20', muted: '#605D64', line: '#CAC4D0', chip: '#E8DEF8', primary: '#6750A4', palm: '#386A20', clay: '#BA1A1A', onPrimary: '#FFFFFF', tile: '#FFFFFF', ctaFrom: '#6750A4', ctaTo: '#7F67BE', ctaInk: '#FFFFFF', ctaText: '#4A3B78' },
    dark: { bg: '#141218', card: '#211F26', ink: '#E6E1E8', muted: '#CAC4D0', line: '#49454E', chip: '#4A4458', primary: '#D0BCFF', palm: '#7DDA7A', clay: '#FFB4AB', onPrimary: '#381E72', tile: '#2B2930', ctaFrom: '#D0BCFF', ctaTo: '#E8DEF8', ctaInk: '#381E72', ctaText: '#D0BCFF' },
  },
  paper: {
    light: { bg: '#F3EAD7', card: '#FAF4E6', ink: '#1A1510', muted: '#6A5C4A', line: '#D7C8A8', chip: '#EFE4C8', primary: '#8B5A2B', palm: '#3D6B4F', clay: '#8C2F1F', onPrimary: '#FFFAF0', tile: '#FFFAF0', ctaFrom: '#6A3F16', ctaTo: '#8B5A2B', ctaInk: '#FFFAF0', ctaText: '#6A3F16' },
    dark: { bg: '#1C1812', card: '#2A241B', ink: '#F3EAD7', muted: '#B7A890', line: '#463C2C', chip: '#3A3226', primary: '#E0B56A', palm: '#3D6B4F', clay: '#E0B56A', onPrimary: '#1C1812', tile: '#F3EAD7', ctaFrom: '#E0B56A', ctaTo: '#C0843C', ctaInk: '#1C1812', ctaText: '#E0B56A' },
  },
};
