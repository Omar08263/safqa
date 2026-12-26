// «الجديد في الـ Hub» — the same versioned changelog as the site (apps/web/src/features/changelog.json),
// read from GET /api/v2/changelog?audience=hub. Shown once per version, after boot; reopen any time
// with window.safqaWhatsNew() or the ✨ chip. DOM is built with textContent only (no innerHTML),
// so it is Trusted-Types clean. Contract: docs/whats-new.md.
const API = 'https://safqa-api.safqaeg.workers.dev';
const SEEN = 'safqa.hub.whatsnew.seen';
const KINDS = { new: ['✨', 'جديد'], better: ['⬆️', 'أحسن'], fix: ['🔧', 'إصلاح'], speed: ['⚡', 'أسرع'], security: ['🛡️', 'حماية'] };
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('calm');
const cmp = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; };
const readSeen = () => { try { return JSON.parse(localStorage.getItem(SEEN) || 'null'); } catch { return null; } };
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const safeColor = (c, f) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : f);

let data = null;
async function load() {
  if (data) return data;
  const r = await fetch(`${API}/api/v2/changelog?audience=hub`, { credentials: 'omit', signal: AbortSignal.timeout?.(10_000) });
  if (!r.ok) throw new Error(`changelog ${r.status}`);
  data = await r.json();
  return data;
}

function chip(kind) {
  const k = KINDS[kind]; if (!k) return null;
  return el('span', `hwn-kind hwn-kind-${kind}`, `${k[0]} ${k[1]}`);
}

function open(rel) {
  if (!rel || document.querySelector('.hwn-root')) return;
  const before = document.activeElement;
  const accent = safeColor(rel.accent, '#f5b544');
  const slides = [...(rel.slides || [])];
  if ((rel.highlights || []).length) slides.push({ id: 'recap', emoji: '🧾', title: 'وكمان في التحديث ده', recap: true, color: accent });
  let i = 0; let timer = 0; let paused = calm();

  const root = el('div', 'hwn-root'); root.dir = 'rtl';
  root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-labelledby', 'hwn-title');
  const card = el('div', 'hwn-card');
  const bars = el('div', 'hwn-bars'); bars.setAttribute('aria-hidden', 'true');
  for (const _ of slides) bars.append(el('i'));
  const top = el('div', 'hwn-top');
  top.append(el('span', 'hwn-ver', `✦ Hub ${rel.version} · ${rel.codename || ''}`));
  const pauseB = el('button', 'hwn-icon'); pauseB.type = 'button';
  const closeB = el('button', 'hwn-icon', '✕'); closeB.type = 'button'; closeB.setAttribute('aria-label', 'اقفل');
  const tools = el('span', 'hwn-tools'); tools.append(pauseB, closeB); top.append(tools);
  const intro = el('div', 'hwn-intro'); intro.append(el('h2', null, rel.headline || ''), el('p', null, rel.lede || ''));
  const stage = el('div', 'hwn-stage');
  const live = el('p', 'hwn-sr'); live.setAttribute('aria-live', 'polite');
  const nav = el('div', 'hwn-nav');
  const prevB = el('button', 'hwn-icon hwn-big', '›'); prevB.type = 'button'; prevB.setAttribute('aria-label', 'السابق');
  const nextB = el('button', 'hwn-next'); nextB.type = 'button';
  nav.append(prevB, el('span', 'hwn-flex'), nextB);
  card.append(bars, top, intro, stage, live, nav); root.append(card);

  const close = () => { clearTimeout(timer); try { localStorage.setItem(SEEN, JSON.stringify(data?.latest || rel.version)); } catch { /* private mode */ } root.classList.add('out'); setTimeout(() => root.remove(), calm() ? 0 : 220); removeEventListener('keydown', onKey, true); before?.focus?.(); };
  const go = (n) => { if (n < 0) return; if (n >= slides.length) { close(); return; } i = n; render(); };
  const schedule = () => { clearTimeout(timer); if (!paused) timer = setTimeout(() => go(i + 1 < slides.length ? i + 1 : i), 7000); };
  function render() {
    const s = slides[i]; const color = safeColor(s.color, accent);
    card.style.setProperty('--hwn-c', color); card.style.setProperty('--hwn-a', accent);
    [...bars.children].forEach((b, n) => { b.className = n < i ? 'done' : n === i ? (paused ? 'now paused' : 'now') : ''; });
    intro.hidden = i !== 0;
    stage.replaceChildren();
    if (s.recap) {
      const h = el('h3', null, `🧾 ${s.title}`); h.id = 'hwn-title';
      const ul = el('ul', 'hwn-list');
      for (const x of rel.highlights) { const li = el('li'); const c = chip(x.kind); if (c) li.append(c); li.append(el('span', null, x.text)); ul.append(li); }
      stage.append(h, ul);
    } else {
      const art = el('div', 'hwn-art'); art.setAttribute('aria-hidden', 'true');
      art.append(el('i', 'o1'), el('i', 'o2'), el('i', 'grid'), el('span', 'glyph', s.emoji || '✨'));
      const row = el('div', 'hwn-row'); const h = el('h3', null, s.title); h.id = 'hwn-title'; row.append(h); const c = chip(s.kind); if (c) row.append(c);
      stage.append(art, row, el('p', 'hwn-body', s.body || ''));
    }
    live.textContent = `شريحة ${i + 1} من ${slides.length}: ${s.title}`;
    prevB.disabled = i === 0;
    nextB.textContent = i === slides.length - 1 ? 'تمام 👌' : 'التالي';
    pauseB.textContent = paused ? '▶' : '❚❚'; pauseB.setAttribute('aria-label', paused ? 'شغّل العرض' : 'وقّف العرض'); pauseB.setAttribute('aria-pressed', String(paused));
    schedule();
  }
  function onKey(e) {
    if (!document.body.contains(root)) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowLeft') go(i + 1);
    else if (e.key === 'ArrowRight') go(i - 1);
    else if (e.key === 'Tab') { const f = [...root.querySelectorAll('button:not([disabled])')]; const a = f[0], z = f[f.length - 1]; if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } }
  }
  pauseB.onclick = () => { paused = !paused; render(); };
  closeB.onclick = close; prevB.onclick = () => go(i - 1); nextB.onclick = () => go(i + 1);
  root.addEventListener('click', (e) => { if (e.target === root) close(); });
  addEventListener('keydown', onKey, true);
  document.body.append(root); render(); nextB.focus({ preventScroll: true });
}

/** Reopen from anywhere (command palette, console): window.safqaWhatsNew('6.0.0'). */
window.safqaWhatsNew = async (version) => { try { const d = await load(); open(d.releases.find((r) => r.version === version) || d.releases[0]); } catch { /* offline */ } };

(async () => {
  try {
    const d = await load();
    const latest = d.releases[0];
    const seen = readSeen();
    if (!latest || (seen && cmp(latest.version, seen) <= 0)) return;
    // Give the Hub its first paint (and sign-in) before the story opens.
    let tries = 0;
    const tryOpen = () => { if (document.querySelector('[role="dialog"][aria-modal="true"]:not(.hwn-root)') && tries++ < 20) { setTimeout(tryOpen, 3000); return; } open(latest); };
    setTimeout(tryOpen, 1800);
  } catch { /* offline or API down: the Hub never blocks on this */ }
})();
