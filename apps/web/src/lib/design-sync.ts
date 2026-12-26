/** Persist the chosen design to the signed-in account via the existing /api/v2/sync user_kv API.
 *  Fail-soft: localStorage is the source of truth when the network or D1 is down.
 *  Hydration is delayed until after first paint so it cannot move LCP or add a boot D1 read on the critical path. */
import { EDGE_URL } from './edge';
import { getAccess } from './auth-tokens';
import { isDesignId, type DesignId, type Mode } from './skins';

const KEY = 'appearance';
let lastPut = 0;

export function persistDesign(design: DesignId, mode: Mode) {
  const token = getAccess();
  if (!token) return;
  const at = new Date().toISOString();
  lastPut = Date.now();
  void fetch(`${EDGE_URL}/api/v2/sync/${KEY}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ value: { design, mode }, updatedAt: at }),
  }).catch(() => { /* quota / offline — localStorage already has the choice */ });
}

export async function pullDesign(): Promise<{ design: DesignId; mode: Mode } | null> {
  const token = getAccess();
  if (!token) return null;
  try {
    const r = await fetch(`${EDGE_URL}/api/v2/sync`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout?.(10_000) });
    if (!r.ok) return null;
    const j = await r.json() as { items?: Record<string, { value?: { design?: string; mode?: string }; updatedAt?: string }> };
    const v = j.items?.[KEY]?.value;
    if (!v || !isDesignId(v.design)) return null;
    const mode: Mode = v.mode === 'light' ? 'light' : 'dark';
    return { design: v.design, mode };
  } catch { return null; }
}

/** After idle, apply the account copy only if we have not just written a newer local choice. */
export function scheduleDesignHydrate(apply: (d: DesignId, m: Mode) => void) {
  const run = () => {
    if (Date.now() - lastPut < 2000) return;
    void pullDesign().then((got) => { if (got && Date.now() - lastPut >= 2000) apply(got.design, got.mode); });
  };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 8000 });
  else setTimeout(run, 4000);
}
