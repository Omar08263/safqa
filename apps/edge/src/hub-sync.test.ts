import { describe, expect, it, beforeEach } from 'vitest';
import {
  _resetHubSyncCache,
  bumpHubSync,
  computeConfigHash,
  DEFAULT_INVITE_3D,
  DEFAULT_SITE_CONTROLS,
  sanitizeInvite3D,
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
    expect(r2.configHash).toBe(computeConfigHash(r2.controls, r2.gate, r2.invite3d));

    const r3 = await pingHandler({ env, url: new URL('https://api.test/api/v6/hub/sync/ping'), req: new Request('https://api.test/api/v6/hub/sync/ping', { method: 'POST' }) });
    expect(r3.syncVersion).toBe(3);
    expect(getDbTouches()).toBe(0);
  });

  it('serves safe invite3d defaults on GET with zero D1 touches', async () => {
    const { env, getDbTouches } = makeMockEnv();
    const routes = new Map<string, (c: any) => Promise<any>>();
    registerHubSync((m, p, h) => routes.set(`${m} ${p}`, h as any), { needAdmin: async () => 'omar@safqa.eg' });
    const r = await routes.get('GET /api/v6/hub/sync')!({ env, url: new URL('https://api.test/api/v6/hub/sync?fresh=1'), req: new Request('https://api.test/api/v6/hub/sync') });
    expect(r.invite3d).toEqual({
      enabled: true,
      themeMode: 'random',
      cloudsAndRays: true,
      allowThemeSwitch: true,
      finaleIntensity: 'cinematic',
      customSubtitle: '',
    });
    expect(r.invite3d).toEqual(DEFAULT_INVITE_3D);
    expect(r.zeroD1).toBe(true);
    expect(getDbTouches()).toBe(0);
  });

  it('sanitizes invite3d fields (unknown themes, bad types, subtitle length/markup)', () => {
    const clean = sanitizeInvite3D({
      enabled: 'yes',
      themeMode: 'neon-disco',
      cloudsAndRays: false,
      allowThemeSwitch: 0,
      finaleIntensity: 'warp',
      customSubtitle: '  <b>أهلاً</b> ' + 'س'.repeat(300),
    });
    expect(clean.enabled).toBe(true);
    expect(clean.themeMode).toBe('random');
    expect(clean.cloudsAndRays).toBe(false);
    expect(clean.allowThemeSwitch).toBe(true);
    expect(clean.finaleIntensity).toBe('cinematic');
    expect(clean.customSubtitle.startsWith('bأهلاً/b')).toBe(true);
    expect(clean.customSubtitle.length).toBe(160);
    for (const t of ['royal-gold', 'celestial-sapphire', 'imperial-emerald', 'phoenix-ember', 'random']) {
      expect(sanitizeInvite3D({ themeMode: t }).themeMode).toBe(t);
    }
    expect(sanitizeInvite3D({ finaleIntensity: 'fast' }).finaleIntensity).toBe('fast');
    expect(sanitizeInvite3D(null)).toEqual(DEFAULT_INVITE_3D);
  });

  it('persists invite3d via POST, increments syncVersion, preserves it across other saves, zero D1', async () => {
    const { env, store, getDbTouches } = makeMockEnv();
    const routes = new Map<string, (c: any) => Promise<any>>();
    registerHubSync((m, p, h) => routes.set(`${m} ${p}`, h as any), { needAdmin: async () => 'omar@safqa.eg' });
    const post = routes.get('POST /api/v6/hub/sync')!;
    const get = routes.get('GET /api/v6/hub/sync')!;
    const mk = (body: unknown) => ({ env, url: new URL('https://api.test/api/v6/hub/sync'), req: new Request('https://api.test/api/v6/hub/sync', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) });

    const r1 = await post(mk({ source: 'hub-invite3d', invite3d: { themeMode: 'phoenix-ember', allowThemeSwitch: false, finaleIntensity: 'fast', customSubtitle: 'أهلاً بيك يا ضيف صفقة المميز' } }));
    expect(r1.syncVersion).toBe(2);
    expect(r1.invite3d.themeMode).toBe('phoenix-ember');
    expect(r1.invite3d.allowThemeSwitch).toBe(false);
    expect(r1.invite3d.finaleIntensity).toBe('fast');
    expect(r1.invite3d.enabled).toBe(true);
    expect(r1.invite3d.customSubtitle).toBe('أهلاً بيك يا ضيف صفقة المميز');
    expect(r1.controls).toEqual(DEFAULT_SITE_CONTROLS);
    expect(JSON.parse(store.get('hub:sync:state:v1')!).invite3d.themeMode).toBe('phoenix-ember');

    // A site-controls save and a gate bump must not reset invite3d.
    const r2 = await post(mk({ source: 'hub-banner', controls: { maintenanceMode: true } }));
    expect(r2.syncVersion).toBe(3);
    expect(r2.controls.maintenanceMode).toBe(true);
    expect(r2.invite3d.themeMode).toBe('phoenix-ember');
    const r3 = await bumpHubSync(env, 'gate', 'owner');
    expect(r3.syncVersion).toBe(4);
    expect(r3.invite3d.allowThemeSwitch).toBe(false);

    const r4 = await post(mk({ source: 'hub-invite3d', invite3d: { enabled: false, themeMode: 'bogus' } }));
    expect(r4.syncVersion).toBe(5);
    expect(r4.invite3d.enabled).toBe(false);
    expect(r4.invite3d.themeMode).toBe('phoenix-ember');
    expect(r4.configHash).not.toBe(r3.configHash);

    _resetHubSyncCache();
    const g = await get({ env, url: new URL('https://api.test/api/v6/hub/sync?fresh=1'), req: new Request('https://api.test/api/v6/hub/sync') });
    expect(g.invite3d.enabled).toBe(false);
    expect(g.invite3d.customSubtitle).toBe('أهلاً بيك يا ضيف صفقة المميز');
    expect(g.configHash).toBe(r4.configHash);
    expect(getDbTouches()).toBe(0);
  });
});
