// Admin PWA: cache the shell only. API data is never cached (it is private).
const CACHE = 'safqa-hub-v9';
const SHELL = ['/', '/index.html', '/theme.js', '/tokens.css', '/app.js', '/hub.js', '/asmr.js', '/owner.js', '/brain.js', '/systems.js', '/connections.js', '/connections.css', '/security.js', '/styles.css', '/appearance.css', '/fonts.css', '/manifest.webmanifest', '/icons/admin-192.png', '/instapay-qr.jpg', '/fonts/ibm-plex-sans-arabic/ibm-plex-sans-arabic-400.woff2', '/fonts/ibm-plex-sans-arabic/ibm-plex-sans-arabic-700.woff2'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))); self.clients.claim(); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin || e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request).then((r) => r || caches.match('/index.html'))));
});
