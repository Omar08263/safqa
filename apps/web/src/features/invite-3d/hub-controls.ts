// Live Hub controls for the luxury 3D Named Invite (/invite/:code).
// Reads GET /api/v6/hub/sync (Zero-D1 KV on Edge) WITHOUT ever blocking or delaying the invite:
// the experience renders instantly with safe defaults, and Hub settings are applied when (and if) they arrive.

export type Invite3DThemeMode =
  | 'random'
  | 'royal-gold'
  | 'celestial-sapphire'
  | 'imperial-emerald'
  | 'phoenix-ember';

export interface Invite3DHubControls {
  enabled: boolean;
  themeMode: Invite3DThemeMode;
  cloudsAndRays: boolean;
  allowThemeSwitch: boolean;
  finaleIntensity: 'cinematic' | 'fast';
  customSubtitle: string;
}

export const DEFAULT_INVITE_3D_CONTROLS: Invite3DHubControls = {
  enabled: true,
  themeMode: 'random',
  cloudsAndRays: true,
  allowThemeSwitch: true,
  finaleIntensity: 'cinematic',
  customSubtitle: '',
};

export const INVITE_SYNC_URL = 'https://safqa-api.safqaeg.workers.dev/api/v6/hub/sync';
export const INVITE_SYNC_TIMEOUT_MS = 1800;
const CACHE_KEY = 'safqa.invite3d.hub.v1';

const THEME_MODES: readonly string[] = [
  'random',
  'royal-gold',
  'celestial-sapphire',
  'imperial-emerald',
  'phoenix-ember',
];

export function sanitizeInvite3DControls(raw: unknown): Invite3DHubControls {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_INVITE_3D_CONTROLS;
  const bool = (v: unknown, fb: boolean) => (typeof v === 'boolean' ? v : fb);
  return {
    enabled: bool(r.enabled, d.enabled),
    themeMode: THEME_MODES.includes(r.themeMode as string) ? (r.themeMode as Invite3DThemeMode) : d.themeMode,
    cloudsAndRays: bool(r.cloudsAndRays, d.cloudsAndRays),
    allowThemeSwitch: bool(r.allowThemeSwitch, d.allowThemeSwitch),
    finaleIntensity: r.finaleIntensity === 'fast' ? 'fast' : r.finaleIntensity === 'cinematic' ? 'cinematic' : d.finaleIntensity,
    customSubtitle: typeof r.customSubtitle === 'string' ? r.customSubtitle.trim().slice(0, 160) : d.customSubtitle,
  };
}

/** Last known Hub settings (instant, no network) so repeat visitors get the owner's look immediately. */
export function readCachedInvite3DControls(): Invite3DHubControls | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? sanitizeInvite3DControls(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

/** Non-blocking fetch with a hard timeout; resolves to null on any failure (caller keeps defaults). */
export async function fetchInvite3DControls(
  fetchImpl: typeof fetch = fetch,
  timeoutMs = INVITE_SYNC_TIMEOUT_MS,
): Promise<Invite3DHubControls | null> {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => ctrl?.abort(), timeoutMs);
  try {
    const res = await fetchImpl(INVITE_SYNC_URL, { cache: 'no-store', signal: ctrl?.signal });
    if (!res.ok) return null;
    const data = (await res.json()) as { invite3d?: unknown } | null;
    if (!data || !data.invite3d || typeof data.invite3d !== 'object') return null;
    const clean = sanitizeInvite3DControls(data.invite3d);
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(clean)); } catch { /* quota / private mode */ }
    return clean;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
