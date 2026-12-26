// Safqa Hub themes + design systems + fonts — classic script in <head> so the saved look applies before first paint (no inline script: CSP).
(function (w) {
  var KEY = 'hub.theme';
  var FONT_KEY = 'hub.font';
  var DESIGN_KEY = 'hub.design';
  var DESIGNS = [
    { id: 'obsidian', label: 'أوبسيديان وذهب', icon: '🌙', color: '#0A0907', lazy: false },
    { id: 'classic', label: 'كلاسيكي', icon: '🏜️', color: '#F3EEE4', lazy: true },
    { id: 'glass', label: 'زجاج', icon: '🫧', color: '#0B1220', lazy: true },
    { id: 'soft', label: 'ناعم', icon: '☁️', color: '#E6E2F0', lazy: true },
    { id: 'minimal', label: 'بسيط', icon: '◻', color: '#F5F5F7', lazy: true },
    { id: 'neon', label: 'نيون', icon: '⚡', color: '#07080D', lazy: true },
    { id: 'pharaonic', label: 'فرعوني', icon: '𓂀', color: '#0B1C3A', lazy: true },
    { id: 'andalusian', label: 'أندلسي', icon: '✦', color: '#0E2A28', lazy: true },
    { id: 'aurora', label: 'شفق', icon: '🌌', color: '#0B0720', lazy: true },
    { id: 'material', label: 'مادي', icon: '▣', color: '#141218', lazy: true },
    { id: 'paper', label: 'ورق', icon: '📄', color: '#F3EAD7', lazy: true }
  ];
  var THEMES = [
    { id: 'dark', label: 'ليلي', icon: '🌙', color: '#0A0907', dark: true },
    { id: 'light', label: 'نهاري', icon: '☀️', color: '#F3EEE4', dark: false }
  ];
  var FONTS = [
    { id: 'plex', label: 'خط صفقة (IBM Plex Sans Arabic)', family: '"IBM Plex Sans Arabic", "Segoe UI", Tahoma, sans-serif' },
    { id: 'cairo', label: 'القاهرة (Cairo)', family: '"Cairo", "Segoe UI", Tahoma, sans-serif', lazy: '/fonts/cairo.css' },
    { id: 'tajawal', label: 'تجوّال (Tajawal)', family: '"Tajawal", "Segoe UI", Tahoma, sans-serif', lazy: '/fonts/tajawal.css' },
    { id: 'kufi', label: 'كوفي (Noto Kufi Arabic)', family: '"Noto Kufi Arabic", "Segoe UI", Tahoma, sans-serif', lazy: '/fonts/kufi.css' },
    { id: 'readex', label: 'ريدكس (Readex Pro)', family: '"Readex Pro", "Segoe UI", Tahoma, sans-serif', lazy: '/fonts/readex.css' },
    { id: 'system', label: 'الافتراضي للنظام', family: 'system-ui, "Segoe UI", Tahoma, sans-serif' }
  ];
  var loaded = { plex: 1, system: 1 };
  var loadedDesign = {};
  var OLD = { dark: 'obsidian', light: 'classic', white: 'classic', navy: 'classic' };
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function getMode() {
    var id = document.documentElement.classList.contains('dark') ? 'dark' : (lsGet(KEY) || 'dark');
    if (id === 'white' || id === 'light') return THEMES[1];
    return THEMES[0];
  }
  function getDesign() {
    var id = document.documentElement.dataset.design || lsGet(DESIGN_KEY) || OLD[lsGet(KEY)] || 'obsidian';
    return DESIGNS.find(function (t) { return t.id === id; }) || DESIGNS[0];
  }
  function getFont() {
    var id = document.documentElement.dataset.font || lsGet(FONT_KEY);
    return FONTS.find(function (f) { return f.id === id; }) || FONTS[0];
  }
  function loadFont(f) {
    if (!f || loaded[f.id] || !f.lazy) return;
    loaded[f.id] = 1;
    var l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = f.lazy;
    document.head.appendChild(l);
  }
  function loadDesign(d) {
    if (!d || !d.lazy || loadedDesign[d.id]) return;
    loadedDesign[d.id] = 1;
    var l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = '/designs/' + d.id + '.css';
    l.setAttribute('data-safqa-design', d.id);
    document.head.appendChild(l);
  }
  function apply(t, f, d) {
    d = d || getDesign();
    t = t || getMode();
    f = f || getFont();
    var root = document.documentElement;
    root.dataset.design = d.id;
    root.dataset.theme = t.id;
    root.dataset.font = f.id;
    root.classList.toggle('dark', !!t.dark);
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', d.color);
    loadFont(f);
    loadDesign(d);
  }
  function set(id) {
    // legacy: old theme ids still toggle light/dark or map to a design
    if (id === 'light' || id === 'white') { return setMode('light'); }
    if (id === 'dark' || id === 'navy') { return setMode('dark'); }
    return setDesign(id);
  }
  function setMode(id) {
    var t = THEMES.find(function (x) { return x.id === id; }) || THEMES[0];
    try { localStorage.setItem(KEY, t.id); } catch (e) {}
    apply(t, getFont(), getDesign());
    return t;
  }
  function setDesign(id) {
    var d = DESIGNS.find(function (x) { return x.id === id; }) || DESIGNS[0];
    try { localStorage.setItem(DESIGN_KEY, d.id); } catch (e) {}
    apply(getMode(), getFont(), d);
    return d;
  }
  function setFont(id) {
    var f = FONTS.find(function (x) { return x.id === id; }) || FONTS[0];
    try { localStorage.setItem(FONT_KEY, f.id); } catch (e) {}
    apply(getMode(), f, getDesign());
    return f;
  }
  function cycle() {
    var i = DESIGNS.findIndex(function (x) { return x.id === getDesign().id; });
    return setDesign(DESIGNS[(i + 1) % DESIGNS.length].id);
  }
  var q = null;
  try { q = new URLSearchParams(location.search).get('theme'); } catch (e) {}
  if (q && DESIGNS.find(function (t) { return t.id === q; })) apply(getMode(), getFont(), DESIGNS.find(function (t) { return t.id === q; }));
  else if (q && THEMES.find(function (t) { return t.id === q; })) apply(THEMES.find(function (t) { return t.id === q; }), getFont(), getDesign());
  else {
    var savedMode = null, savedDesign = null;
    try { savedMode = localStorage.getItem(KEY); savedDesign = localStorage.getItem(DESIGN_KEY); } catch (e) {}
    var mode = THEMES.find(function (t) { return t.id === savedMode; }) || (savedMode === 'white' ? THEMES[1] : THEMES[0]);
    var des = DESIGNS.find(function (t) { return t.id === savedDesign; }) || DESIGNS.find(function (t) { return t.id === OLD[savedMode]; }) || DESIGNS[0];
    apply(mode, getFont(), des);
  }
  w.SafqaTheme = { KEY: KEY, FONT_KEY: FONT_KEY, DESIGN_KEY: DESIGN_KEY, THEMES: THEMES, DESIGNS: DESIGNS, FONTS: FONTS, get: getMode, getDesign: getDesign, getFont: getFont, set: set, setMode: setMode, setDesign: setDesign, setFont: setFont, cycle: cycle, apply: apply };
})(window);

// App mode: the Hub inside the Safqa Hub Android app (Trusted Web Activity) or an installed PWA. The app adds
// ?app=android to its launch URL; a TWA also sends an android-app:// referrer. Marks <html data-app> for CSS and
// strips the tag from the address.
(function () {
  try {
    var K = 'hub.inApp';
    var w0 = window;
    var u = new URL(location.href);
    var mode = null;
    var nativeApp = !!(w0.Capacitor && w0.Capacitor.isNativePlatform && w0.Capacitor.isNativePlatform());
    if (nativeApp) document.documentElement.setAttribute('data-native', '1');
    if (nativeApp || u.searchParams.get('app') === 'android' || document.referrer.indexOf('android-app://app.safqa.') === 0) {
      mode = 'android';
      try { localStorage.setItem(K, 'android'); } catch (e) { /* storage blocked */ }
      if (u.searchParams.has('app')) { u.searchParams.delete('app'); history.replaceState(history.state, '', u.pathname + u.search + u.hash); }
    } else if (matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches) {
      var s = null; try { s = localStorage.getItem(K); } catch (e) { /* storage blocked */ }
      mode = s === 'android' ? 'android' : 'pwa';
    }
    if (mode) document.documentElement.setAttribute('data-app', mode);
  } catch (e) { /* never block boot */ }
})();
