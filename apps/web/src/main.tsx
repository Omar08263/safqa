import './lib/trusted-types'; // first: Trusted Types default policy before any DOM sink
import './lib/admin-bounce';
import { installSentry } from './lib/sentry';
installSentry();
// A tab opened before a deploy asks for chunks that no longer exist: reload once to get the new build (not a blank page).
window.addEventListener('vite:preloadError', (e) => {
  try { const k = 'safqa:chunk-reload'; const last = Number(sessionStorage.getItem(k) || 0); if (Date.now() - last < 60_000) return; sessionStorage.setItem(k, String(Date.now())); e.preventDefault(); location.reload(); } catch { /* storage blocked */ }
});
import './lib/clean-url';
import { isNativeApp } from './lib/app-mode';
import './lib/device';
import { startEarlyProduct } from './lib/early';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ToastProvider } from './fx/fx';
import {
  captureGoogleRedirectFromLocation,
  completeGoogleRedirectLogin,
  getNativeDeepLinkHandoff,
} from './lib/google-oauth';
import { Gate } from './gate/Gate';
import { PrefsProvider } from './lib/prefs';
import { SessionProvider } from './lib/session';
import './styles.css';
import './styles-v5.css';
import './styles-fx.css';
import './design/ds.css';
import './styles-app.css';
import './styles-3d.css';
import { installPremiumFx } from './fx/premium';
import { installRemote } from './lib/remote';
import { installTapSounds } from './lib/sound';

startEarlyProduct(window.location.pathname);

// If Chrome Custom Tabs finished Google Sign-In for the Android app, bounce straight back into the app.
const nativeDeepLink = getNativeDeepLinkHandoff();
if (nativeDeepLink) {
  const rootEl = document.getElementById('root');
  if (rootEl) {
    rootEl.textContent = '';
    const box = document.createElement('div');
    box.style.cssText = 'min-height:100svh;display:grid;place-items:center;padding:24px;text-align:center;background:#0a0908;color:#f4ead2;font-family:system-ui,sans-serif';
    const card = document.createElement('div');
    card.style.cssText = 'max-width:360px;padding:28px 22px;border-radius:24px;background:#17140f;border:1px solid rgba(230,186,86,.35)';
    const h = document.createElement('h1');
    h.textContent = 'جاري العودة لتطبيق صفقة…';
    h.style.cssText = 'margin:0 0 10px;font-size:20px;font-weight:700';
    const p = document.createElement('p');
    p.textContent = 'تم التحقق من حساب جوجل بنجاح. لو التطبيق مفتحش تلقائياً، اضغط الزرار تحت.';
    p.style.cssText = 'margin:0 0 20px;font-size:14px;line-height:1.6;color:#cdbf9f';
    const a = document.createElement('a');
    a.href = nativeDeepLink;
    a.textContent = 'العودة إلى تطبيق صفقة';
    a.style.cssText = 'display:inline-block;padding:13px 26px;border-radius:999px;background:#e6ba56;color:#1b1406;font-weight:700;text-decoration:none;font-size:15px';
    card.append(h, p, a);
    box.appendChild(card);
    rootEl.appendChild(box);
  }
  window.location.replace(nativeDeepLink);
  // Halt boot so demo snapshot, router, Sentry, and React don't initialize during deep-link handoff.
  await new Promise(() => {});
}

// Must run before the router is created: Google returns /auth/callback#id_token=...
captureGoogleRedirectFromLocation();

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } },
});

const root = document.getElementById('root');
if (!root) throw new Error('root missing');

// Download the router + pages in parallel with the price snapshot (was sequential).
const routerModule = import('./router');
/** Where to land once the router exists (Google sign-in result). */
let afterBoot: string | null = null;

if (import.meta.env.VITE_DEMO_MODE === 'static') {
  // Parallelize independent boot imports so initial paint is not serialized.
  const [{ installDemoApi }, { installEdgeBridge }, { syncServerTier }, hasOauthPending] = await Promise.all([
    import('./lib/demo-api'),
    import('./lib/edge'),
    import('./lib/tiers'),
    Promise.resolve((() => {
      try { return Boolean(sessionStorage.getItem('safqa.google.oauth.pending')); } catch { return false; }
    })()),
  ]);
  await installDemoApi(`${import.meta.env.BASE_URL}demo/snapshot.json`);
  // Real backend (Cloudflare) for accounts, sync, chat, payments; demo stays as the offline fallback.
  installEdgeBridge();
  // The member's tier (limits, perks, flair) comes from the server; cached for offline.
  void syncServerTier();
  if (hasOauthPending) {
    const google = await completeGoogleRedirectLogin();
    if (google?.ok) afterBoot = '/dashboard';
    else if (google && !google.ok) afterBoot = '/login';
  } else if (window.location.pathname === '/auth/callback') {
    afterBoot = '/login';
  }
}
// v5: remote config + telemetry (Safqa Hub), a voice for every tap, premium motion.
installRemote();
void import('./lib/rum').then((m) => m.installRum()); // Wave 2: sampled real-user Core Web Vitals
installTapSounds();
installPremiumFx();
void import('./fx/ambient').then((m) => m.installAmbient());
// 6.4: card depth (3D tilt + gold glint) for every card on the site — one delegated listener, after idle.
void import('./fx3d/tilt').then((m) => {
  const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void }).requestIdleCallback;
  if (ric) ric(m.installTilt, { timeout: 2500 });
  else setTimeout(m.installTilt, 2000);
});
// TanStack's View Transition rejects with AbortError when a second navigation starts mid-transition (redirect routes): harmless, not a page error.
window.addEventListener('unhandledrejection', (e) => { const r = e.reason as { name?: string; message?: string } | undefined; if (r?.name === 'AbortError' && /transition/i.test(r.message || '')) e.preventDefault(); });
const { router } = await routerModule;
if (afterBoot) router.history.replace(afterBoot);

// Invite links: remember who invited this browser (local only).
const ref = new URLSearchParams(window.location.search).get('ref');
if (ref) {
  const key = 'safqa.referral.v1';
  // 2026-12-07 (whole-site sweep, P1): a corrupt value in this key + ?ref=
  // threw at boot and the whole app never mounted (blank page).
  let current: { code?: string; referredBy?: string } = {};
  try { current = JSON.parse(window.localStorage.getItem(key) ?? '{}'); } catch { current = {}; }
  if (current.code !== ref && !current.referredBy) {
    try {
      window.localStorage.setItem(key, JSON.stringify({ ...current, referredBy: ref }));
    } catch { /* storage blocked or full */ }
  }
}

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <PrefsProvider>
        <SessionProvider>
          <ToastProvider>
            <Gate><RouterProvider router={router} /></Gate>
          </ToastProvider>
        </SessionProvider>
      </PrefsProvider>
    </QueryClientProvider>
  </StrictMode>,
);

// Android app: pull-to-refresh re-fetches what is on screen (native-shell.js); no service worker / stale-bundle
// check there: the web build is bundled in the APK and updates with the app.
if (isNativeApp) {
  const w = window as unknown as { SafqaNative?: { refresh?: () => Promise<unknown> } };
  w.SafqaNative = w.SafqaNative ?? {};
  w.SafqaNative.refresh = () => queryClient.refetchQueries({ type: 'active' });
}

if (import.meta.env.PROD && 'serviceWorker' in navigator && !isNativeApp) {
  // Defer service worker registration until after load + idle so it never competes with LCP.
  const registerSw = () => {
    void navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then((r) => r.update()).catch(() => undefined);
  };
  const scheduleSw = () => setTimeout(registerSw, 5000);
  if (document.readyState === 'complete') scheduleSw();
  else window.addEventListener('load', scheduleSw, { once: true });
  // Stale-tab guard: a tablet tab left open keeps running yesterday's bundle. When the tab comes back
  // (or every 10 min) compare our entry bundle with the live one and reload once if a new build shipped.
  const mine = [...document.scripts].map((s) => s.src).find((s) => /\/assets\/index-[^/]+\.js$/.test(s));
  const check = async () => {
    if (!mine || !navigator.onLine) return;
    try {
      const html = await (await fetch(`/?v=${Date.now()}`, { cache: 'no-store' })).text();
      const live = html.match(/\/assets\/index-[^"']+\.js/)?.[0];
      if (live && !mine.endsWith(live) && sessionStorage.getItem('safqa.reloadedFor') !== live) { sessionStorage.setItem('safqa.reloadedFor', live); location.reload(); }
    } catch {}
  };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void check(); });
  setInterval(() => void check(), 600_000);
  setTimeout(() => void check(), 60_000);
}
