// Admin PWA: cache the shell only. API data is never cached (it is private).
const CACHE = 'safqa-hub-v15';
const SHELL = ['/', '/index.html', '/theme.js', '/tokens.css', '/app.js', '/hub.js', '/asmr.js', '/owner.js', '/brain.js', '/systems.js', '/connections.js', '/connections.css', '/org.js?v=2', '/org.css?v=2', '/trust.js', '/trust.css', '/community.js', '/community.css', '/e2e.js', '/security.js', '/styles.css', '/appearance.css', '/cmd.css?v=2', '/ds.css?v=1', '/cmd.js?v=2', '/fonts.css', '/manifest.webmanifest', '/icons/admin-192.png', '/instapay-qr.jpg', '/fonts/ibm-plex-sans-arabic/ibm-plex-sans-arabic-400.woff2', '/fonts/ibm-plex-sans-arabic/ibm-plex-sans-arabic-700.woff2'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))); self.clients.claim(); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin || e.request.method !== 'GET') return;
  // Network first, but never let a slow/hung network freeze the shell: after 2.5 s serve the cached copy (and keep updating it).
  const net = fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); } return r; });
  const cached = () => caches.match(e.request).then((r) => r || (e.request.mode === 'navigate' ? caches.match('/index.html') : undefined));
  e.respondWith(Promise.race([net.catch(() => cached().then((r) => r || Promise.reject())), new Promise((res) => setTimeout(() => cached().then((r) => r && res(r)), 2500))]).catch(() => cached().then((r) => r || net)));
});
