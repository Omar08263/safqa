// Regression test — case 26 recurrence (2026-12-07, 4th occurrence of the «wrong
// counter value» category): on a slow /api/v5/meta fetch the 8 s timeout in v5.ts
// fell through to fallback(), which answered from the static snapshot (229
// products) and the homepage badge displayed 229 as if live (local smoke 4/6,
// API 60,251). Meta must never resolve from the static snapshot: only the
// device's last-good copy — a real past value — may answer, otherwise null
// (get() throws, badge renders neutral text, mirror is never poisoned).
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

const STATIC_META = { products: 229, offers: 0, stores: [], categories: [], drops24: 0, amazon: false, noon: false };
const DEVICE_META = { products: 60251, offers: 63537, stores: [{ slug: 'amazon-eg', products: 100 }], categories: [], drops24: 881, amazon: true, noon: true };

async function loadFallback() {
  vi.resetModules();
  return import('./fallback');
}

describe('fallback() — /api/v5/meta never resolves from the static snapshot', () => {
  let fetchSpy: ReturnType<typeof vi.fn>;
  const realCaches = (globalThis as any).caches;
  const RealRequest = globalThis.Request;

  beforeEach(() => {
    fetchSpy = vi.fn(async () => ({ ok: true, json: async () => ({ meta: STATIC_META, drops: { items: [] } }) }));
    (globalThis as any).fetch = fetchSpy;
    delete (globalThis as any).caches;
    // Node's Request rejects relative URLs; the browser accepts them. The
    // production code builds cache keys as relative '/__lastgood/...' URLs.
    (globalThis as any).Request = class { constructor(public input: string) {} };
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    (globalThis as any).caches = realCaches;
    globalThis.Request = RealRequest;
    vi.restoreAllMocks();
  });

  it('returns null for meta with no device copy — and never fetches the static snapshot', async () => {
    const { fallback } = await loadFallback();
    await expect(fallback('/api/v5/meta')).resolves.toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns the device last-good copy for meta when one exists — still without touching the static snapshot', async () => {
    (globalThis as any).caches = {
      open: async () => ({
        match: async () => new Response(JSON.stringify(DEVICE_META), { headers: { 'content-type': 'application/json' } }),
      }),
    };
    const mod = await loadFallback();
    await expect(mod.fallback('/api/v5/meta')).resolves.toEqual(DEVICE_META);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mod.lastFallback?.tier).toBe('device');
  });

  it('control: other paths still resolve from the static snapshot', async () => {
    const { fallback } = await loadFallback();
    await expect(fallback('/api/v5/drops')).resolves.toEqual({ items: [] });
    expect(fetchSpy).toHaveBeenCalled();
  });
});
