import { Locale, MessageKey, translate } from '@safqa/shared';
import { createContext, ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import { persistDesign } from './design-sync';
import {
  applyAppearance, DESIGN_KEY, FONTS, FONT_KEY, isDesignId, isFontId, isSkinId,
  readDesign, readFont, readMode, readSkin, SKIN_KEY, SKINS, THEME_KEY,
  type DesignId, type FontId, type Mode, type SkinId,
} from './skins';

interface Prefs {
  locale: Locale;
  theme: Mode;
  skin: SkinId;
  design: DesignId;
  font: FontId;
  setLocale: (locale: Locale) => void;
  toggleTheme: () => void;
  setTheme: (theme: Mode) => void;
  setSkin: (skin: SkinId) => void;
  setDesign: (design: DesignId) => void;
  setFont: (font: FontId) => void;
  t: (key: MessageKey) => string;
}

const PrefsContext = createContext<Prefs | null>(null);

export function PrefsProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() =>
    window.localStorage.getItem('safqa.locale') === 'en' ? 'en' : 'ar',
  );
  const [skin, setSkinState] = useState<SkinId>(readSkin);
  const [design, setDesignState] = useState<DesignId>(readDesign);
  const [font, setFontState] = useState<FontId>(readFont);
  const [theme, setThemeState] = useState<Mode>(readMode);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr';
    window.localStorage.setItem('safqa.locale', locale);
  }, [locale]);

  useEffect(() => {
    applyAppearance(design, font, theme);
    try {
      window.localStorage.setItem(DESIGN_KEY, design);
      window.localStorage.setItem(SKIN_KEY, skin);
      window.localStorage.setItem(THEME_KEY, theme);
      window.localStorage.setItem(FONT_KEY, font);
    } catch {}
  }, [design, font, theme, skin]);

  const setSkin = (id: SkinId) => {
    const next = isSkinId(id) ? id : 'dark';
    setSkinState(next);
    setThemeState(SKINS[next].dark ? 'dark' : 'light');
    setDesignState(next === 'dark' ? 'obsidian' : 'classic');
  };
  const setDesign = (id: DesignId) => {
    const next = isDesignId(id) ? id : 'obsidian';
    setDesignState(next);
    persistDesign(next, theme);
  };
  const setFont = (id: FontId) => {
    if (!isFontId(id)) id = 'plex';
    const href = FONTS[id].lazy;
    if (href && typeof window.SafqaAppearance?.loadFont === 'function') window.SafqaAppearance.loadFont(id);
    setFontState(id);
  };
  const setTheme = (next: Mode) => {
    const m = next === 'light' ? 'light' : 'dark';
    setThemeState(m);
    persistDesign(design, m);
  };

  const value = useMemo<Prefs>(
    () => ({
      locale,
      theme,
      skin,
      design,
      font,
      setLocale: setLocaleState,
      toggleTheme: () => setTheme(theme === 'dark' ? 'light' : 'dark'),
      setTheme,
      setSkin,
      setDesign,
      setFont,
      t: (key) => translate(locale, key),
    }),
    [locale, theme, skin, design, font],
  );

  return <PrefsContext.Provider value={value}>{children}</PrefsContext.Provider>;
}

export function usePrefs() {
  const value = useContext(PrefsContext);
  if (!value) throw new Error('PrefsProvider missing');
  return value;
}

declare global {
  interface Window {
    SafqaAppearance?: { loadFont: (id: string) => void; loadDesign?: (id: string) => void; setDesign?: (id: string, mode?: string) => void };
  }
}
