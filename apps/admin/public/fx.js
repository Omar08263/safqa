// Safqa Hub FX: ambient background, press ring, toast sounds + confetti, and a sound / volume / animations panel.
// Sounds are the Hub's own synthesised cues (asmr.js, CC0). Defaults: sound ON but subtle (35 % volume), animations ON
// unless the device prefers reduced motion. iOS Safari: audioSession 'ambient' makes WebAudio obey the silent switch.
import { play, sound } from './asmr.js';

const calmMQ = matchMedia('(prefers-reduced-motion: reduce)');
const animOn = () => { try { return localStorage.getItem('hub.anim.v1') !== 'off' && !calmMQ.matches; } catch { return !calmMQ.matches; } };
const applyCalm = () => document.documentElement.classList.toggle('calm', !animOn());
applyCalm(); calmMQ.addEventListener?.('change', applyCalm);
try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch {}
try { if (localStorage.getItem('hub.vol.v1') == null) sound.vol = 0.35; } catch {}

// Never chirp from a background tab.
const origOn = Object.getOwnPropertyDescriptor(sound, 'on');
if (origOn) Object.defineProperty(sound, 'on', { get() { return origOn.get.call(this) && !document.hidden; }, set(v) { origOn.set.call(this, v); }, configurable: true });

function ambient() {
  if (document.querySelector('.hx-ambient') || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (navigator.connection?.saveData || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2)) return;
  const el = document.createElement('div'); el.className = 'hx-ambient'; el.setAttribute('aria-hidden', 'true');
  el.append(document.createElement('i'), document.createElement('i'), document.createElement('i'));
  document.body.prepend(el); requestAnimationFrame(() => el.classList.add('on'));
  document.addEventListener('visibilitychange', () => el.classList.toggle('paused', document.hidden));
}
(window.requestIdleCallback || ((f) => setTimeout(f, 1200)))(ambient, { timeout: 2500 });

// Press ring at the pointer
document.addEventListener('pointerdown', (e) => {
  if (!animOn() || e.button > 0 || !e.target.closest?.('button,a,.switch,.btn')) return;
  const g = document.createElement('i'); g.className = 'hx-ring'; g.style.left = `${e.clientX}px`; g.style.top = `${e.clientY}px`;
  document.body.append(g); setTimeout(() => g.remove(), 600);
}, { capture: true, passive: true });

export function confetti(n = 70) {
  if (!animOn()) return;
  const c = document.createElement('canvas'); c.setAttribute('aria-hidden', 'true'); c.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:9999';
  const d = devicePixelRatio || 1; c.width = innerWidth * d; c.height = innerHeight * d; c.style.width = '100%'; c.style.height = '100%'; document.body.append(c);
  const x = c.getContext('2d'); x.scale(d, d); const cols = ['#f0b429', '#22c58b', '#8b5cf6', '#f07167', '#5fb0f5', '#ffd166'];
  const ps = Array.from({ length: n }, () => { const a = Math.random() * Math.PI * 2, s = 4 + Math.random() * 8; return { x: innerWidth / 2, y: innerHeight * 0.7, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 7, r: 3 + Math.random() * 4, c: cols[Math.floor(Math.random() * cols.length)], rot: Math.random() * 3, vr: (Math.random() - 0.5) * 0.3 }; });
  const t0 = performance.now();
  const f = (t) => { const life = (t - t0) / 1600; x.clearRect(0, 0, innerWidth, innerHeight); for (const p of ps) { p.vy += 0.27; p.vx *= 0.985; p.x += p.vx; p.y += p.vy; p.rot += p.vr; x.save(); x.globalAlpha = Math.max(0, 1 - life); x.translate(p.x, p.y); x.rotate(p.rot); x.fillStyle = p.c; x.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); x.restore(); } life < 1 ? requestAnimationFrame(f) : c.remove(); };
  requestAnimationFrame(f);
}

// Toasts: success → chime (+ confetti for real wins), failures → soft error.
const WIN = /اتحفظ|اتنشر|الكود|اشتغل|اتغيرت|ثقة جديدة/;
const BAD = /فشل|غير صالحة|خطأ|مش |ممنوع|error|failed/i;
const t = document.getElementById('toast');
if (t) new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) {
  if (n.nodeType !== 1) continue; const s = n.textContent || '';
  const quiet = performance.now() - (sound.last || 0) < 400; // the action already played its own cue
  if (BAD.test(s) || s.includes('⚠️')) { n.classList.add('bad'); if (!quiet) play('no'); } else if (/✅|تم|اتحفظ|اتنشر/.test(s)) { n.classList.add('ok'); if (!quiet) play(WIN.test(s) ? 'chime' : 'ok'); if (WIN.test(s)) confetti(50); }
} }).observe(t, { childList: true });

// Settings panel on the floating 🔊 button
function panel() {
  const old = document.querySelector('.hx-panel'); if (old) return old.remove();
  const p = document.createElement('div'); p.className = 'hx-panel';
  const h4 = document.createElement('h4'); h4.textContent = '🎛️ الصوت والحركة';
  const r1 = document.createElement('div'); r1.className = 'r';
  const s1 = document.createElement('span'); s1.append('أصوات الواجهة', document.createElement('br'));
  const sm1 = document.createElement('small'); sm1.textContent = 'هادية وخفيفة افتراضيًا'; s1.append(sm1);
  const sw1 = document.createElement('button'); sw1.className = `switch ${sound.on ? 'on' : ''}`; sw1.dataset.k = 'snd'; sw1.setAttribute('aria-label', 'أصوات الواجهة'); sw1.dataset.sfx = 'none';
  r1.append(s1, sw1);
  const r2 = document.createElement('div'); r2.className = 'r'; r2.style.display = 'block';
  const s2 = document.createElement('span'); s2.textContent = 'مستوى الصوت ';
  const hxv = document.createElement('small'); hxv.id = 'hxv'; hxv.textContent = `${Math.round(sound.vol * 100)}%`; s2.append(hxv);
  const rng = document.createElement('input'); rng.type = 'range'; rng.min = '0'; rng.max = '100'; rng.value = String(Math.round(sound.vol * 100)); rng.setAttribute('aria-label', 'مستوى الصوت');
  r2.append(s2, rng);
  const r3 = document.createElement('div'); r3.className = 'r';
  const s3 = document.createElement('span'); s3.append('حركات وتأثيرات', document.createElement('br'));
  const sm3 = document.createElement('small'); sm3.textContent = 'بتقف تلقائي مع «تقليل الحركة»'; s3.append(sm3);
  const sw3 = document.createElement('button'); sw3.className = `switch ${animOn() ? 'on' : ''}`; sw3.dataset.k = 'anim'; sw3.setAttribute('aria-label', 'حركات وتأثيرات'); sw3.dataset.sfx = 'none';
  r3.append(s3, sw3);
  p.append(h4, r1, r2, r3);
  rng.oninput = () => { sound.vol = rng.value / 100; try { localStorage.setItem('hub.vol.v1', String(sound.vol)); } catch {} hxv.textContent = `${rng.value}%`; };
  rng.onchange = () => play('tap');
  p.querySelectorAll('.switch').forEach((b) => (b.onclick = () => {
    const on = !b.classList.contains('on'); b.classList.toggle('on', on);
    if (b.dataset.k === 'snd') { sound.on = on; const f = document.querySelector('.sfab'); if (f) f.textContent = on ? '🔊' : '🔇'; if (on) play('ok'); }
    else { try { localStorage.setItem('hub.anim.v1', on ? 'on' : 'off'); } catch {} applyCalm(); if (on) confetti(30); }
  }));
  document.body.append(p);
  setTimeout(() => document.addEventListener('pointerdown', function away(e) { if (!p.contains(e.target) && !e.target.closest('.sfab')) { p.remove(); document.removeEventListener('pointerdown', away, true); } }, true), 0);
}
function hookFab() { const f = document.querySelector('.sfab'); if (!f || f.dataset.hx) return !!f; f.dataset.hx = '1'; f.title = 'الصوت والحركة'; f.onclick = panel; return true; }
if (!hookFab()) { const mo = new MutationObserver(() => { if (hookFab()) mo.disconnect(); }); mo.observe(document.body || document.documentElement, { childList: true, subtree: true }); }

// Empty-state art for views that want it: hubFx.empty('basket' | 'bell' | 'search', 'text')
const ART = {
  basket: '<path d="M44 52h72l-8 46a8 8 0 0 1-8 6H60a8 8 0 0 1-8-6z" fill="#22c58b" opacity=".9"/><path d="M38 50h84a4 4 0 0 1 0 8H38a4 4 0 0 1 0-8z" fill="#22c58b"/><path d="M62 52 72 30M98 52 88 30" stroke="#22c58b" stroke-width="5" stroke-linecap="round" fill="none"/>',
  bell: '<path d="M80 24a26 26 0 0 0-26 26v18l-8 12h68l-8-12V50a26 26 0 0 0-26-26z" fill="#f5b544"/><path d="M70 90a10 10 0 0 0 20 0z" fill="#e4572e"/><circle cx="80" cy="20" r="4.5" fill="#f5b544"/>',
  search: '<circle cx="72" cy="52" r="26" fill="none" stroke="#22c58b" stroke-width="7"/><path d="M92 72l20 20" stroke="#22c58b" stroke-width="9" stroke-linecap="round"/>',
};
const escFx = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
window.hubFx = { confetti, empty: (kind, text) => `<div class="hx-empty"><svg width="140" height="105" viewBox="0 0 160 120" aria-hidden="true"><g class="hx-bob">${ART[kind] || ART.basket}</g><path class="hx-spark" d="M34 30l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" fill="#f5b544"/></svg><div class="muted">${escFx(text)}</div></div>` };
