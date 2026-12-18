// Safqa Hub <-> Edge <-> Web Live Sync Engine (Zero-D1, KV-backed).
// Provides a monotonically versioned, hashed live control plane so every change
// made in Safqa Hub propagates to Edge and Web within seconds with ZERO D1 queries.
import { hubPing } from './live/routes';
import { type Env, nowIso, readJson } from './util';

export type BannerTone = 'info' | 'gold' | 'warn' | 'ok';

export interface SiteControls {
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
  announcementBanner: {
    enabled: boolean;
    text: string;
    tone: BannerTone;
    href: string;
  };
  /** Permanently locked OFF for real visitors — entry strictly requires invite, Guard AI, or Guard Games. */
  fastPassLockedOff: true;
}

export type Invite3DThemeMode =
  | 'random'
  | 'royal-gold'
  | 'celestial-sapphire'
  | 'imperial-emerald'
  | 'phoenix-ember';
export type Invite3DFinale = 'cinematic' | 'fast';

/** Hub controls for the luxury 3D Named Invite experience (/invite/:code). Stored in the same Zero-D1 KV record. */
export interface Invite3DControls {
  enabled: boolean;
  themeMode: Invite3DThemeMode;
  cloudsAndRays: boolean;
  allowThemeSwitch: boolean;
  finaleIntensity: Invite3DFinale;
  customSubtitle: string;
}

export interface HubSyncState {
  syncVersion: number;
  configHash: string;
  updatedAt: string;
  updatedBy: string;
  lastSource: string;
  controls: SiteControls;
  invite3d: Invite3DControls;
}

export const DEFAULT_SITE_CONTROLS: SiteControls = {
  communityV2Enabled: true,
  storiesEnabled: true,
  channelsEnabled: true,
  visualFeedEnabled: true,
  rewardsEnabled: true,
  coDevLabEnabled: true,
  guardGamesEnabled: true,
  priceChallengeTolerancePct: 18,
  maintenanceMode: false,
  maintenanceMessage: '',
  announcementBanner: {
    enabled: false,
    text: '',
    tone: 'gold',
    href: '',
  },
  fastPassLockedOff: true,
};

export const DEFAULT_INVITE_3D: Invite3DControls = {
  enabled: true,
  themeMode: 'random',
  cloudsAndRays: true,
  allowThemeSwitch: true,
  finaleIntensity: 'cinematic',
  customSubtitle: '',
};

const KV_SYNC_KEY = 'hub:sync:state:v1';
const CACHE_TTL_MS = 5_000;
let memCache: { at: number; state: HubSyncState } | null = null;

export function _resetHubSyncCache() {
  memCache = null;
}

/** Deterministic FNV-1a 32-bit hex hash of the controls payload for fast parity checks. */
export function computeConfigHash(
  controls: SiteControls,
  gateSnap?: Record<string, unknown>,
  invite3d?: Invite3DControls,
): string {
  // Keep the legacy hash input when invite3d is omitted; include it when provided so invite edits change the hash.
  const input = JSON.stringify(
    invite3d ? { controls, gate: gateSnap ?? null, invite3d } : { controls, gate: gateSnap ?? null },
  );
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

const VALID_TONES: readonly BannerTone[] = ['info', 'gold', 'warn', 'ok'];

export function sanitizeControls(raw: unknown, base: SiteControls = DEFAULT_SITE_CONTROLS): SiteControls {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const bool = (v: unknown, fb: boolean) => (typeof v === 'boolean' ? v : fb);
  const clamp = (v: unknown, lo: number, hi: number, fb: number) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fb;
  };
  const abRaw = (r.announcementBanner && typeof r.announcementBanner === 'object'
    ? r.announcementBanner
    : {}) as Record<string, unknown>;
  const tone = VALID_TONES.includes(abRaw.tone as BannerTone)
    ? (abRaw.tone as BannerTone)
    : base.announcementBanner.tone;
  const rawHref = typeof abRaw.href === 'string' ? abRaw.href.trim().slice(0, 200) : base.announcementBanner.href;
  const safeHref = (rawHref === '' || rawHref.startsWith('/') || rawHref.startsWith('https://') || rawHref.startsWith('http://')) ? rawHref : '';

  return {
    communityV2Enabled: bool(r.communityV2Enabled, base.communityV2Enabled),
    storiesEnabled: bool(r.storiesEnabled, base.storiesEnabled),
    channelsEnabled: bool(r.channelsEnabled, base.channelsEnabled),
    visualFeedEnabled: bool(r.visualFeedEnabled, base.visualFeedEnabled),
    rewardsEnabled: bool(r.rewardsEnabled, base.rewardsEnabled),
    coDevLabEnabled: bool(r.coDevLabEnabled, base.coDevLabEnabled),
    guardGamesEnabled: bool(r.guardGamesEnabled, base.guardGamesEnabled),
    priceChallengeTolerancePct: clamp(r.priceChallengeTolerancePct, 5, 35, base.priceChallengeTolerancePct),
    maintenanceMode: bool(r.maintenanceMode, base.maintenanceMode),
    maintenanceMessage:
      typeof r.maintenanceMessage === 'string'
        ? r.maintenanceMessage.trim().slice(0, 300)
        : base.maintenanceMessage,
    announcementBanner: {
      enabled: bool(abRaw.enabled, base.announcementBanner.enabled),
      text:
        typeof abRaw.text === 'string'
          ? abRaw.text.trim().slice(0, 240)
          : base.announcementBanner.text,
      tone,
      href: safeHref,
    },
    // Always locked OFF — cannot be overridden by any payload.
    fastPassLockedOff: true,
  };
}

const INVITE_THEME_MODES: readonly Invite3DThemeMode[] = [
  'random',
  'royal-gold',
  'celestial-sapphire',
  'imperial-emerald',
  'phoenix-ember',
];
const INVITE_FINALES: readonly Invite3DFinale[] = ['cinematic', 'fast'];

export function sanitizeInvite3D(raw: unknown, base: Invite3DControls = DEFAULT_INVITE_3D): Invite3DControls {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const bool = (v: unknown, fb: boolean) => (typeof v === 'boolean' ? v : fb);
  return {
    enabled: bool(r.enabled, base.enabled),
    themeMode: INVITE_THEME_MODES.includes(r.themeMode as Invite3DThemeMode)
      ? (r.themeMode as Invite3DThemeMode)
      : base.themeMode,
    cloudsAndRays: bool(r.cloudsAndRays, base.cloudsAndRays),
    allowThemeSwitch: bool(r.allowThemeSwitch, base.allowThemeSwitch),
    finaleIntensity: INVITE_FINALES.includes(r.finaleIntensity as Invite3DFinale)
      ? (r.finaleIntensity as Invite3DFinale)
      : base.finaleIntensity,
    customSubtitle:
      typeof r.customSubtitle === 'string'
        ? r.customSubtitle.replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 160)
        : base.customSubtitle,
  };
}

export async function readHubSync(env: Env, fresh = false): Promise<HubSyncState> {
  if (!fresh && memCache && Date.now() - memCache.at < CACHE_TTL_MS) return memCache.state;
  let stored: Partial<HubSyncState> | null = null;
  try {
    stored = (await env.KV.get(KV_SYNC_KEY, 'json')) as Partial<HubSyncState> | null;
  } catch {
    stored = null;
  }
  const controls = sanitizeControls(stored?.controls, DEFAULT_SITE_CONTROLS);
  const invite3d = sanitizeInvite3D(stored?.invite3d, DEFAULT_INVITE_3D);
  const state: HubSyncState = {
    syncVersion: typeof stored?.syncVersion === 'number' && stored.syncVersion >= 1 ? Math.floor(stored.syncVersion) : 1,
    configHash: typeof stored?.configHash === 'string' && stored.configHash.length === 8 ? stored.configHash : computeConfigHash(controls),
    updatedAt: typeof stored?.updatedAt === 'string' ? stored.updatedAt : nowIso(),
    updatedBy: typeof stored?.updatedBy === 'string' ? stored.updatedBy : 'system',
    lastSource: typeof stored?.lastSource === 'string' ? stored.lastSource : 'init',
    controls,
    invite3d,
  };
  memCache = { at: Date.now(), state };
  return state;
}

async function readGateKvSummary(env: Env) {
  const [gCfg, gV3] = await Promise.all([
    env.KV.get('gate:cfg', 'json').catch(() => null) as Promise<Record<string, unknown> | null>,
    env.KV.get('gate:v3', 'json').catch(() => null) as Promise<Record<string, unknown> | null>,
  ]);
  return {
    enabled: typeof gCfg?.enabled === 'boolean' ? gCfg.enabled : true,
    provider: typeof gCfg?.provider === 'string' ? gCfg.provider : 'auto',
    level: typeof gV3?.level === 'string' ? gV3.level : 'normal',
    sessionHours: typeof gV3?.sessionHours === 'number' ? gV3.sessionHours : 24,
    tsMode: typeof gV3?.tsMode === 'string' ? gV3.tsMode : 'auto',
    waitlist: typeof gV3?.waitlist === 'boolean' ? gV3.waitlist : true,
    fastPassLockedOff: true as const,
  };
}

export async function saveHubSync(
  env: Env,
  patch: Partial<SiteControls> | null,
  source: string,
  actor = 'owner',
  invitePatch?: unknown,
): Promise<HubSyncState> {
  const cur = await readHubSync(env, true);
  const controls = patch ? sanitizeControls(patch, cur.controls) : cur.controls;
  // Merge invite3d onto the stored invite settings; omitted -> preserved (gate bumps never reset it).
  const invite3d =
    invitePatch && typeof invitePatch === 'object'
      ? sanitizeInvite3D({ ...cur.invite3d, ...(invitePatch as Record<string, unknown>) }, cur.invite3d)
      : cur.invite3d;
  const gateSnap = await readGateKvSummary(env);
  const next: HubSyncState = {
    syncVersion: cur.syncVersion + 1,
    configHash: computeConfigHash(controls, gateSnap, invite3d),
    updatedAt: nowIso(),
    updatedBy: actor,
    lastSource: source,
    controls,
    invite3d,
  };
  await env.KV.put(KV_SYNC_KEY, JSON.stringify(next));
  memCache = { at: Date.now(), state: next };
  await hubPing(env, 'sync').catch(() => undefined);
  return next;
}

/** Lightweight helper for other admin routes (gate, gate3, etc.) to bump syncVersion in KV (zero D1). */
export async function bumpHubSync(env: Env, source: string, actor = 'owner'): Promise<HubSyncState> {
  return saveHubSync(env, null, source, actor);
}

type Ctx = { req: Request; env: Env; url: URL; p: string[]; exec: ExecutionContext };
type On = (m: string, path: string, h: (c: Ctx) => Promise<unknown> | unknown) => void;

export function registerHubSync(on: On, d: { needAdmin: (c: Ctx) => Promise<string> }) {
  // Public Zero-D1 live sync endpoint consumed by both apps/web and apps/admin Live Sync Check.
  on('GET', '/api/v6/hub/sync', async (c) => {
    const fresh = c.url.searchParams.get('fresh') === '1';
    const [state, gate] = await Promise.all([readHubSync(c.env, fresh), readGateKvSummary(c.env)]);
    const hash = computeConfigHash(state.controls, gate, state.invite3d);
    return {
      ok: true,
      syncVersion: state.syncVersion,
      configHash: hash,
      updatedAt: state.updatedAt,
      updatedBy: state.updatedBy,
      lastSource: state.lastSource,
      controls: state.controls,
      invite3d: state.invite3d,
      gate,
      zeroD1: true,
    };
  });

  // Owner-only: update site/community/games controls in KV (zero D1) and immediately bump syncVersion.
  on('POST', '/api/v6/hub/sync', async (c) => {
    const actor = await d.needAdmin(c);
    const b = await readJson<Record<string, unknown>>(c.req, 8_000);
    const invitePatch = b.invite3d && typeof b.invite3d === 'object' ? b.invite3d : undefined;
    // Body without `controls` used to be treated as the controls patch; an invite3d-only body must not be.
    const patch = (b.controls && typeof b.controls === 'object'
      ? b.controls
      : invitePatch && !b.controls
        ? null
        : b) as Partial<SiteControls> | null;
    const source = typeof b.source === 'string' ? b.source.slice(0, 40) : 'hub-controls';
    const state = await saveHubSync(c.env, patch, source, actor, invitePatch);
    const gate = await readGateKvSummary(c.env);
    return {
      ok: true,
      syncVersion: state.syncVersion,
      configHash: computeConfigHash(state.controls, gate, state.invite3d),
      updatedAt: state.updatedAt,
      lastSource: state.lastSource,
      controls: state.controls,
      invite3d: state.invite3d,
      gate,
      zeroD1: true,
    };
  });

  // Owner-only: force-sync ping to bump syncVersion and verify live KV propagation.
  on('POST', '/api/v6/hub/sync/ping', async (c) => {
    const actor = await d.needAdmin(c);
    const state = await bumpHubSync(c.env, 'force-sync', actor);
    const gate = await readGateKvSummary(c.env);
    return {
      ok: true,
      syncVersion: state.syncVersion,
      configHash: computeConfigHash(state.controls, gate, state.invite3d),
      updatedAt: state.updatedAt,
      lastSource: state.lastSource,
      invite3d: state.invite3d,
      gate,
      zeroD1: true,
    };
  });
}
