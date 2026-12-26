// Admin PWA: cache the shell only. API data is never cached (it is private).
const CACHE = 'safqa-hub-v46';
const SHELL = ['/', '/theme.js', '/tokens.css', '/safe-dom.js', '/app.js', '/hub.js', '/asmr.js', '/owner.js', '/brain.js', '/opsteam.js?v=1', '/systems.js', '/connections.js?v=1', '/hub-sync-client.js?v=1', '/gate-center.js?v=2', '/unified-centers.js?v=1', '/unified-hub.css?v=1', '/connections.css?v=1', '/governance.js?v=1', '/governance.css?v=1', '/nexus.js?v=1', '/nexus.css?v=2', '/fx.js?v=1', '/fx.css?v=1', '/whatsnew.js?v=1', '/whatsnew.css?v=1', '/native-shell.js', '/org.js?v=8', '/org.css?v=5', '/agent-room.js?v=2', '/agent-room.css?v=1', '/boot-watchdog.js', '/offline-ai.js?v=1', '/ai/worker.js', '/trust.js', '/trust.css', '/community.js', '/news.js?v=1', '/news.css?v=1', '/new-badge.css?v=1', '/community.css', '/e2e.js', '/security.js', '/styles.css', '/appearance.css', '/cmd.css?v=2', '/ds.css?v=1', '/cmd.js?v=2', '/fonts.css', '/manifest.webmanifest', '/icons/admin-192.png', '/instapay-qr.jpg', '/fonts/ibm-plex-sans-arabic/ibm-plex-sans-arabic-400.woff2', '/fonts/ibm-plex-sans-arabic/ibm-plex-sans-arabic-700.woff2'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && !k.startsWith('safqa-hub-ai') && k !== 'transformers-cache').map((k) => caches.delete(k))))); self.clients.claim(); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin || e.request.method !== 'GET') return;
  // Offline-AI runtime (≈31 MB wasm): cache-first in its own long-lived cache so it works with no internet after the first load.
  if (u.pathname.startsWith('/ai/vendor/')) { e.respondWith(caches.open('safqa-hub-ai-v1').then(async (c) => { const hit = await c.match(e.request); if (hit) return hit; const r = await fetch(e.request); if (r.ok) c.put(e.request, r.clone()); return r; })); return; }
  // Code (JS/CSS) is NETWORK-ONLY while online; the cache is used only when the
  // network actually fails (offline). The old 2.5 s race served a cached module
  // from an older deploy next to fresh ones on slow mobile networks — a version
  // skew that broke the module graph («الـHub مش شغال», 2026-12-09).
  const isCode = /\.(m?js|css)$/.test(u.pathname);
  const net = fetch(e.request).then((r) => { if (r.ok && !r.redirected) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); } return r; });
  const cached = () => caches.match(e.request).then((r) => r || (e.request.mode === 'navigate' ? caches.match('/') : undefined));
  if (isCode) { e.respondWith(net.catch(() => cached().then((r) => r || Promise.reject(new Error('offline'))))); return; }
  // Pages/images: network first; after 4 s (hung network) fall back to the cached copy.
  e.respondWith(Promise.race([net.catch(() => cached().then((r) => r || Promise.reject())), new Promise((res) => setTimeout(() => cached().then((r) => r && res(r)), 4000))]).catch(() => cached().then((r) => r || net)));
});
