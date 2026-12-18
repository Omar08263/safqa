import { describe, expect, it, beforeEach } from 'vitest';
import {
  _resetHubSyncCache,
  bumpHubSync,
  computeConfigHash,
  DEFAULT_SITE_CONTROLS,
  readHubSync,
  registerHubSync,
  sanitizeControls,
  saveHubSync,
} from './hub-sync';
import type { Env } from './util';

function makeMockEnv() {
  const store = new Map<string, string>();
  let dbTouches = 0;
  const kv = {
    get: async (k: string, type?: string) => {
      const v = store.get(k);
      if (v === undefined) return null;
      return type === 'json' ? JSON.parse(v) : v;
    },
    put: async (k: string, v: string) => {
      store.set(k, v);
    },
    delete: async (k: string) => {
      store.delete(k);
    },
  };
  const db = new Proxy(
    {},
    {
      get() {
        dbTouches++;
        throw new Error('Zero-D1 violation: hub-sync must never touch env.DB');
      },
    },
  );
  return {
    env: { KV: kv, DB: db } as unknown as Env,
    store,
    getDbTouches: () => dbTouches,
  };
}

describe('hub-sync (Zero-D1 KV live sync engine)', () => {
  beforeEach(() => {
    _resetHubSyncCache();
  });

  it('always locks fastPassLockedOff to true and sanitizes bounds', () => {
    const clean = sanitizeControls({
      fastPassLockedOff: false,
      priceChallengeTolerancePct: 99,
      communityV2Enabled: false,
      announcementBanner: {
        enabled: true,
        text: '  مرحباً بكم في صفقة  ',
        tone: 'gold',
        href: 'javascript:alert(1)',
      },
    });
    expect(clean.fastPassLockedOff).toBe(true);
    expect(clean.priceChallengeTolerancePct).toBe(35);
    expect(clean.communityV2Enabled).toBe(false);
    expect(clean.announcementBanner.text).toBe('مرحباً بكم في صفقة');
    expect(clean.announcementBanner.href).toBe('');
  });

  it('increments syncVersion, updates configHash, and uses ZERO D1 queries', async () => {
    const { env, getDbTouches } = makeMockEnv();
    const s1 = await readHubSync(env, true);
    expect(s1.syncVersion).toBe(1);
    expect(s1.controls).toEqual(DEFAULT_SITE_CONTROLS);

    const s2 = await saveHubSync(env, { maintenanceMode: true, maintenanceMessage: 'تحديث سريع' }, 'site-controls', 'omar@safqa');
    expect(s2.syncVersion).toBe(2);
    expect(s2.controls.maintenanceMode).toBe(true);
    expect(s2.configHash).not.toBe(s1.configHash);

    const s3 = await bumpHubSync(env, 'gate', 'omar@safqa');
    expect(s3.syncVersion).toBe(3);
    expect(s3.lastSource).toBe('gate');
    expect(getDbTouches()).toBe(0);
  });

  it('serves GET/POST /api/v6/hub/sync and /ping with zero D1 touches', async () => {
    const { env, getDbTouches } = makeMockEnv();
    const routes = new Map<string, (c: any) => Promise<any>>();
    registerHubSync((m, p, h) => routes.set(`${m} ${p}`, h as any), {
      needAdmin: async () => 'omar@safqa.eg',
    });

    const getHandler = routes.get('GET /api/v6/hub/sync')!;
    const postHandler = routes.get('POST /api/v6/hub/sync')!;
    const pingHandler = routes.get('POST /api/v6/hub/sync/ping')!;

    const r1 = await getHandler({ env, url: new URL('https://api.test/api/v6/hub/sync?fresh=1'), req: new Request('https://api.test/api/v6/hub/sync') });
    expect(r1.ok).toBe(true);
    expect(r1.zeroD1).toBe(true);
    expect(r1.gate.fastPassLockedOff).toBe(true);
    expect(r1.syncVersion).toBe(1);

    const r2 = await postHandler({
      env,
      url: new URL('https://api.test/api/v6/hub/sync'),
      req: new Request('https://api.test/api/v6/hub/sync', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          source: 'hub-banner',
          controls: {
            announcementBanner: { enabled: true, text: 'عروض الجمعة لايف', tone: 'gold', href: '/deals' },
          },
        }),
      }),
    });
    expect(r2.syncVersion).toBe(2);
    expect(r2.controls.announcementBanner.enabled).toBe(true);
    expect(r2.controls.announcementBanner.href).toBe('/deals');
    expect(r2.configHash).toBe(computeConfigHash(r2.controls, r2.gate));

    const r3 = await pingHandler({ env, url: new URL('https://api.test/api/v6/hub/sync/ping'), req: new Request('https://api.test/api/v6/hub/sync/ping', { method: 'POST' }) });
    expect(r3.syncVersion).toBe(3);
    expect(getDbTouches()).toBe(0);
  });
});
