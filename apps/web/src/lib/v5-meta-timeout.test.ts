// Regression test — live 2026-12-08: homepage counters stuck on «لسه بنحسب ⏳»
// because /api/v5/meta aborted at the generic 8 s get() timeout twice (slow
// first-load queue; sibling API calls landed at ~21-25 s) and useV5Meta's
// retry:1 then gave up for the whole visit, while /api/v5/meta itself answered
// in ~2 s direct. Meta is tiny and edge-cached, so it gets a 30 s budget.
import { describe, expect, it, vi, afterEach } from 'vitest';

vi.mock('./edge', () => ({ EDGE_URL: 'https://api.example', edge: vi.fn() }));
vi.mock('../gate/expel', () => ({ triggerExpelRedirect: vi.fn() }));
vi.mock('../gate/games/fingerprint', () => ({ getFingerprint: () => 'fnvtest' }));
vi.mock('./early', () => ({ takeEarly: () => undefined }));
vi.mock('./sound', () => ({ play: vi.fn() }));

const META = { products: 66934, offers: 70373, stores: [], categories: [], drops24: 602, amazon: true, noon: true };

describe('v5.meta() — slow-network budget', () => {
  afterEach(() => vi.restoreAllMocks());

  it('fetches meta with a 30 s abort budget, not the generic 8 s', async () => {
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout');
    const fetchSpy = vi.fn(async () => ({ ok: true, json: async () => META }));
    (globalThis as any).fetch = fetchSpy;
    const { v5 } = await import('./v5');
    await expect(v5.meta()).resolves.toEqual(META);
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://api.example/api/v5/meta',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(timeoutSpy).toHaveBeenCalledWith(30_000);
    expect(timeoutSpy).not.toHaveBeenCalledWith(8000);
  });
});
