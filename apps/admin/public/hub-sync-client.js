// Shared Live Sync client for Safqa Hub (Zero-D1 KV sync + cross-tab BroadcastChannel).
const API = 'https://safqa-api.safqaeg.workers.dev';
const SITE = 'https://safqaeg.pages.dev';
const BC_NAME = 'safqa-hub-sync';

let state = null;
const listeners = new Set();
let bc = null;
try {
  bc = new BroadcastChannel(BC_NAME);
  bc.onmessage = (e) => {
    if (e.data?.type === 'sync-update' && e.data.state) {
      state = e.data.state;
      notify();
    }
  };
} catch { /* older browsers */ }

window.addEventListener('storage', (e) => {
  if (e.key === 'adm.hubsync.v1' && e.newValue) {
    try { state = JSON.parse(e.newValue); notify(); } catch { /* ignore */ }
  }
});

export function cairoTime(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('ar-EG', {
      timeZone: 'Africa/Cairo',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }) + ' القاهرة';
  } catch { return '—'; }
}

function notify() {
  for (const fn of listeners) {
    try { fn(state); } catch { /* ignore */ }
  }
  const el = document.getElementById('hubSyncPill');
  if (el && state) {
    const dot = document.createElement('span'); dot.className = 'uh-dot ok';
    const txt = document.createElement('span'); txt.textContent = `متزامن v${state.syncVersion}`;
    el.replaceChildren(dot, txt);
    el.title = `آخر مزامنة: ${cairoTime(state.updatedAt)} · Hash #${state.configHash} · Zero-D1 KV`;
  }
}

export function onSyncChange(fn) {
  listeners.add(fn);
  if (state) fn(state);
  return () => listeners.delete(fn);
}

export function getSyncState() {
  return state;
}

export function setSyncState(next) {
  if (!next) return;
  state = next;
  try { localStorage.setItem('adm.hubsync.v1', JSON.stringify(next)); } catch { /* quota */ }
  try { bc?.postMessage({ type: 'sync-update', state: next }); } catch { /* ignore */ }
  notify();
}

export async function fetchLiveSync(api, fresh = true) {
  const data = await api(`/api/v6/hub/sync${fresh ? '?fresh=1' : ''}`);
  setSyncState(data);
  return data;
}

export async function saveLiveControls(post, controls, source = 'hub-controls') {
  const data = await post('/api/v6/hub/sync', { controls, source });
  setSyncState(data);
  return data;
}

export async function forceLiveSyncPing(post) {
  const data = await post('/api/v6/hub/sync/ping', {});
  const merged = { ...(state || {}), ...data };
  setSyncState(merged);
  return merged;
}

/** Runs an end-to-end live sync audit across Hub <-> Edge KV <-> Remote Config <-> Web. */
export async function runLiveSyncCheck(api) {
  const t0 = performance.now();
  const [syncRes, cfgRes] = await Promise.all([
    api('/api/v6/hub/sync?fresh=1'),
    fetch(`${API}/api/v2/config`, { cache: 'no-store', signal: AbortSignal.timeout?.(8_000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]);
  const edgeMs = Math.round(performance.now() - t0);
  setSyncState(syncRes);
  return {
    ok: Boolean(syncRes?.ok),
    edgeMs,
    syncVersion: syncRes?.syncVersion ?? 0,
    configHash: syncRes?.configHash ?? '—',
    updatedAt: syncRes?.updatedAt ?? null,
    lastSource: syncRes?.lastSource ?? '—',
    zeroD1: Boolean(syncRes?.zeroD1),
    gateEnabled: Boolean(syncRes?.gate?.enabled),
    fastPassLockedOff: Boolean(syncRes?.gate?.fastPassLockedOff),
    remoteFlagsCount: cfgRes?.flags ? Object.keys(cfgRes.flags).length : 0,
    siteUrl: SITE,
  };
}
