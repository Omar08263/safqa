// ⚡ «عروض لايف» client (2026-12-09). Realtime path, fastest first:
//   1. last copy from this device (localStorage) → row on first render;
//   2. GET /api/v5/live-deals (edge micro-cache 2 s, DO-backed);
//   3. WebSocket /api/v5/live-deals/ws → every new deal arrives the moment the edge detects it;
//   4. if the socket cannot stay up: short-poll every 20 s, revalidated by ETag (304 = nothing new, no body).
import { useEffect, useRef, useState } from 'react';
import { EDGE_URL } from '../../lib/auth-tokens';

import { isNewDeal, mergeDeals, type LiveDeal, type LiveStatus } from './live-core';
export { isNewDeal, mergeDeals, NEW_BADGE_H, type LiveDeal, type LiveProof, type LiveStatus } from './live-core';

const CACHE = 'safqa.live.v1';
const NOTIFY = 'safqa.live.notify';
// ⚡ early-live badge holders: a short signed ticket (GET /api/v5/live-deals/early, asked only when signed in)
// lets this browser see new live deals during the head start, before everyone else.
const EARLY = 'safqa.live.early';
export const earlyListeners = new Set<(on: boolean, min: number) => void>();
let earlyState = { on: false, min: 0 };
export const earlyInfo = () => earlyState;
function earlyTicket(): string | null {
  try { const v = JSON.parse(localStorage.getItem(EARLY) ?? 'null'); return v?.ticket && Number(v.exp) > Date.now() + 60_000 ? String(v.ticket) : null; } catch { return null; }
}
async function loadEarly(): Promise<string | null> {
  const have = earlyTicket();
  if (have) { earlyState = { on: true, min: earlyState.min }; return have; }
  let tok: string | null = null; try { tok = localStorage.getItem('safqa.access'); } catch { /* */ }
  if (!tok) return null;
  try {
    const r = await fetch(`${EDGE_URL}/api/v5/live-deals/early`, { headers: { authorization: `Bearer ${tok}` }, credentials: 'omit', signal: AbortSignal.timeout?.(8000) });
    if (!r.ok) return null;
    const j = (await r.json()) as { early: boolean; ticket?: string; headStartMin?: number };
    if (!j.early || !j.ticket) { try { localStorage.removeItem(EARLY); } catch { /* */ } return null; }
    const exp = Number(j.ticket.split('.')[0]) || Date.now() + 3_600_000;
    try { localStorage.setItem(EARLY, JSON.stringify({ ticket: j.ticket, exp })); } catch { /* */ }
    earlyState = { on: true, min: Number(j.headStartMin ?? 10) };
    for (const l of earlyListeners) l(true, earlyState.min);
    return j.ticket;
  } catch { return null; }
}
const read = (): { seq: number; deals: LiveDeal[] } | null => { try { const v = JSON.parse(localStorage.getItem(CACHE) ?? 'null'); return v?.deals ? v : null; } catch { return null; } };
const save = (seq: number, deals: LiveDeal[]) => { try { localStorage.setItem(CACHE, JSON.stringify({ seq, deals: deals.slice(0, 30).map(({ arrivedAt: _a, ...d }) => d) })); } catch { /* quota */ } };

export const notifyOptIn = () => { try { return localStorage.getItem(NOTIFY) === '1' && typeof Notification !== 'undefined' && Notification.permission === 'granted'; } catch { return false; } };
export async function setNotify(on: boolean): Promise<boolean> {
  try {
    if (!on) { localStorage.removeItem(NOTIFY); return false; }
    if (typeof Notification === 'undefined') return false;
    const p = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    if (p !== 'granted') return false;
    localStorage.setItem(NOTIFY, '1'); return true;
  } catch { return false; }
}
/** Only allow same-origin relative paths (/...) or https://safqaeg.pages.dev (blocks XSS & open redirects). */
const DEFAULT_NAV_ORIGIN = 'https://safqaeg.pages.dev';
const ALLOWED_NAV_ORIGINS = new Set([DEFAULT_NAV_ORIGIN]);
const SAFE_PATH_RE = /^\/[A-Za-z0-9/_-]*$/;
export function safeNavPath(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s || s.startsWith('//') || s.startsWith('/\\')) return null;
  const isRel = s.startsWith('/');
  try {
    const base = typeof location !== 'undefined' && location.origin ? location.origin : DEFAULT_NAV_ORIGIN;
    const u = isRel ? new URL(s, base) : new URL(s);
    if (!isRel && u.protocol !== 'https:') return null;
    if (!isRel && !ALLOWED_NAV_ORIGINS.has(u.origin) && u.origin !== base) return null;
    if (isRel && u.origin !== base) return null;
    if (!SAFE_PATH_RE.test(u.pathname)) return null;
    // Reconstruct a new relative path string so static analyzers see a validated origin-free target.
    const cleanPath = `/${u.pathname.slice(1)}`;
    return `${cleanPath}${u.search}${u.hash}`;
  } catch {
    return null;
  }
}
export function safeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s) return null;
  if (s.startsWith('/') && !s.startsWith('//')) return s;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

/** In-site live toast for an auto-written note (real deal, template text). Self-contained, reduced-motion safe. */
function toast(txt: string, url?: string) {
  try {
    const safeUrl = safeNavPath(url);
    const isSafeRel = safeUrl !== null && safeUrl.startsWith('/') && !safeUrl.startsWith('//');
    document.getElementById('sf-note')?.remove();
    const a = document.createElement(isSafeRel ? 'a' : 'div'); a.id = 'sf-note'; a.setAttribute('role', 'status'); a.textContent = txt;
    if (isSafeRel && a instanceof HTMLAnchorElement) {
      a.setAttribute('href', safeUrl);
    }
    a.style.cssText = 'position:fixed;z-index:2147483000;left:12px;right:12px;bottom:max(16px,env(safe-area-inset-bottom));margin:auto;max-width:420px;padding:14px 16px;border-radius:16px;background:#14110b;color:#f4ead2;border:1px solid rgba(230,186,86,.55);box-shadow:0 12px 40px rgba(0,0,0,.45),0 0 24px rgba(230,186,86,.25);font:600 14px/1.6 "IBM Plex Sans Arabic",system-ui,sans-serif;direction:rtl;text-decoration:none;text-align:right';
    document.body.appendChild(a); setTimeout(() => a.remove(), 8000);
  } catch { /* noop */ }
}
function notify(d: LiveDeal) {
  if (!notifyOptIn() || !document.hidden) return;
  try {
    const target = safeNavPath(d.id ? `/p/${encodeURIComponent(String(d.id))}` : d.url);
    const icon = safeHttpUrl(d.img) ?? '/brand/icon-192.png';
    const n = new Notification(`⚡ ${d.proof === 'drop' ? `نزل ${Math.round(d.pct)}%` : d.proof === 'low' ? 'أقل سعر شفناه' : `أقل من متوسطه ${Math.round(d.pct)}%`} — ${d.storeAr}`, { body: `${d.t.slice(0, 90)}\n${Math.round(d.p).toLocaleString('en-US')} ج.م بدل ${Math.round(d.was).toLocaleString('en-US')}`, icon, tag: `live-${d.key}`, lang: 'ar', dir: 'rtl', data: { url: target ?? '/' } });
    n.onclick = () => { window.focus(); if (target && target.startsWith('/') && !target.startsWith('//')) location.assign(new URL(target, location.origin).pathname + new URL(target, location.origin).search + new URL(target, location.origin).hash); };
  } catch { /* some browsers only allow notifications from a service worker */ }
}

/** The same auto-written note as a system notification when the page is in the background (opted in only). */
function noteNotify(txt: string, url?: string) {
  if (!notifyOptIn() || !document.hidden) return;
  try {
    const target = safeNavPath(url);
    const n = new Notification('⚡ صفقة', { body: txt, icon: '/brand/icon-192.png', lang: 'ar', dir: 'rtl', data: { url: target ?? '/' } });
    n.onclick = () => { window.focus(); if (target && target.startsWith('/') && !target.startsWith('//')) location.assign(new URL(target, location.origin).pathname + new URL(target, location.origin).search + new URL(target, location.origin).hash); };
  } catch { /* some browsers only allow notifications from a service worker */ }
}

type W = { __sfqLive?: { latencies: number[]; status: LiveStatus; seq: number } };
const wsUrl = () => `${EDGE_URL.replace(/^http/, 'ws')}/api/v5/live-deals/ws`;

export function useLiveDeals() {
  const first = typeof window !== 'undefined' ? read() : null;
  const [deals, setDeals] = useState<LiveDeal[]>(first?.deals ?? []);
  const [status, setStatus] = useState<LiveStatus>('connecting');
  const [stats, setStats] = useState<{ today?: number; total?: number } | null>(null);
  const seqRef = useRef(first?.seq ?? 0);

  useEffect(() => {
    let dead = false; let ws: WebSocket | null = null; let poll: ReturnType<typeof setInterval> | null = null; let retry: ReturnType<typeof setTimeout> | null = null; let fails = 0;
    const w = window as unknown as W; w.__sfqLive = { latencies: [], status: 'connecting', seq: seqRef.current };
    const apply = (seq: number, add: LiveDeal[], live: boolean) => {
      if (dead) return;
      const now = Date.now();
      const fresh = add.filter((d) => (d.seq ?? 0) > seqRef.current);
      if (live) for (const d of fresh) { d.arrivedAt = now; w.__sfqLive!.latencies.push(now - Date.parse(d.detectedAt)); notify(d); }
      seqRef.current = Math.max(seqRef.current, seq); w.__sfqLive!.seq = seqRef.current;
      if (add.length) setDeals((cur) => { const m = mergeDeals(cur, add); save(seqRef.current, m); return m; });
    };
    const fetchFeed = async (since: number) => {
      // cache:'no-cache' = the browser revalidates with If-None-Match itself (ETag from the edge → 304, no body) —
      // no custom request header, so no CORS preflight on every poll.
      const et = earlyTicket();
      const r = await fetch(`${EDGE_URL}/api/v5/live-deals?since=${since}${et ? `&early=${encodeURIComponent(et)}` : ''}`, { credentials: 'omit', cache: 'no-cache', signal: AbortSignal.timeout?.(8000) });
      if (!r.ok) throw new Error(`live ${r.status}`);
      const j = (await r.json()) as { seq: number; deals: LiveDeal[]; stats?: { today?: number; total?: number } | null };
      if (j.stats) setStats(j.stats);
      apply(j.seq, j.deals ?? [], since > 0);
    };
    const setS = (s: LiveStatus) => { if (!dead) { setStatus(s); w.__sfqLive!.status = s; } };
    const startPoll = () => {
      if (poll) return; setS('polling');
      poll = setInterval(() => { if (!document.hidden) fetchFeed(seqRef.current).catch(() => setS('offline')); }, 20_000);
    };
    const connect = () => {
      if (dead || typeof WebSocket === 'undefined') { startPoll(); return; }
      const et = earlyTicket();
      try { ws = new WebSocket(wsUrl() + (et ? `?early=${encodeURIComponent(et)}` : '')); } catch { startPoll(); return; }
      let ping: ReturnType<typeof setInterval> | null = null;
      ws.onopen = () => { fails = 0; if (poll) { clearInterval(poll); poll = null; } setS('live'); ws?.send(`since:${seqRef.current}`); ping = setInterval(() => { try { ws?.send('ping'); } catch { /* closed */ } }, 45_000); };
      ws.onmessage = (e) => {
        if (typeof e.data !== 'string' || e.data === 'pong') return;
        // Auto notes are notifications: only visitors who opted in with the 🔔 button see them (in the background: a system notification).
        try { const n = JSON.parse(e.data) as { t: string; txt?: string; url?: string }; if (n.t === 'note' && n.txt) { if (notifyOptIn()) { toast(n.txt, n.url); noteNotify(n.txt, n.url); } return; } } catch { /* not a note */ }
        try { const m = JSON.parse(e.data) as { t: string; seq: number; deals?: LiveDeal[] }; if (m.t === 'deals' || m.t === 'sync') apply(m.seq, m.deals ?? [], m.t === 'deals'); } catch { /* ignore */ }
      };
      ws.onclose = () => {
        if (ping) clearInterval(ping);
        if (dead) return;
        fails++; startPoll();
        retry = setTimeout(connect, Math.min(60_000, 2000 * 2 ** Math.min(fails, 5)));
      };
      ws.onerror = () => { try { ws?.close(); } catch { /* */ } };
    };
    const isBot = /bot|crawl|spider|slurp|facebookexternalhit|whatsapp|telegram|preview|lighthouse/i.test(navigator.userAgent);
    let wsDelay: ReturnType<typeof setTimeout> | null = null;
    let onLoadWs: (() => void) | null = null;
    const scheduleConnect = () => {
      if (dead || isBot) return;
      const go = () => {
        if (dead) return;
        wsDelay = setTimeout(() => { if (!dead) connect(); }, 1500);
      };
      if (document.readyState === 'complete') go();
      else {
        onLoadWs = go;
        window.addEventListener('load', go, { once: true });
      }
    };
    loadEarly().catch(() => null).then(() => fetchFeed(0).catch(() => setS('offline')).finally(scheduleConnect));
    const onVis = () => { if (!document.hidden && status !== 'live') fetchFeed(seqRef.current).catch(() => undefined); };
    document.addEventListener('visibilitychange', onVis);
    return () => { dead = true; document.removeEventListener('visibilitychange', onVis); if (onLoadWs) window.removeEventListener('load', onLoadWs); if (wsDelay) clearTimeout(wsDelay); if (poll) clearInterval(poll); if (retry) clearTimeout(retry); try { ws?.close(1000); } catch { /* */ } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return { deals, status, stats };
}
