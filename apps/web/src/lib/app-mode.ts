// "App mode": the same live site, tailored when it runs inside the Safqa Android app (a Trusted Web Activity, i.e.
// Chrome full screen) or as an installed PWA. Detected from ?app=android (the app adds it to every launch URL), the
// android-app:// referrer a TWA sends, or display-mode standalone/fullscreen; remembered for the session-less later
// navigations. Written to <html data-app="android|pwa"> so CSS can target it, and the ?app= tag is removed from the
// address so canonical URLs, shares and analytics stay clean. Must run before anything reads the location.
export type AppMode = 'android' | 'pwa' | null;
const KEY = 'safqa.inApp.v1';

/** The Safqa Android app (Capacitor, apps/native): the web build is bundled in the APK and window.Capacitor is injected at document start. */
export const isNativeApp: boolean =
  typeof window !== 'undefined' &&
  Boolean((window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.());

function detect(): AppMode {
  try {
    if (isNativeApp) return 'android';
    const u = new URL(window.location.href);
    const tag = u.searchParams.get('app');
    if (tag === 'android') {
      try {
        localStorage.setItem(KEY, 'android');
      } catch {
        /* storage blocked */
      }
      u.searchParams.delete('app');
      window.history.replaceState(
        window.history.state,
        '',
        `${u.pathname}${u.search}${u.hash}`,
      );
      return 'android';
    }
    if (document.referrer.startsWith('android-app://app.safqa.')) {
      try {
        localStorage.setItem(KEY, 'android');
      } catch {
        /* storage blocked */
      }
      return 'android';
    }
    const standalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      window.matchMedia?.('(display-mode: fullscreen)').matches ||
      (navigator as unknown as { standalone?: boolean }).standalone === true;
    if (standalone) {
      // a TWA also reports standalone; the stored tag tells the Android app apart from an installed PWA
      let stored: string | null = null;
      try {
        stored = localStorage.getItem(KEY);
      } catch {
        /* storage blocked */
      }
      return stored === 'android' ? 'android' : 'pwa';
    }
  } catch {
    /* never block boot */
  }
  return null;
}

export const appMode: AppMode = typeof window === 'undefined' ? null : detect();
export const inApp = appMode !== null;
if (typeof document !== 'undefined' && appMode)
  document.documentElement.dataset.app = appMode;
if (typeof document !== 'undefined' && isNativeApp)
  document.documentElement.dataset.native = '1';
