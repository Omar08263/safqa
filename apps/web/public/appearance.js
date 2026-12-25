// Apply the saved font + design before first paint (CSP hash-compatible bootstrap).
// Keys and ids must stay in sync with apps/web/src/lib/skins.ts.
(function (w) {
  var FONT_KEY = 'safqa.font';
  var SKIN_KEY = 'safqa.skin';
  var THEME_KEY = 'safqa.theme';
  var DESIGN_KEY = 'safqa.design';
  var FONTS = { plex: 1, cairo: 1, tajawal: 1, kufi: 1, readex: 1, system: 1 };
  var SKINS = { sand: 'light', white: 'light', mint: 'light', rose: 'light', dark: 'dark', navy: 'dark', oled: 'dark', nile: 'dark' };
  var COLORS = { sand: '#F3EEE4', white: '#FFFFFF', mint: '#EAF5EF', rose: '#FBEFF0', dark: '#0A0907', navy: '#0B1220', oled: '#000000', nile: '#071B1E' };
  var DESIGNS = { obsidian: 1, classic: 1, glass: 1, soft: 1, minimal: 1, neon: 1, pharaonic: 1, andalusian: 1, aurora: 1, material: 1, paper: 1 };
  var SKIN_TO_DESIGN = { dark: 'obsidian', sand: 'classic', white: 'classic', mint: 'classic', rose: 'classic', navy: 'classic', oled: 'classic', nile: 'classic' };
  var DESIGN_COLOR = { obsidian: '#0A0907', classic: '#F3EEE4', glass: '#0B1220', soft: '#E6E2F0', minimal: '#F5F5F7', neon: '#07080D', pharaonic: '#0B1C3A', andalusian: '#0E2A28', aurora: '#0B0720', material: '#141218', paper: '#F3EAD7' };
  var loaded = { plex: 1, system: 1 };
  var loadedDesign = {};

  function font() {
    var id = null;
    try { id = localStorage.getItem(FONT_KEY); } catch (e) {}
    return FONTS[id] ? id : 'plex';
  }
  function skin() {
    var s = null, t = null;
    try { s = localStorage.getItem(SKIN_KEY); t = localStorage.getItem(THEME_KEY); } catch (e) {}
    if (SKINS[s]) return s;
    return t === 'light' ? 'sand' : 'dark';
  }
  function design() {
    var d = null, s = null;
    try { d = localStorage.getItem(DESIGN_KEY); s = localStorage.getItem(SKIN_KEY); } catch (e) {}
    if (DESIGNS[d]) return d;
    if (SKIN_TO_DESIGN[s]) return SKIN_TO_DESIGN[s];
    return 'obsidian';
  }
  function mode() {
    var t = null;
    try { t = localStorage.getItem(THEME_KEY); } catch (e) {}
    if (t === 'light' || t === 'dark') return t;
    var s = skin();
    return SKINS[s] === 'dark' ? 'dark' : 'light';
  }
  function loadFont(id) {
    if (loaded[id]) return;
    loaded[id] = 1;
    var l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = '/fonts/' + id + '.css';
    l.setAttribute('data-safqa-font', id);
    document.head.appendChild(l);
  }
  function loadDesign(id) {
    if (!id || id === 'obsidian' || loadedDesign[id]) return;
    if (document.querySelector('link[data-safqa-design="' + id + '"]')) { loadedDesign[id] = 1; return; }
    loadedDesign[id] = 1;
    var l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = '/designs/' + id + '.css';
    l.setAttribute('data-safqa-design', id);
    document.head.appendChild(l);
  }
  function apply(nextDesign, nextFont, nextMode) {
    var d = nextDesign || design();
    var f = nextFont || font();
    var m = nextMode || mode();
    if (!DESIGNS[d]) d = 'obsidian';
    if (!FONTS[f]) f = 'plex';
    if (m !== 'light' && m !== 'dark') m = 'dark';
    var root = document.documentElement;
    var dark = m === 'dark';
    root.dataset.design = d;
    root.dataset.font = f;
    root.classList.toggle('dark', dark);
    var s = skin();
    root.dataset.theme = SKINS[s] && SKIN_TO_DESIGN[s] === d ? s : (d === 'obsidian' && dark ? 'dark' : d === 'classic' && !dark ? 'sand' : d);
    try { if (localStorage.getItem('safqa.big') === '1') root.dataset.big = '1'; else delete root.dataset.big; } catch (e) {}
    var metaColor = (d === 'obsidian' && dark) ? '#0A0907' : (DESIGN_COLOR[d] || COLORS[s] || '#c9840a');
    var el = document.querySelector('meta[name="theme-color"]');
    if (el) el.setAttribute('content', metaColor);
    loadFont(f);
    loadDesign(d);
    return { design: d, font: f, dark: dark, mode: m, skin: s };
  }
  function setFont(id) {
    if (!FONTS[id]) id = 'plex';
    try { localStorage.setItem(FONT_KEY, id); } catch (e) {}
    return apply(null, id, null);
  }
  function setSkin(id) {
    if (!SKINS[id]) id = 'dark';
    try {
      localStorage.setItem(SKIN_KEY, id);
      localStorage.setItem(THEME_KEY, SKINS[id]);
      localStorage.setItem(DESIGN_KEY, SKIN_TO_DESIGN[id] || 'obsidian');
    } catch (e) {}
    return apply(SKIN_TO_DESIGN[id] || 'obsidian', null, SKINS[id]);
  }
  function setDesign(id, nextMode) {
    if (!DESIGNS[id]) id = 'obsidian';
    var m = nextMode || mode();
    if (m !== 'light' && m !== 'dark') m = 'dark';
    try {
      localStorage.setItem(DESIGN_KEY, id);
      localStorage.setItem(THEME_KEY, m);
      if (id === 'obsidian' && m === 'dark') localStorage.setItem(SKIN_KEY, 'dark');
      else if (id === 'classic' && m === 'light') localStorage.setItem(SKIN_KEY, 'sand');
    } catch (e) {}
    return apply(id, null, m);
  }
  function setMode(m) {
    if (m !== 'light' && m !== 'dark') m = 'dark';
    try { localStorage.setItem(THEME_KEY, m); } catch (e) {}
    return apply(null, null, m);
  }
  apply();
  w.SafqaAppearance = {
    FONT_KEY: FONT_KEY, SKIN_KEY: SKIN_KEY, THEME_KEY: THEME_KEY, DESIGN_KEY: DESIGN_KEY,
    FONTS: FONTS, SKINS: SKINS, DESIGNS: DESIGNS,
    font: font, skin: skin, design: design, mode: mode,
    apply: apply, setFont: setFont, setSkin: setSkin, setDesign: setDesign, setMode: setMode, loadFont: loadFont, loadDesign: loadDesign
  };
})(window);

// 2026-12-09 (best deals first + fastest): on the homepage, start the slim ranked «أحسن الصفقات»
// request from <head> so it downloads in parallel with the app bundle (src/lib/home-top.ts picks it up).
(function (w) {
  try {
    if (w.location.pathname !== '/' || !w.fetch) return;
    w.__sfqTop = fetch('https://safqa-api.safqaeg.workers.dev/api/v5/home-top', { credentials: 'omit' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        // Start the first two deal photos right away (same sizing rule as src/lib/early.ts imgSrc).
        try {
          (j && j.top ? j.top.slice(0, 2) : []).forEach(function (t) {
            var u = t.img; if (!u) return;
            if (/cdn\.shopify\.com/.test(u) && !/[?&]width=/.test(u)) u += (u.indexOf('?') >= 0 ? '&' : '?') + 'width=400';
            var l = document.createElement('link'); l.rel = 'preload'; l.as = 'image'; l.href = u;
            l.setAttribute('fetchpriority', 'high'); l.referrerPolicy = 'no-referrer'; document.head.appendChild(l);
          });
        } catch (e) {}
        return j;
      })
      .catch(function () { return null; });
  } catch (e) {}
})(window);
