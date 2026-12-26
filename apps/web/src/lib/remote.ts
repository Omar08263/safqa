// Remote config pushed from Safqa Hub (feature flags, curated picks, suspect
// prices) + lightweight client telemetry that powers incident detection and
// automatic flag rollback by the Autopilot «حارس» agent.
import { useEffect, useState } from 'react';
import { APP_VERSION } from './version';
import { EDGE_URL } from './edge';
import { setRemoteSoundOff } from './sound';

export interface Flag { on: boolean; rollout: number; value: unknown; platforms: string[] }
export interface RemoteConfig { version: number; flags: Record<string, Flag>; curated: { headline: string; ids: string[]; ai?: boolean; day?: string } | null; suspectPrices: string[] }

const KEY = 'safqa.remote.v1';
const SID_KEY = 'safqa.sid.v1';
const EMPTY: RemoteConfig = { version: 0, flags: {}, curated: null, suspectPrices: [] };
let current: RemoteConfig = (() => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? EMPTY; } catch { return EMPTY; } })();
const subs = new Set<(c: RemoteConfig) => void>();

export function sid(): string {
  let s = localStorage.getItem(SID_KEY);
  if (!s) { s = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem(SID_KEY, s); }
  return s;
}
/** Stable 0–99 bucket per browser for percentage rollouts. */
function bucket(key: string) {
  let h = 2166136261;
  for (const ch of `${sid()}:${key}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return Math.abs(h) % 100;
}
export function flagOn(key: string, fallback = true): boolean {
  const f = current.flags[key];
  if (!f) return fallback;
  if (!f.on || (f.platforms && !f.platforms.includes('web'))) return false;
  return bucket(key) < (f.rollout ?? 100);
}
export const flagValue = <T,>(key: string, fallback: T): T => (current.flags[key]?.value as T) ?? fallback;
export const remoteConfig = () => current;

function apply(c: RemoteConfig) {
  current = c;
  try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* quota */ }
  setRemoteSoundOff(!flagOn('ui_sounds'));
  document.documentElement.classList.toggle('no-premium-motion', !flagOn('premium_motion'));
  for (const s of subs) s(c);
}

export async function refreshConfig() {
  try {
    const r = await fetch(`${EDGE_URL}/api/v2/config`, { cache: 'no-store', signal: AbortSignal.timeout?.(10_000) });
    if (r.ok) apply(await r.json());
  } catch { /* offline: keep cached */ }
}

export function useRemoteConfig(): RemoteConfig {
  const [c, setC] = useState(current);
  useEffect(() => { subs.add(setC); return () => { subs.delete(setC); }; }, []);
  return c;
}
export function useFlag(key: string, fallback = true) {
  useRemoteConfig();
  return flagOn(key, fallback);
}

// ---------------- telemetry ----------------
type Ev = { kind: string; flag?: string | null; msg: string };
let queue: Ev[] = [];
let timer = 0;
let activeFlag: string | null = null;
let sent = 0;
/** The feature currently on screen, so errors are attributed to its flag. */
export function setActiveFeature(flag: string | null) { activeFlag = flag; }
export function report(kind: string, msg: string, flag: string | null = activeFlag) {
  if (sent > 40) return; // never flood
  queue.push({ kind, flag, msg: msg.slice(0, 300) });
  sent += 1;
  clearTimeout(timer);
  timer = window.setTimeout(flush, 2500);
}
function flush() {
  if (!queue.length) return;
  const body = JSON.stringify({ sid: sid(), platform: 'web', version: APP_VERSION, events: queue.splice(0, 10) });
  try {
    if (navigator.sendBeacon?.(`${EDGE_URL}/api/v2/telemetry`, new Blob([body], { type: 'text/plain' }))) return;
  } catch { /* fall through */ }
  void fetch(`${EDGE_URL}/api/v2/telemetry`, { method: 'POST', body, headers: { 'content-type': 'application/json' }, keepalive: true }).catch(() => 0);
}

export function installRemote() {
  void refreshConfig();
  if (currentSync) renderLiveBanner(currentSync);
  void refreshLiveSync(true);
  window.setInterval(() => { if (document.visibilityState === 'visible') { void refreshConfig(); void refreshLiveSync(); } }, 60_000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void refreshLiveSync(); });
  window.addEventListener('error', (e) => {
    const m = String(e.message || '');
    if (!m || /ResizeObserver|Script error/.test(m)) return;
    report('error', `${m} @ ${(e.filename || '').split('/').pop()}:${e.lineno}`);
  });
  window.addEventListener('unhandledrejection', (e) => {
    const m = String((e.reason as Error)?.message ?? e.reason ?? '');
    if (!m || /Failed to fetch|NetworkError|AbortError|Load failed/.test(m)) return;
    report('rejection', m);
  });
  window.addEventListener('pagehide', flush);
}


// ---------------- Hub <-> Edge <-> Web Live Sync (Zero-D1 KV) ----------------
export interface LiveSiteControls {
  communityV2Enabled: boolean;
  storiesEnabled: boolean;
  channelsEnabled: boolean;
  visualFeedEnabled: boolean;
  rewardsEnabled: boolean;
  coDevLabEnabled: boolean;
  guardGamesEnabled: boolean;
  priceChallengeTolerancePct: number;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  announcementBanner: { enabled: boolean; text: string; tone: 'info' | 'gold' | 'warn' | 'ok'; href: string };
  fastPassLockedOff: true;
}
export interface LiveSyncSnapshot {
  syncVersion: number;
  configHash: string;
  updatedAt: string;
  lastSource: string;
  controls: LiveSiteControls;
  gate?: { enabled: boolean; level: string; sessionHours: number; tsMode: string; fastPassLockedOff: true };
}

const SYNC_KEY = 'safqa.hubsync.v1';
let currentSync: LiveSyncSnapshot | null = (() => {
  try { return JSON.parse(localStorage.getItem(SYNC_KEY) ?? 'null'); } catch { return null; }
})();
const syncSubs = new Set<(s: LiveSyncSnapshot) => void>();
let lastSyncFetchAt = 0;

function renderLiveBanner(s: LiveSyncSnapshot) {
  if (typeof document === 'undefined') return;
  const id = 'safqa-hub-live-banner';
  let el = document.getElementById(id);
  const maint = s.controls?.maintenanceMode;
  const banner = s.controls?.announcementBanner;
  const show = Boolean(maint || (banner?.enabled && banner.text));
  if (!show) {
    if (el) el.remove();
    return;
  }
  if (!el) {
    el = document.createElement('div');
    el.id = id;
    el.setAttribute('role', 'status');
    document.body.prepend(el);
  }
  const tone = maint ? 'warn' : (banner?.tone || 'gold');
  const palettes: Record<string, string> = {
    gold: 'background:linear-gradient(90deg,#2a210c,#3d2e0f,#2a210c);color:#f7d87c;border-bottom:1px solid rgba(230,186,86,.45)',
    warn: 'background:linear-gradient(90deg,#3b1515,#521b1b);color:#fecaca;border-bottom:1px solid rgba(239,68,68,.5)',
    ok: 'background:linear-gradient(90deg,#0f2e1f,#143d29);color:#bbf7d0;border-bottom:1px solid rgba(34,197,94,.45)',
    info: 'background:linear-gradient(90deg,#0f2238,#163252);color:#bae6fd;border-bottom:1px solid rgba(56,189,248,.45)',
  };
  el.style.cssText = `position:sticky;top:0;z-index:9999;padding:8px 14px;text-align:center;font-size:13px;font-weight:600;display:flex;align-items:center;justify-content:center;gap:10px;direction:rtl;${palettes[tone] || palettes.gold}`;
  el.textContent = '';
  const span = document.createElement('span');
  span.textContent = maint
    ? `🛠️ وضع الصيانة: ${s.controls.maintenanceMessage || 'جاري تحديث الموقع — نعود خلال دقائق'}`
    : banner.text;
  el.appendChild(span);
  if (!maint && banner?.href && (banner.href.startsWith('/') || /^https?:\/\//i.test(banner.href))) {
    const a = document.createElement('a');
    a.href = banner.href;
    a.textContent = 'افتح ↗';
    a.style.cssText = 'color:inherit;text-decoration:underline;font-weight:700';
    el.appendChild(a);
  }
}

export async function refreshLiveSync(force = false) {
  const now = Date.now();
  if (!force && now - lastSyncFetchAt < 15_000) return currentSync;
  lastSyncFetchAt = now;
  try {
    const r = await fetch(`${EDGE_URL}/api/v6/hub/sync${force ? '?fresh=1' : ''}`, { cache: 'no-store', signal: AbortSignal.timeout?.(10_000) });
    if (r.ok) {
      const data = (await r.json()) as LiveSyncSnapshot;
      currentSync = data;
      try { localStorage.setItem(SYNC_KEY, JSON.stringify(data)); } catch { /* quota */ }
      document.documentElement.dataset.hubSyncVersion = String(data.syncVersion ?? 0);
      renderLiveBanner(data);
      for (const fn of syncSubs) fn(data);
    }
  } catch { /* offline: keep cached */ }
  return currentSync;
}

export function liveSyncState(): LiveSyncSnapshot | null { return currentSync; }
export function useLiveSync(): LiveSyncSnapshot | null {
  const [s, setS] = useState<LiveSyncSnapshot | null>(currentSync);
  useEffect(() => { syncSubs.add(setS); return () => { syncSubs.delete(setS); }; }, []);
  return s;
}
