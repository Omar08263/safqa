// Safqa Hub (admin) — a dependency-free PWA. Talks only to the Safqa edge API.
import { installHub } from './hub.js';
import { installTaps } from './asmr.js';
import { installOwner } from './owner.js';
import { installBrain } from './brain.js';
import { installOpsTeam } from './opsteam.js?v=1';
import { installSystems } from './systems.js';
import { installConnections } from './connections.js?v=1';
import { UNIFIED_PAGES, LEGACY_REDIRECTS, installUnifiedCenters } from './unified-centers.js?v=1';
import { fetchLiveSync } from './hub-sync-client.js?v=1';
import { installCommunity } from './community.js';
import { installGovernance } from './governance.js?v=1';
import { installOrg } from './org.js?v=8';
import { installNexus } from './nexus.js?v=1';
import { installAgentRoom } from './agent-room.js?v=2';
import { installOffline } from './offline-ai.js?v=1';
import { installSecurity, otpView } from './security.js';
import { makeApi } from './cmd.js?v=2';
import { installTrust } from './trust.js';
import { installNews, hubNewTag, hubMarkSeen } from './news.js?v=1';
const API = 'https://safqa-api.safqaeg.workers.dev';
const SITE = 'https://safqaeg.pages.dev';
const GOOGLE_CLIENT_ID = '700154178904-k0hi0kp5v19m775u8t1bt6m6mnfhrghc.apps.googleusercontent.com';
// The Hub's own origin is a registered redirect URI of the OAuth client (checked against Google 2026-12-09): the
// id_token comes straight back here. It used to bounce through the old Hugging Face Space, which is being deleted.
const GOOGLE_REDIRECT = 'https://safqa-admin.pages.dev';

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (n) => (n == null ? '—' : `\u2068${Math.round(Number(n)).toLocaleString('en-US')}\u2069`); // bidi-isolated so numbers never jumble with Arabic
const ago = (iso) => {
  if (!iso) return '—';
  const ms = typeof iso === 'number' ? (iso < 1e12 ? iso * 1000 : iso) : Date.parse(iso);
  if (!Number.isFinite(ms)) return '—';
  const s = (Date.now() - ms) / 1000;
  if (s >= 0 && s < 60) return 'دلوقتي';
  if (s >= 0 && s < 3600) return `من ${Math.round(s / 60)} دقيقة`;
  if (s >= 0 && s < 86400) return `من ${Math.round(s / 3600)} ساعة`;
  return new Date(ms).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' });
};
const toast = (t) => { const d = document.createElement('div'); d.textContent = t; $('#toast').append(d); setTimeout(() => d.remove(), 3500); };
const TIERS = { free: ['مجاني', '🌱'], silver: ['فضّي', '🥈'], gold: ['ذهبي', '👑'], diamond: ['ماسي', '💎'] };
const tierName = (t) => (TIERS[t] ? `${TIERS[t][1]} ${TIERS[t][0]}` : t);
const STATUS = { awaiting: ['مستني الإيصال', 'mut'], pending: ['محتاج مراجعة', 'warn'], provisional: ['متفعّل مبدئيًا', 'info'], approved: ['متأكد ✔', 'ok'], rejected: ['مرفوض', 'bad'], revoked: ['اتلغى', 'bad'] };
const pill = (s) => { const entry = STATUS[s]; return `<span class="pill ${entry ? entry[1] : 'mut'}">${esc(entry ? entry[0] : s)}</span>`; };

// ---------------- auth ----------------
const sget = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const sset = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const sdel = (k) => { try { localStorage.removeItem(k); } catch {} };
const store = { get a() { return sget('adm.access'); }, get r() { return sget('adm.refresh'); }, set(a, r) { a ? sset('adm.access', a) : sdel('adm.access'); r ? sset('adm.refresh', r) : sdel('adm.refresh'); } };
let me = null;
let refreshing = null;
// Single-flight refresh. The session ends ONLY when the server answers invalid_refresh; a 429/5xx, offline or a
// signature/clock 401 keeps the stored tokens (this used to log the admin out on any failed refresh).
function refreshSession() {
  refreshing ??= (async () => {
    try {
      const r = await fetch(`${API}/api/auth/refresh`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ refreshToken: store.r }), signal: AbortSignal.timeout?.(12_000) });
      if (r.ok) { const j = await r.json(); store.set(j.accessToken, j.refreshToken); return true; }
      if (r.status === 401 && (await r.json().catch(() => null))?.error?.code === 'invalid_refresh') { store.set(null, null); render(); }
      return false;
    } catch { return false; } finally { setTimeout(() => { refreshing = null; }, 0); }
  })();
  return refreshing;
}
async function rawApi(path, opts = {}, retry = true) {
  const pass = sget('adm.2fa');
  const res = await fetch(API + path, { ...opts, signal: opts.signal || AbortSignal.timeout?.(15_000), headers: { 'content-type': 'application/json', ...(store.a ? { authorization: `Bearer ${store.a}` } : {}), ...(pass ? { 'x-safqa-2fa': pass } : {}), ...(opts.headers || {}) } });
  if (res.status === 401 && retry && store.r && (await refreshSession())) return rawApi(path, opts, false);
  const data = await res.json().catch(() => null);
  if (!res.ok) { const err = new Error(data?.error?.message || res.statusText); err.code = data?.error?.code; err.status = res.status; throw err; }
  return data;
}
// Command layer (cmd.js): instant button feedback, double-submit guard, background jobs, timeouts/retries, «الأوامر» tray.
const cmd = makeApi(rawApi, { toast, esc });
const api = cmd.api;
const post = (p, b) => api(p, { method: 'POST', body: JSON.stringify(b ?? {}) });
const rnd = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
function googleLogin() {
  const state = `admin.${rnd()}`, nonce = rnd();
  sset('adm.oauth', JSON.stringify({ state, nonce, at: Date.now() }));
  const q = new URLSearchParams({ client_id: GOOGLE_CLIENT_ID, redirect_uri: GOOGLE_REDIRECT, response_type: 'id_token', scope: 'openid email profile', nonce, state, prompt: 'select_account' });
  location.href = `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}
async function completeLogin() {
  const h = new URLSearchParams(location.hash.slice(1));
  if (!h.get('id_token') && !h.get('error')) return;
  history.replaceState(null, '', location.pathname);
  let saved = null;
  try { saved = JSON.parse(sget('adm.oauth') || 'null'); } catch { saved = null; }
  sdel('adm.oauth');
  if (h.get('error')) return toast(`جوجل: ${h.get('error')}`);
  const tok = h.get('id_token');
  try {
    const claims = JSON.parse(decodeURIComponent(escape(atob(tok.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))));
    if (!saved || saved.state !== h.get('state') || claims.nonce !== saved.nonce || Date.now() - saved.at > 10 * 60_000) throw new Error('state');
  } catch { return toast('محاولة دخول غير صالحة — جرّب تاني'); }
  // Boot path: a network failure here must never kill the whole module (eternal boot screen).
  let r, j;
  const ac = new AbortController(); const to = setTimeout(() => ac.abort(), 15_000);
  try {
    r = await fetch(`${API}/api/auth/google`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ credential: tok }), signal: ac.signal });
    j = await r.json().catch(() => null);
  } catch { return toast('محاولة دخول غير صالحة — جرّب تاني'); }
  finally { clearTimeout(to); }
  if (!r.ok) return toast(j?.error?.message || 'فشل الدخول');
  store.set(j.accessToken, j.refreshToken);
}

// ---------------- router ----------------
// Legacy tabs superseded by newer Hub modules (`hub`, `agentcenter`/`aiorg`/`nexus`, `notify`/`news`) are kept off the sidebar to avoid clutter.
const PAGES = [
  ['payments', '💳', 'المدفوعات'], ['members', '👥', 'الأعضاء'], ['codes', '🎟️', 'أكواد الخصم'],
  ['moderation', '⚖️', 'الإشراف والتظلمات'], ['content', '💬', 'المحتوى'], ['catalog', '🛒', 'الأسعار'], ['settings', '⚙️', 'الإعدادات'],
];
let counts = {};
const page = () => (location.hash.replace(/^#\/?/, '').split('?')[0] || 'overview');
window.addEventListener('hashchange', () => render());

// Same section hues as the site and the app (packages/brand/tokens.json).
const SECTION = { overview: 'account', 'gate-center': 'tools', 'governance-center': 'community', 'ai-hub': 'ai', 'commerce-center': 'deals', 'site-sync-center': 'tools', dashboard: 'account', hub: 'account', payments: 'plans', codes: 'coupons', ops: 'ai', agents: 'ai', members: 'community', governance: 'community', moderation: 'community', content: 'community', catalog: 'deals', broadcast: 'radar', settings: 'tools', connections: 'tools', gate: 'tools', 'access-codes': 'tools', events: 'deals', chats: 'community', aiorg: 'ai', agentroom: 'ai', agentcenter: 'ai', agentlab: 'ai', offai: 'ai', nexus: 'ai', opsteam: 'ai' };
function lookHtml() {
  const th = window.SafqaTheme?.getDesign?.() || window.SafqaTheme?.get?.() || { label: 'أوبسيديان وذهب', icon: '🌙' };
  return `<div class="look-wrap"><button class="btn s look-btn" id="lookBtn" type="button" title="الخط والتصميم" aria-haspopup="dialog" aria-expanded="false">${th.icon} ${th.label} · خط</button><div class="look-panel" id="lookPanel" role="dialog" aria-label="الخط والتصميم"></div></div>`;
}
function paintLookPanel() {
  const T = window.SafqaTheme;
  if (!T) return;
  const mode = T.get();
  const des = T.getDesign ? T.getDesign() : { id: 'obsidian', icon: '🌙', label: 'أوبسيديان وذهب' };
  const fo = T.getFont();
  const btn = $('#lookBtn');
  const panel = $('#lookPanel');
  if (btn) btn.innerHTML = `${des.icon} ${des.label} · خط`;
  if (!panel) return;
  const designs = T.DESIGNS || [];
  panel.innerHTML = `<h4>نظام التصميم</h4><div class="look-grid">${designs.map((t) => `<button type="button" class="look-opt ${t.id === des.id ? 'on' : ''}" data-design="${t.id}"><span class="look-swatch" style="background:${t.color}"></span>${t.icon} ${t.label}</button>`).join('')}</div><h4>الإضاءة</h4><div class="look-grid">${T.THEMES.map((t) => `<button type="button" class="look-opt ${t.id === mode.id ? 'on' : ''}" data-mode="${t.id}"><span class="look-swatch" style="background:${t.color}"></span>${t.icon} ${t.label}</button>`).join('')}</div><h4>الخط</h4><div class="look-fonts">${T.FONTS.map((f) => `<button type="button" class="look-opt ${f.id === fo.id ? 'on' : ''}" data-font="${f.id}" style="font-family:${(f.family || 'inherit').replace(/"/g, '&quot;')}">${f.label}</button>`).join('')}</div><div class="look-preview" dir="rtl">Aa أفضل سعر 6,500 ج.م</div>`;
  panel.querySelectorAll('[data-design]').forEach((b) => { b.onclick = (e) => { e.stopPropagation(); (T.setDesign || T.set)(b.dataset.design); paintLookPanel(); }; });
  panel.querySelectorAll('[data-mode]').forEach((b) => { b.onclick = (e) => { e.stopPropagation(); (T.setMode || T.set)(b.dataset.mode); paintLookPanel(); }; });
  panel.querySelectorAll('[data-font]').forEach((b) => { b.onclick = (e) => { e.stopPropagation(); T.setFont(b.dataset.font); paintLookPanel(); }; });
}
function bindLookBtn() {
  const btn = $('#lookBtn');
  const panel = $('#lookPanel');
  if (!btn || !panel || !window.SafqaTheme) return;
  paintLookPanel();
  btn.onclick = (e) => { e.stopPropagation(); panel.classList.toggle('on'); btn.setAttribute('aria-expanded', panel.classList.contains('on') ? 'true' : 'false'); };
}
document.addEventListener('click', (e) => {
  const panel = document.getElementById('lookPanel');
  const btn = document.getElementById('lookBtn');
  if (!panel || !btn) return;
  if (panel.contains(e.target) || btn === e.target || btn.contains(e.target)) return;
  panel.classList.remove('on');
  btn.setAttribute('aria-expanded', 'false');
});
const NAV_CATS = [
  ['all', 'الكل'],
  ['ai', '🤖 الذكاء والقيادة'],
  ['ops', '🛒 الكتالوج والعمليات'],
  ['community', '👥 المجتمع والمحتوى'],
  ['sys', '🛡️ النظام والأمان'],
];
const TAB_CAT = {
  hub: 'ai', decisions: 'ai', autopilot: 'ai', brain: 'ai', opsteam: 'ai', genius: 'ai', nexus: 'ai', agentcenter: 'ai', aiorg: 'ai', agentroom: 'ai', agentlab: 'ai', offai: 'ai',
  catalog: 'ops', payments: 'ops', codes: 'ops', events: 'ops', reports: 'ops', deploys: 'ops',
  governance: 'community', members: 'community', moderation: 'community', trust: 'community', chats: 'community', content: 'community', news: 'community', notify: 'community',
  flags: 'sys', systems: 'sys', connections: 'sys', gate: 'sys', security: 'sys', audit: 'sys', settings: 'sys', pair: 'sys',
};
let nxHudCache = { at: 0, data: null };
async function hydrateNexusHud() {
  const el = document.getElementById('nxHud');
  if (!el) return;
  if (!nxHudCache.data || Date.now() - nxHudCache.at > 60_000) {
    const d = await fetch('https://raw.githubusercontent.com/Omar08263/safqa-nexus/main/state/latest.json', { cache: 'no-store', signal: AbortSignal.timeout?.(8_000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (d) nxHudCache = { at: Date.now(), data: d };
  }
  const d = nxHudCache.data;
  if (!d) return;
  const score = Number.isFinite(Number(d.score)) ? Number(d.score) : 0;
  const cls = score >= 85 ? 'ok' : score >= 60 ? 'warn' : 'bad';
  const k = d.site?.products ? `${(Number(d.site.products) / 1000).toFixed(1)}K` : '';
  const dot = document.createElement('span');
  dot.className = `nx-dot ${cls}`;
  const lbl = document.createElement('span');
  lbl.textContent = `⚡ ${score}/100${k ? ` · ${k}` : ''}`;
  el.replaceChildren(dot, lbl);
}
function shell(title, body) {
  document.documentElement.dataset.section = SECTION[page()] || 'account';
  const rawCur = page();
  const cur = (LEGACY_REDIRECTS[rawCur]?.[0]) || rawCur;
  hubMarkSeen(cur, post);
  const nav = PAGES.map(([id, e, t]) => `<a href="#/${id}" class="${cur === id ? 'on' : ''}" title="${t}"><span class="nav-ico">${e}</span><span class="nav-lab">${t}</span>${counts[id] ? `<span class="badge">${counts[id]}</span>` : ''}${hubNewTag(id)}</a>`).join('');
  $('#app').innerHTML = `<div class="layout"><header class="topbar"><div class="topbar-row"><div class="brand"><img src="/icons/admin-192.png" alt="" decoding="async"><div><b>Safqa Hub</b><small>مركز القيادة الموحّد</small></div></div><a href="#/site-sync-center" class="uh-sync-pill" id="hubSyncPill" title="المزامنة الحية مع الموقع"><span class="uh-dot ok"></span><span>متزامن لايف</span></a><a href="#/ai-hub" class="nx-hud" id="nxHud" title="Safqa Nexus OS"><span class="nx-dot"></span><span>⚡ Nexus</span></a><span class="sp"></span>${cmd.slotHtml()}${lookHtml()}<div class="me">${me?.picture ? `<img src="${esc(me.picture)}" alt="" decoding="async">` : ''}<span>${esc(me?.name || '')}</span><button type="button" class="btn s" id="logout">خروج</button></div></div><nav class="nav">${nav}</nav></header>
  <main class="main"><div class="top"><h1>${title}</h1></div><div id="view">${body}</div></main></div>`;
  $('#logout').onclick = async () => { await post('/api/auth/logout', { refreshToken: store.r }).catch(() => 0); store.set(null, null); render(); };
  for (const b of document.querySelectorAll('[data-navcat]')) {
    b.onclick = () => { sset('adm.navcat', b.dataset.navcat); shell(title, $('#view')?.innerHTML ?? body); };
  }
  bindLookBtn();
  cmd.mount();
  hydrateNexusHud();
}
const loading = '<div class="empty"><span class="spin"></span></div>';

let adminOkAt = 0;
async function render() {
  if (!store.a) return loginView();
  try {
    // Identity + admin check once per 5 min (was 2 extra round trips before EVERY page load and after EVERY action).
    if (!me || Date.now() - adminOkAt > 300_000) { const [m] = await Promise.all([me ? Promise.resolve(me) : api('/api/auth/me'), api('/api/v2/admin/whoami')]); me = m; adminOkAt = Date.now(); }
  } catch (e) {
    if (!store.a) return loginView();
    if (e.code === 'otp_required') { sdel('adm.2fa'); return otpView($, esc, post, render); }
    if ((e.status === 401 && !store.r) || e.status === 403) return loginView(`الحساب ده (${me?.email || ''}) مش مسموح له بالإدارة. ${e.message || ''}`);
    // Network / server hiccup: say that, don't pretend the account is blocked.
    // Turso-only (Omar 2026-12-04): no D1/quota wording ever reaches the owner.
    shell('⚠️ مشكلة مؤقتة', `<div class="card"><p>حصلت مشكلة مؤقتة — جرّب تاني.</p><p class="muted small">مفيش حاجة اتمسحت أو اتغيرت.</p><button class="btn p" id="retry" type="button">🔁 جرّب تاني</button></div>`);
    const rb = $('#retry'); if (rb) rb.onclick = () => { adminOkAt = 0; render(); };
    return;
  }
  const raw = page();
  const redir = LEGACY_REDIRECTS[raw];
  const targetId = redir ? redir[0] : raw;
  const initialSub = redir ? redir[1] : undefined;
  const p = PAGES.find((x) => x[0] === targetId) ?? PAGES[0];
  shell(`${p[1]} ${p[2]}`, loading);
  fetchLiveSync(api, false).catch(() => 0);
  try { await VIEWS[p[0]]($('#view'), initialSub); } catch (e) { const vw = $('#view'); if (vw) { const card = document.createElement('div'); card.className = 'card'; card.textContent = `⚠️ ${e?.message || 'حصلت مشكلة'}`; vw.replaceChildren(card); } }
}
function loginView(err) {
  $('#app').innerHTML = `<div class="login ds-login"><div class="login-look">${lookHtml()}</div><aside class="ds-login-side" aria-hidden="true"><img class="ds-login-img ds-light-only" src="/art/login-arch-768.webp" srcset="/art/login-arch-480.webp 480w, /art/login-arch-768.webp 768w" sizes="50vw" alt="" decoding="async" width="768" height="1024"><img class="ds-login-img ds-dark-only" src="/art/gold-arch-768.webp" srcset="/art/gold-arch-480.webp 480w, /art/gold-arch-768.webp 768w" sizes="50vw" alt="" decoding="async" width="768" height="1024"><div class="ds-login-side-txt"><b>صفقة Hub</b><span>مركز قيادة صفقة — نفس التصميم، نفس الألوان، في الموقع والتطبيق.</span></div></aside><div class="card ds-login-card"><div class="ds-login-brand"><img src="/icons/admin-192.png" alt="" decoding="async"><div><b>صفقة</b><small>Safqa Hub</small></div></div><h1>لوحة إدارة صفقة</h1><p class="muted">الدخول بحساب Google المسموح له بس. كل العمليات بتتسجل في سجل الإدارة.</p>
  ${err ? `<p class="pill bad" style="white-space:normal">${esc(err)}</p>` : ''}<button type="button" class="gbtn" id="g"><svg width="20" height="20" viewBox="0 0 48 48"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2c-2 1.5-4.5 2.4-7.2 2.4-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>المواصلة باستخدام Google</button>
  ${err ? '<p><button type="button" class="btn s" id="out">خروج من الحساب ده</button></p>' : ''}</div></div>`;
  $('#g').onclick = googleLogin;
  if ($('#out')) $('#out').onclick = () => { store.set(null, null); me = null; loginView(); };
  bindLookBtn();
}

// ---------------- views ----------------
const VIEWS = {};
VIEWS.dashboard = async (v) => {
  const s = await api('/api/v2/admin/stats');
  counts = { payments: s.paymentsPending || 0, moderation: s.appealsPending || 0 };
  const tiers = Object.fromEntries((s.tiers || []).map((t) => [t.tier, t.n]));
  const k = (e, l, val, sub = '') => `<div class="card kpi"><span class="e">${e}</span><div class="v">${val}</div><div class="l">${l}</div>${sub ? `<div class="small muted">${sub}</div>` : ''}</div>`;
  const used = (s.aiUsage || []).reduce((a, x) => a + x.calls, 0);
  v.innerHTML = `<div class="grid g4">
    ${k('👥', 'الأعضاء', fmt(s.users), `+${s.newUsers24h} آخر 24 ساعة · ${s.active7d} نشطين في 7 أيام`)}
    ${k('💳', 'مدفوعات مستنية', `<a href="#/payments">${s.paymentsPending}</a>`, 'محتاجة تأكيد أو مراجعة')}
    ${k('💰', 'الإيرادات (30 يوم)', `${fmt(s.revenue30)} ج`, `الإجمالي ${fmt(s.revenue)} ج`)}
    ${k('💎', 'الباقات المدفوعة', fmt((tiers.silver || 0) + (tiers.gold || 0) + (tiers.diamond || 0)), `🥈 ${tiers.silver || 0} · 👑 ${tiers.gold || 0} · 💎 ${tiers.diamond || 0}`)}
    ${k('💬', 'نشاط المجتمع (24س)', fmt(s.posts24h + s.messages24h), `${s.posts24h} منشور · ${s.messages24h} رسالة`)}
    ${k('⚖️', 'عقوبات (24س)', fmt(s.penalties24h), `${s.appealsPending} تظلم مستني`)}
    ${k('🤖', 'الذكاء الاصطناعي النهارده', `${used}/${s.aiBudget}`, `فاضل ${s.aiBudgetLeft} نداء · بعدها الوكلاء بيشتغلوا أوفلاين`)}
    ${k('✈️', 'تيليجرام', fmt(s.telegramSubs), `${s.telegramLinked} حساب مربوط · @SafqaDealsBot`)}
    ${k('🛒', 'منتجات بأسعار حقيقية', fmt(s.products), s.snapshot ? `آخر تحديث ${ago(s.snapshot.recordedAt)}` : 'لسه مفيش')}
  </div>
  <div class="card" style="margin-top:14px"><div class="row"><b>🤖 اسأل وكيل العمليات</b><span class="sp"></span><a class="btn s" href="#/ops">افتح المحادثة</a></div><p class="muted small">مثلاً: «إيه المدفوعات اللي محتاجة مراجعة؟» أو «اعمل كود خصم 15% للباقة الذهبي لمدة أسبوع».</p></div>`;
};

async function receiptImg(id) {
  try {
    const r = await api(`/api/v2/admin/payments/${id}/receipt`);
    const mime = /^image\/(png|jpe?g|webp|gif)$/i.test(String(r?.mime || '')) ? r.mime : null;
    if (!mime || !r?.data) return null;
    return `data:${mime};base64,${r.data}`;
  } catch { return null; }
}
VIEWS.payments = async (v) => {
  const tab = new URLSearchParams(location.hash.split('?')[1]).get('s') || 'review';
  const status = { review: 'pending', provisional: 'provisional', approved: 'approved', all: 'all' }[tab] || 'pending';
  const [a, b] = await Promise.all([api(`/api/v2/admin/payments?status=${status}`), status === 'pending' ? api('/api/v2/admin/payments?status=provisional') : { items: [] }]);
  const items = [...b.items, ...a.items];
  v.innerHTML = `<div class="tabs">${[['review', 'محتاج قرار'], ['provisional', 'متفعّل مبدئيًا'], ['approved', 'متأكد'], ['all', 'الكل']].map(([id, t]) => `<button type="button" class="${tab === id ? 'on' : ''}" data-href="#/payments?s=${id}">${t}</button>`).join('')}</div>
  <div class="grid">${items.length ? items.map((p) => `<div class="card pay" data-id="${p.id}"><div>${p.hasReceipt ? `<img class="rc" data-rc="${p.id}" alt="إيصال" decoding="async" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">` : '<div class="empty">مفيش إيصال لسه</div>'}</div>
    <div class="col"><div class="row"><b>${esc(p.userName || '')}</b><span class="muted small mono">${esc(p.userEmail || '')}</span><span class="sp"></span>${pill(p.status)}${p.note === 'TEST' ? '<span class="pill warn">اختبار</span>' : ''}</div>
    <div class="row"><span>${tierName(p.tier)} × ${p.months} شهر</span><b style="font-size:20px">${fmt(p.amount)} ج</b>${p.code ? `<span class="pill info">كود ${esc(p.code)} (بدل ${fmt(p.listAmount)})</span>` : ''}</div>
    <div class="small muted">كود الدفع: <b class="mono">${esc(p.refCode)}</b> · الرقم المرجعي: <b class="mono">${esc(p.txnRef || '—')}</b> · ${ago(p.submittedAt || p.createdAt)}</div>
    ${p.confidence != null ? `<div class="row small"><span>ثقة الذكاء الاصطناعي</span><div class="conf" style="flex:1"><i style="width:${p.confidence * 100}%;background:${p.confidence >= 0.8 ? 'var(--ok)' : p.confidence >= 0.5 ? 'var(--warn)' : 'var(--danger)'}"></i></div><b>${Math.round(p.confidence * 100)}%</b></div>` : ''}
    ${p.checks?.checks ? `<div class="checks">${p.checks.checks.map((c) => `<span>${c.ok === true ? '✅' : c.ok === false ? '❌' : '❔'} ${esc(c.ar)}</span>`).join('')}</div>` : ''}
    ${p.extraction ? `<details class="small"><summary class="muted">اللي قراه الذكاء الاصطناعي من الإيصال</summary><div class="mono small">${esc(JSON.stringify(p.extraction, null, 1))}</div></details>` : ''}
    <div class="row" style="margin-top:6px">${['pending', 'provisional', 'awaiting'].includes(p.status) ? `<button type="button" class="btn p" data-act="approve">✅ تأكيد</button><button type="button" class="btn d" data-act="${p.status === 'provisional' ? 'revoke' : 'reject'}">❌ ${p.status === 'provisional' ? 'إلغاء التفعيل' : 'رفض'}</button>` : ''}${p.status === 'approved' ? '<button type="button" class="btn s d" data-act="revoke">إلغاء</button>' : ''}${p.hasReceipt ? '<button type="button" class="btn s" data-act="reverify">🔁 إعادة قراءة بالذكاء الاصطناعي</button>' : ''}</div></div></div>`).join('') : '<div class="card empty">مفيش مدفوعات هنا 🎉</div>'}</div>`;
  for (const img of v.querySelectorAll('[data-rc]')) receiptImg(img.dataset.rc).then((src) => { if (src) { img.src = src; img.onclick = () => { const m = document.createElement('div'); m.className = 'modal'; const im = document.createElement('img'); im.src = src; im.alt = 'إيصال'; m.append(im); m.onclick = () => m.remove(); document.body.append(m); }; } });
  v.querySelectorAll('[data-act]').forEach((b) => (b.onclick = async () => {
    const id = b.closest('[data-id]').dataset.id, act = b.dataset.act;
    let note = '';
    if (act === 'reject' || act === 'revoke') { note = prompt('سبب الرفض (هيوصل للعضو):', 'الإيصال مش مطابق') ?? null; if (note === null) return; }
    b.disabled = true;
    try { const r = await post(`/api/v2/admin/payments/${id}/${act}`, { note }); toast(act === 'reverify' ? `ثقة جديدة ${Math.round((r.confidence || 0) * 100)}%` : 'تم ✅'); render(); } catch (e) { toast(e.message); b.disabled = false; }
  }));
};

VIEWS.members = async (v) => {
  const q = new URLSearchParams(location.hash.split('?')[1]).get('q') || '';
  const r = await api(`/api/v2/admin/members?q=${encodeURIComponent(q)}`);
  v.innerHTML = `<div class="card"><div class="row"><input class="input" id="q" placeholder="دوّر بالاسم أو الإيميل" value="${esc(q)}" style="max-width:360px"><button type="button" class="btn" id="go">بحث</button></div></div>
  <div class="card tw" style="margin-top:12px"><table><thead><tr><th>العضو</th><th>الباقة</th><th>الرتبة</th><th>آخر ظهور</th><th></th></tr></thead><tbody>${r.items.map((m) => `<tr data-id="${m.id}"><td><b>${esc(m.name)}</b><div class="small muted mono">${esc(m.email)}</div></td><td>${tierName(m.tier)}${m.tier_status === 'provisional' ? ' <span class="pill info">مبدئي</span>' : ''}<div class="small muted">${m.tier_until ? `لحد ${new Date(m.tier_until).toLocaleDateString('ar-EG')}` : ''}</div></td><td>${m.rank.emoji} ${m.rank.ar}<div class="small muted">${m.xp} XP</div></td><td class="small">${ago(m.last_seen)}</td>
  <td><select data-tier><option value="">تغيير الباقة…</option>${Object.keys(TIERS).map((t) => `<option value="${t}">${tierName(t)}</option>`).join('')}</select><div class="row" style="margin-top:6px"><button type="button" class="btn s" data-pen="warning">إنذار</button><button type="button" class="btn s" data-pen="mute">كتم ساعة</button><button type="button" class="btn s d" data-pen="ban">حظر يوم</button><button type="button" class="btn s" data-pen="clear">شيل العقوبات</button></div></td></tr>`).join('')}</tbody></table>${r.items.length ? '' : '<div class="empty">مفيش أعضاء</div>'}</div>`;
  $('#go').onclick = () => (location.hash = `#/members?q=${encodeURIComponent($('#q').value)}`);
  v.querySelectorAll('[data-tier]').forEach((s) => (s.onchange = async () => { if (!s.value) return; const id = s.closest('tr').dataset.id; const next = s.value; const days = next === 'free' ? 0 : Number(prompt('عدد الأيام:', '30')); if (next !== 'free' && !days) { s.value = ''; return; } if (!confirm(`تأكيد تغيير الباقة لـ ${tierName(next)}؟`)) { s.value = ''; return; } try { await post(`/api/v2/admin/members/${id}/tier`, { tier: next, days }); toast('اتغيرت ✅'); render(); } catch (e) { s.value = ''; toast(`⚠️ ${e.message}`); } }));
  v.querySelectorAll('[data-pen]').forEach((b) => (b.onclick = async () => { const id = b.closest('tr').dataset.id; const reason = prompt('السبب:', 'قرار الإدارة'); if (reason === null) return; try { await post(`/api/v2/admin/members/${id}/penalty`, { action: b.dataset.pen, reason, minutes: b.dataset.pen === 'ban' ? 1440 : 60 }); toast('تم ✅'); } catch (e) { toast(`⚠️ ${e.message}`); } }));
};

VIEWS.codes = async (v) => {
  const r = await api('/api/v2/admin/codes');
  v.innerHTML = `<div class="card"><b>🎟️ كود جديد</b><div class="grid g4" style="margin-top:10px">
    <div><label>الكود</label><input class="input mono" id="c" placeholder="SAFQA20"></div>
    <div><label>النوع</label><select id="k"><option value="percent">خصم %</option><option value="fixed">خصم بالجنيه</option><option value="upgrade">ترقية مجانية</option></select></div>
    <div><label>القيمة (% أو جنيه)</label><input class="input" id="val" type="number" value="20"></div>
    <div><label>باقة الترقية / أيام</label><div class="row"><select id="ut" style="flex:1">${Object.keys(TIERS).filter((t) => t !== 'free').map((t) => `<option value="${t}">${tierName(t)}</option>`).join('')}</select><input class="input" id="ud" type="number" value="7" style="width:80px"></div></div>
    <div><label>ينتهي في</label><input class="input" id="exp" type="date"></div>
    <div><label>أقصى عدد استخدام</label><input class="input" id="max" type="number" placeholder="بلا حد"></div>
    <div><label>مرات لكل عضو</label><input class="input" id="pu" type="number" value="1"></div>
    <div><label>للباقات (فاضي = الكل)</label><div class="row small">${['silver', 'gold', 'diamond'].map((t) => `<label style="display:inline-flex;gap:4px"><input type="checkbox" value="${t}" class="tt">${tierName(t)}</label>`).join('')}</div></div>
  </div><div class="row" style="margin-top:10px"><input class="input" id="note" placeholder="ملاحظة داخلية (اختياري)" style="flex:1"><button type="button" class="btn p" id="save">حفظ الكود</button></div></div>
  <div class="card tw" style="margin-top:12px"><table><thead><tr><th>الكود</th><th>النوع</th><th>الاستخدام</th><th>الصلاحية</th><th>الحالة</th><th></th></tr></thead><tbody>${r.items.map((c) => `<tr data-code="${esc(c.code)}"><td class="mono"><b>${esc(c.code)}</b><div class="small muted">${esc(c.note || '')}</div></td><td>${c.kind === 'percent' ? `خصم ${c.value}%` : c.kind === 'fixed' ? `خصم ${c.value} ج` : `ترقية ${tierName(c.upgrade_tier)} ${c.upgrade_days} يوم`}<div class="small muted">${c.tiers.length ? c.tiers.map(tierName).join('، ') : 'كل الباقات'}</div></td><td>${c.uses}/${c.max_uses ?? '∞'}</td><td class="small">${c.expires_at ? new Date(c.expires_at).toLocaleDateString('ar-EG') : 'مفتوح'}</td><td><button type="button" role="switch" aria-checked="${(c.active) ? 'true' : 'false'}" class="switch ${c.active ? 'on' : ''}" data-toggle aria-label="تفعيل أو إيقاف الكود ${esc(c.code)}"></button></td><td><button type="button" class="btn s d" data-del>حذف</button></td></tr>`).join('')}</tbody></table>${r.items.length ? '' : '<div class="empty">مفيش أكواد لسه</div>'}</div>`;
  $('#save').onclick = async () => {
    try { await post('/api/v2/admin/codes', { code: $('#c').value, kind: $('#k').value, value: Number($('#val').value), upgradeTier: $('#ut').value, upgradeDays: Number($('#ud').value), expiresAt: $('#exp').value ? new Date(`${$('#exp').value}T23:59:59+02:00`).toISOString() : null, maxUses: $('#max').value ? Number($('#max').value) : null, perUser: Number($('#pu').value) || 1, tiers: [...v.querySelectorAll('.tt:checked')].map((x) => x.value), note: $('#note').value }); toast('الكود اتحفظ ✅'); render(); } catch (e) { toast(e.message); }
  };
  v.querySelectorAll('[data-toggle]').forEach((b) => (b.onclick = async () => { const code = b.closest('tr').dataset.code; const c = r.items.find((x) => x.code === code); try { await post('/api/v2/admin/codes', { code: c.code, kind: c.kind, value: c.value, tiers: c.tiers, expiresAt: c.expires_at, maxUses: c.max_uses, perUser: c.per_user, upgradeTier: c.upgrade_tier, upgradeDays: c.upgrade_days, note: c.note, active: !c.active }); render(); } catch (e) { toast(`⚠️ ${e.message}`); } }));
  v.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => { const code = b.closest('tr').dataset.code; if (!confirm(`حذف الكود ${code}؟`)) return; try { await api(`/api/v2/admin/codes/${encodeURIComponent(code)}`, { method: 'DELETE' }); render(); } catch (e) { toast(`⚠️ ${e.message}`); } }));
};

VIEWS.moderation = async (v) => {
  const r = await api('/api/v2/admin/moderation');
  const act = { warning: ['إنذار', 'warn'], mute: ['كتم', 'warn'], ban: ['حظر', 'bad'] };
  v.innerHTML = `<div class="row" style="margin-bottom:10px"><span class="muted small">العقوبات بتتطبق تلقائي من وكلاء القانون (قواعد أوفلاين + تصنيف بالذكاء الاصطناعي) وكل عقوبة مكتوب فيها رقم المادة.</span><span class="sp"></span><button type="button" class="btn s" id="judge">⚖️ خلّي القاضية سلمى تحكم في التظلمات دلوقتي</button></div>
  <div class="card tw"><table><thead><tr><th>العضو</th><th>العقوبة</th><th>المواد والسبب</th><th>التظلم</th><th></th></tr></thead><tbody>${r.items.map((p) => `<tr data-id="${p.id}"><td><b>${esc(p.user_name || '—')}</b><div class="small muted">${ago(p.created_at)} · ${esc(p.where_ || '')}</div></td><td><span class="pill ${(act[p.action] || ['', 'mut'])[1]}">${esc((act[p.action] || [p.action])[0])}</span><div class="small muted">${p.until ? `لحد ${new Date(p.until).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' })}` : ''}</div><div class="small muted">${esc(p.agent_id)} · ${esc(p.source)}</div></td><td>${p.rules.map((x) => `<span class="pill info">م ${esc(x)}</span>`).join(' ')}<div class="small">${esc(p.reason)}</div><div class="small muted">«${esc((p.evidence || '').slice(0, 120))}»</div></td><td class="small">${p.appeal_text ? `<div>«${esc(p.appeal_text)}»</div>${p.appeal_status ? `<span class="pill ${p.appeal_status === 'accepted' ? 'ok' : p.appeal_status === 'pending' ? 'warn' : 'bad'}">${{ pending: 'مستني', accepted: 'اتقبل', rejected: 'اترفض' }[p.appeal_status]}</span>` : ''}<div class="muted">${esc(p.appeal_reply || '')}</div>` : '—'}</td><td>${p.appeal_status === 'pending' ? '<button type="button" class="btn s p" data-ap="1">قبول</button> <button type="button" class="btn s d" data-ap="0">رفض</button>' : ''}</td></tr>`).join('')}</tbody></table>${r.items.length ? '' : '<div class="empty">مفيش عقوبات — المجتمع محترم 👏</div>'}</div>`;
  $('#judge').onclick = async () => { try { const j = await post('/api/v2/admin/moderation/judge'); toast(`اتحكم في ${j.judged} تظلم`); render(); } catch (e) { toast(`⚠️ ${e.message}`); } };
  v.querySelectorAll('[data-ap]').forEach((b) => (b.onclick = async () => { try { await post(`/api/v2/admin/moderation/${b.closest('tr').dataset.id}/appeal`, { accept: b.dataset.ap === '1', reply: prompt('رد الإدارة (اختياري):') || '' }); render(); } catch (e) { toast(`⚠️ ${e.message}`); } }));
};

VIEWS.content = async (v) => {
  const type = new URLSearchParams(location.hash.split('?')[1]).get('t') || 'posts';
  const r = await api(`/api/v2/admin/content?type=${type}`);
  const one = { posts: 'post', comments: 'comment', messages: 'message', reviews: 'review' }[type];
  v.innerHTML = `<div class="tabs">${[['posts', 'المنشورات'], ['comments', 'التعليقات'], ['messages', 'الدردشة'], ['reviews', 'التقييمات']].map(([id, t]) => `<button type="button" class="${type === id ? 'on' : ''}" data-href="#/content?t=${id}">${t}</button>`).join('')}</div>
  <div class="grid">${r.items.map((x) => { const a = r.authors[x.author_id] || {}; return `<div class="card" data-id="${x.id}"><div class="row"><b>${esc(a.name || x.author_id)}</b>${a.ai ? '<span class="pill info">🤖 وكيل ذكي</span>' : ''}<span class="muted small">${ago(x.created_at)}${x.room_id ? ` · ${esc(x.room_id)}` : ''}${x.group_id ? ` · ${esc(x.group_id)}` : ''}</span><span class="sp"></span><span class="pill ${x.status === 'visible' ? 'ok' : 'bad'}">${esc(x.status)}</span></div><p style="white-space:pre-wrap;margin:8px 0">${x.stars ? '⭐'.repeat(x.stars) + '<br>' : ''}${esc(x.text)}</p><div class="row">${x.status === 'visible' ? '<button type="button" class="btn s d" data-st="hidden">إخفاء</button>' : '<button type="button" class="btn s" data-st="visible">إظهار</button>'}${type === 'posts' ? `<button type="button" class="btn s" data-pin>${x.pinned ? '📌 فك التثبيت' : '📌 تثبيت'}</button>` : ''}</div></div>`; }).join('') || '<div class="card empty">مفيش محتوى</div>'}</div>`;
  v.querySelectorAll('[data-st]').forEach((b) => (b.onclick = async () => { try { await post(`/api/v2/admin/content/${one}/${b.closest('[data-id]').dataset.id}/${b.dataset.st}`); render(); } catch (e) { toast(`⚠️ ${e.message}`); } }));
  v.querySelectorAll('[data-pin]').forEach((b) => (b.onclick = async () => { try { await post(`/api/v2/admin/posts/${b.closest('[data-id]').dataset.id}/pin`); render(); } catch (e) { toast(`⚠️ ${e.message}`); } }));
};

const MOODS = { happy: 'مبسوط 😊', excited: 'متحمس 🚀', focused: 'مركز 🎯', strict: 'صارم 😤', worried: 'قلقان 😟', sleepy: 'نعسان 😴', proud: 'فخور 😎', playful: 'رايق 😜' };
VIEWS.agents = async (v) => {
  const r = await api('/api/v2/admin/agents');
  const teams = [...new Set(r.items.map((a) => a.team))];
  const usage = {}; for (const u of r.usage) (usage[u.day] ??= 0), (usage[u.day] += u.calls);
  const days = Object.entries(usage).slice(0, 14).reverse();
  const mx = Math.max(1, ...days.map((d) => d[1]));
  v.innerHTML = `<div class="grid g2"><div class="card"><b>🧠 الموديلات</b><div class="small muted" style="margin-top:6px">الدردشة: <span class="mono">${esc(r.models.chat)}</span><br>الاحتياطي: <span class="mono">${esc(r.models.fallback)}</span><br>قراءة الإيصالات: <span class="mono">${esc(r.models.vision)}</span></div></div>
  <div class="card"><div class="row"><b>📈 استهلاك Workers AI</b><span class="sp"></span><span class="small muted">فاضل النهارده ${Number(r.left || 0)}/${Number(r.budget || 0)}</span></div><div class="bar" style="margin-top:10px">${days.map(([d, n]) => `<i title="${esc(d)}: ${Number(n)}" style="height:${(n / mx) * 100}%"></i>`).join('')}</div><div class="small muted">لما الحصة المجانية تخلص الوكلاء بيكملوا بالمحرك الأوفلاين تلقائي.</div></div></div>
  ${teams.map((t) => `<h3 style="margin:18px 0 8px">${esc(t)}</h3><div class="grid g2">${r.items.filter((a) => a.team === t).map((a) => `<div class="card" data-id="${esc(a.id)}"><div class="agent"><div class="av">${esc(Array.from(a.emoji || '🤖')[0] || '🤖')}</div><div><b>${esc(a.name)}</b> <span class="pill info">🤖 AI</span><div class="small muted">${esc(a.title)}</div></div><span class="sp"></span><button type="button" role="switch" aria-checked="${(a.config?.enabled === 0) ? 'false' : 'true'}" class="switch ${a.config?.enabled === 0 ? '' : 'on'}" aria-label="تفعيل ${esc(a.name)}" data-en></button></div>
  <div class="row" style="margin-top:10px"><select data-mood style="max-width:180px"><option value="">المزاج التلقائي</option>${Object.entries(MOODS).map(([k, l]) => `<option value="${k}" ${a.config?.mood === k ? 'selected' : ''}>${l}</option>`).join('')}</select><button type="button" class="btn s" data-test>💬 جرّبه</button><button type="button" class="btn s" data-logs>📜 السجل</button></div>
  <textarea data-persona rows="2" style="margin-top:8px" placeholder="شخصية مخصصة (اختياري): ${esc(a.persona)}">${esc(a.config?.persona || '')}</textarea><div class="row" style="margin-top:6px"><button type="button" class="btn s p" data-save>حفظ الشخصية</button></div><div data-out class="small" style="margin-top:8px;white-space:pre-wrap"></div></div>`).join('')}</div>`).join('')}`;
  const id = (b) => encodeURIComponent(b.closest('[data-id]').dataset.id);
  v.querySelectorAll('[data-en]').forEach((b) => (b.onclick = async () => { const on = !b.classList.contains('on'); try { await post(`/api/v2/admin/agents/${id(b)}`, { enabled: on }); b.classList.toggle('on', on); toast(on ? 'الوكيل اشتغل ✅' : 'الوكيل وقف ⏸️'); } catch (e) { toast(`⚠️ ${e.message}`); } }));
  v.querySelectorAll('[data-mood]').forEach((s) => (s.onchange = async () => { try { await post(`/api/v2/admin/agents/${id(s)}`, { mood: s.value || null }); toast('المزاج اتغير'); } catch (e) { toast(`⚠️ ${e.message}`); } }));
  v.querySelectorAll('[data-save]').forEach((b) => (b.onclick = async () => { try { await post(`/api/v2/admin/agents/${id(b)}`, { persona: b.closest('[data-id]').querySelector('[data-persona]').value }); toast('اتحفظ ✅'); } catch (e) { toast(`⚠️ ${e.message}`); } }));
  v.querySelectorAll('[data-test]').forEach((b) => (b.onclick = async () => { const q = prompt('اسأل الوكيل:', 'إيه أحسن عرض النهارده؟'); if (!q) return; const out = b.closest('[data-id]').querySelector('[data-out]'); out.innerHTML = '<span class="spin"></span>'; try { const r2 = await post(`/api/v2/admin/agents/${id(b)}/test`, { message: q }); out.textContent = `${r2.text}\n— ${r2.ai ? r2.model : 'أوفلاين'}`; } catch (e) { out.textContent = `⚠️ ${e.message}`; } }));
  v.querySelectorAll('[data-logs]').forEach((b) => (b.onclick = async () => { const out = b.closest('[data-id]').querySelector('[data-out]'); try { const l = await api(`/api/v2/admin/agents/logs?agent=${id(b)}`); out.innerHTML = l.items.slice(0, 8).map((x) => `<div style="border-top:1px solid var(--line);padding:6px 0"><span class="muted">${ago(x.at)} · ${esc(x.kind)} · ${esc(x.model)}${x.fallback ? ' · أوفلاين' : ''}</span><br>${esc(x.output)}</div>`).join('') || 'مفيش سجل لسه'; } catch (e) { out.textContent = `⚠️ ${e.message}`; } }));
};

VIEWS.catalog = async (v) => {
  const [meta, hd] = await Promise.all([
    api('/api/v5/meta').catch(() => null),
    api('/api/v5/home-deals').catch(() => null),
  ]);
  const stores = [...(meta?.stores || [])].sort((a, b) => (b.products || 0) - (a.products || 0));
  const activeStores = stores.filter((x) => (x.products || 0) > 0).length;
  const best = hd?.best || [];
  v.innerHTML = `<div class="grid g4">
      <div class="card kpi"><span class="e">🛒</span><div class="v">${fmt(meta?.products || 0)}</div><div class="l">منتج حي في Turso</div></div>
      <div class="card kpi"><span class="e">🏷️</span><div class="v">${fmt(meta?.offers || 0)}</div><div class="l">عرض سعر مجمّع</div></div>
      <div class="card kpi"><span class="e">🏬</span><div class="v">${activeStores}/${stores.length}</div><div class="l">متاجر مصرية نشطة</div></div>
      <div class="card kpi"><span class="e">🔥</span><div class="v">${hd?.stats?.maxDiscountPct ? `${hd.stats.maxDiscountPct}%` : '—'}</div><div class="l">أكبر خصم معلن الآن</div></div>
    </div>
    <div class="card tw" style="margin-top:12px">
      <div class="row" style="margin-bottom:8px"><b>🏬 حالة المتاجر الحية</b><span class="sp"></span><button type="button" class="btn s" id="wakeAvail">📦 فحص المتاجر الفارغة</button></div>
      <table><thead><tr><th>المتجر</th><th>الدومين</th><th>المنتجات</th><th>الحالة</th></tr></thead><tbody>${stores.map((st) => `<tr><td><b>${esc(st.nameAr || st.slug)}</b> <span class="small muted">${esc(st.nameEn || '')}</span></td><td class="small mono">${esc(st.domain || '—')}</td><td><b>${fmt(st.products || 0)}</b></td><td>${(st.products || 0) > 0 ? '<span class="pill ok">نشط</span>' : '<span class="pill warn">فارغ (0)</span>'}</td></tr>`).join('')}</tbody></table>
    </div>
    <div class="card tw" style="margin-top:12px">
      <div class="row" style="margin-bottom:8px"><b>🔥 أقوى العروض المعروضة على الصفحة الرئيسية الآن</b><span class="sp"></span><span class="small muted">${hd?.at ? `تحديث ${ago(hd.at)}` : ''}</span></div>
      <table><thead><tr><th>المنتج</th><th>السعر الحالي</th><th>قبل الخصم</th><th>المتجر</th></tr></thead><tbody>${best.map((p) => `<tr><td><a href="${SITE}/p/${esc(p.id)}" target="_blank" rel="noopener noreferrer">${esc(p.titleAr || p.titleEn)}</a></td><td><b>${fmt(p.bestOffer?.priceEgp || p.lowestPriceEgp)} ج</b></td><td class="small muted">${p.bestOffer?.listPriceEgp ? `${fmt(p.bestOffer.listPriceEgp)} ج` : '—'}</td><td class="small">${esc(p.bestOffer?.store?.nameAr || '')}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">مفيش عروض دلوقتي</td></tr>'}</tbody></table>
    </div>`;
  const wa = $('#wakeAvail');
  if (wa) wa.onclick = async () => { try { await post('/api/v2/hub/org/run', { agent: 'availability' }); toast('تم تشغيل مراقب التوفر لفحص المتاجر ✅'); } catch (e) { toast(`⚠️ ${e.message}`); } };
};

VIEWS.broadcast = async (v) => {
  const r = await api('/api/v2/admin/announcements');
  v.innerHTML = `<div class="card"><b>📣 إعلان جديد</b><div class="col" style="margin-top:10px"><input class="input" id="t" placeholder="العنوان"><textarea id="b" rows="3" placeholder="نص الإعلان"></textarea><div class="row"><select id="l" style="max-width:160px"><option value="info">معلومة</option><option value="deal">عرض 🔥</option><option value="warn">تنبيه ⚠️</option></select><label style="display:inline-flex;gap:6px;margin:0"><input type="checkbox" id="tg"> ابعته كمان لمشتركين تيليجرام</label><span class="sp"></span><button type="button" class="btn g" id="send">نشر</button></div></div></div>
  <div class="grid" style="margin-top:12px">${r.items.map((a) => `<div class="card" data-id="${a.id}"><div class="row"><b>${esc(a.title)}</b><span class="pill mut">${esc(a.level)}</span><span class="sp"></span><span class="muted small">${ago(a.created_at)}</span><button type="button" role="switch" aria-checked="${(a.active) ? 'true' : 'false'}" class="switch ${a.active ? 'on' : ''}" data-tg aria-label="تفعيل أو إيقاف الإعلان ${esc(a.title)}"></button></div><p class="muted">${esc(a.body)}</p></div>`).join('') || '<div class="card empty">مفيش إعلانات</div>'}</div>`;
  $('#send').onclick = async () => { if (!$('#t').value || !$('#b').value) return toast('اكتب العنوان والنص'); if ($('#tg').checked && !confirm('هيتبعت لكل مشتركين تيليجرام. متأكد؟')) return; try { await post('/api/v2/admin/announcements', { title: $('#t').value, body: $('#b').value, level: $('#l').value, telegram: $('#tg').checked }); toast('اتنشر ✅'); render(); } catch (e) { toast(`⚠️ ${e.message}`); } };
  v.querySelectorAll('[data-tg]').forEach((b) => (b.onclick = async () => { try { await post(`/api/v2/admin/announcements/${b.closest('[data-id]').dataset.id}/toggle`); render(); } catch (e) { toast(`⚠️ ${e.message}`); } }));
};

VIEWS.settings = async (v) => {
  const r = await api('/api/v2/admin/settings');
  v.innerHTML = `<div class="grid g2"><div class="card"><b>💳 إنستاباي</b><div class="row" style="margin-top:10px"><img src="/instapay-qr.jpg" decoding="async" style="width:120px;border-radius:12px;background:#fff" alt="QR"><div class="col"><span class="mono">${esc(r.pay.address)}</span><a href="${esc(r.pay.link)}" target="_blank" rel="noopener noreferrer">${esc(r.pay.link)}</a><span class="small muted">ده العنوان اللي بيظهر للأعضاء في صفحة الدفع.</span></div></div></div>
  <div class="card"><b>✈️ تيليجرام</b><p class="muted">${r.telegram ? 'البوت @SafqaDealsBot شغال ✅' : 'مش متوصل'}</p><div class="row"><button type="button" class="btn s" id="wh">إعادة تسجيل الـ Webhook</button><button type="button" class="btn s" id="dg">ابعت الملخص اليومي دلوقتي</button></div></div>
  <div class="card"><b>🔗 روابط</b><div class="col small" style="margin-top:8px"><a href="${SITE}" target="_blank" rel="noopener noreferrer">الموقع</a><a href="${API}/api/v2/status" target="_blank" rel="noopener noreferrer">حالة الباك إند</a><a href="https://t.me/SafqaDealsBot" target="_blank" rel="noopener noreferrer">بوت تيليجرام</a><a href="https://github.com/Omar08263/safqa/blob/main/docs/backend.md" target="_blank" rel="noopener noreferrer">توثيق الباك إند</a></div></div></div>
  <div class="card tw" style="margin-top:12px"><b>📜 سجل الإدارة</b><table><tbody>${r.audit.map((a) => `<tr><td class="small">${ago(a.at)}</td><td>${esc(a.action)}</td><td class="small mono">${esc(a.detail)}</td><td class="small muted">${esc(a.admin)}</td></tr>`).join('')}</tbody></table></div>`;
  $('#wh').onclick = async () => { try { const j = await post('/api/v2/admin/telegram/setup'); toast(j.webhook ? 'الـ Webhook اتسجل ✅' : '⚠️ فشل'); } catch (e) { toast(`⚠️ ${e.message}`); } };
  $('#dg').onclick = async () => { if (!confirm('ابعت الملخص لكل المشتركين دلوقتي؟')) return; try { const j = await post('/api/v2/admin/telegram/digest'); toast(`اتحط في الطابور لـ ${j.queued} مشترك`); } catch (e) { toast(`⚠️ ${e.message}`); } };
};

let opsHistory = [];
try { const _oh = JSON.parse(sessionStorage.getItem('adm.ops') || '[]'); if (Array.isArray(_oh)) opsHistory = _oh; } catch { opsHistory = []; }
VIEWS.ops = async (v) => {
  v.innerHTML = `<div class="card chat"><div class="msgs" id="msgs"></div><div class="row" style="margin-top:10px"><input class="input" id="m" placeholder="اسأل المهندس عادل عن حالة الموقع أو اطلب منه يعمل حاجة…" style="flex:1"><button type="button" class="btn p" id="s">إرسال</button></div>
  <div class="row small" style="margin-top:8px">${['إيه الوضع النهارده؟', 'في مدفوعات محتاجة مراجعة؟', 'اعمل كود خصم 15% للذهبي لمدة أسبوع لـ 50 استخدام', 'مين الوكلاء اللي اشتغلوا أكتر؟'].map((q) => `<button type="button" class="btn s" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div></div>`;
  const box = $('#msgs');
  const draw = () => { box.innerHTML = opsHistory.map((m, i) => `<div class="msg ${m.role === 'user' ? 'u' : 'a'}">${esc(m.content)}${m.action ? `<div class="act"><b>${m.destructive ? '⚠️ أمر محتاج تأكيدك' : '⚡ اتنفذ'}:</b> <span class="mono">${esc(m.action.name)}</span><div class="mono small">${esc(JSON.stringify(m.action.args))}</div>${m.destructive && !m.done ? `<div class="row" style="margin-top:6px"><button type="button" class="btn s p" data-ok="${i}">تأكيد التنفيذ</button><button type="button" class="btn s" data-no="${i}">إلغاء</button></div>` : m.done ? `<div class="small">${esc(m.done)}</div>` : ''}</div>` : ''}${m.role === 'assistant' ? `<div class="small muted" style="margin-top:4px">🤖 ${m.ai === false ? 'أوفلاين' : 'وكيل ذكاء اصطناعي'}</div>` : ''}</div>`).join('') || '<div class="empty">أنا المهندس عادل 🛠️ (وكيل ذكاء اصطناعي). بشوف بيانات الموقع الحقيقية وأقدر أنفّذ أوامر آمنة، والأوامر المهمة بستنى تأكيدك.</div>'; box.scrollTop = box.scrollHeight; try { sessionStorage.setItem('adm.ops', JSON.stringify(opsHistory.slice(-30))); } catch {}
    box.querySelectorAll('[data-ok]').forEach((b) => (b.onclick = async () => { const m = opsHistory[b.dataset.ok]; try { await post('/api/v2/admin/ops/confirm', m.action); m.done = '✅ اتنفذ'; } catch (e) { m.done = `❌ ${e.message}`; } draw(); }));
    box.querySelectorAll('[data-no]').forEach((b) => (b.onclick = () => { opsHistory[b.dataset.no].done = 'اتلغى'; draw(); })); };
  const send = async (text) => { if (!text.trim()) return; opsHistory.push({ role: 'user', content: text }); draw(); $('#m').value = ''; box.insertAdjacentHTML('beforeend', '<div class="msg a"><span class="spin"></span></div>');
    try { const r = await post('/api/v2/admin/ops', { message: text, history: opsHistory.slice(-9, -1).map(({ role, content }) => ({ role, content })) }); opsHistory.push({ role: 'assistant', content: r.reply, action: r.action, destructive: r.needsConfirm, done: r.executed ? (r.executed.error ? `❌ ${r.executed.error}` : '✅ اتنفذ') : null, ai: r.ai }); } catch (e) { opsHistory.push({ role: 'assistant', content: `⚠️ ${e.message}` }); } draw(); };
  $('#s').onclick = () => send($('#m').value); $('#m').onkeydown = (e) => e.key === 'Enter' && send($('#m').value);
  v.querySelectorAll('[data-q]').forEach((b) => (b.onclick = () => send(b.dataset.q)));
  draw();
};

const LEGACY_PAGES = [];
installHub({ PAGES: LEGACY_PAGES, VIEWS, api, post, esc, fmt, ago, toast });
installOwner({ PAGES: LEGACY_PAGES, VIEWS, api, post, esc, fmt, ago, toast });
installBrain({ PAGES: LEGACY_PAGES, VIEWS, api, post, esc, ago, toast });
installOpsTeam({ PAGES: LEGACY_PAGES, VIEWS, api, post, esc, ago, toast });
installOrg({ PAGES: LEGACY_PAGES, VIEWS, api, post, esc, ago, toast });
installNexus({ PAGES: LEGACY_PAGES, VIEWS, api, post, esc, ago, toast });
installAgentRoom({ PAGES: LEGACY_PAGES, VIEWS, api, post, esc, ago, toast });
installOffline({ PAGES: LEGACY_PAGES, VIEWS, api, post, esc, ago, toast });
installSystems({ PAGES: LEGACY_PAGES, VIEWS, api, post, esc, ago, toast });
installConnections({ PAGES: LEGACY_PAGES, VIEWS, api, post, esc, ago, toast });
installGovernance({ PAGES: LEGACY_PAGES, VIEWS, api, post, esc, fmt, ago, toast });
installCommunity({ PAGES: LEGACY_PAGES, VIEWS, api, post, esc, ago, toast });
installNews({ PAGES: LEGACY_PAGES, VIEWS, api, post, esc, toast });
installSecurity({ PAGES: LEGACY_PAGES, VIEWS, api, post, esc, ago, toast });
installTrust({ PAGES: LEGACY_PAGES, VIEWS, api, post, esc, ago, toast });
PAGES.length = 0;
PAGES.push(...UNIFIED_PAGES);
installUnifiedCenters({ VIEWS, api, post, esc, fmt, toast });
// Tabs use data-href instead of inline onclick (strict CSP: no inline script).
document.addEventListener('click', (e) => { const t = e.target.closest?.('[data-href]'); if (t) location.hash = t.dataset.href; });
installTaps();
// The Android app bundles the Hub in the APK (apps/native): no service worker there.
if ('serviceWorker' in navigator && !window.Capacitor?.isNativePlatform?.()) navigator.serviceWorker.register('/sw.js').catch(() => 0);
document.addEventListener('click', (e) => {
  const sw = e.target.closest?.('button.switch[role="switch"]');
  if (sw) queueMicrotask(() => { if (sw.isConnected) sw.setAttribute('aria-checked', String(sw.classList.contains('on'))); });
});
await completeLogin();
render();
setInterval(async () => {
  if (!store.a || document.hidden) return;
  try {
    const s = await api('/api/v2/admin/stats');
    const prevPay = counts['commerce-center'] || 0;
    const n = { 'commerce-center': s.paymentsPending || 0, 'governance-center': s.appealsPending || 0 };
    if (n['commerce-center'] > prevPay) toast('💳 في دفع جديد محتاج مراجعة');
    counts = n;
    for (const [id, c] of Object.entries(n)) {
      const a = document.querySelector(`.nav a[href="#/${id}"]`);
      if (!a) continue;
      let b = a.querySelector('.badge');
      if (c > 0) { if (!b) { b = document.createElement('span'); b.className = 'badge'; a.append(b); } b.textContent = String(c); }
      else if (b) b.remove();
    }
  } catch {}
}, 60_000);
