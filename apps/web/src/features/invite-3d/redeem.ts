// Named invite card fetch & reliable Edge token redemption (Zero new D1 calls).
// Uses the exact same Gate storage keys ('safqa.gate.v1' + writeTempSession) as Gate.tsx.
const EDGE_URL = 'https://safqa-api.safqaeg.workers.dev';
import { getFingerprint } from '../../gate/games/fingerprint';
import { writeTempSession } from '../../gate/session';

export const GATE_TOKEN_KEY = 'safqa.gate.v1';

export interface InviteCardData {
  ok: boolean;
  valid: boolean;
  style: 'classic' | 'silent';
  name: string | null;
  welcome: string | null;
  mode: 'temp' | 'perm';
  expiresAt: number | null;
}

export interface RedeemResult {
  ok: boolean;
  token?: string;
  expiresAt?: number | null;
  ttlMin?: number | null;
  message?: string;
}

export function extractInviteCode(pathname: string, search = ''): string {
  const fromPath = pathname.includes('/invite/')
    ? decodeURIComponent((pathname.split('/invite/')[1] || '').split('/')[0] || '')
    : '';
  const fromQuery = (() => {
    try {
      const p = new URLSearchParams(search);
      return p.get('c') || p.get('code') || '';
    } catch {
      return '';
    }
  })();
  return (fromPath || fromQuery)
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 40);
}

export function isInvitePath(pathname: string): boolean {
  return /^\/invite\/[^/?#]+/.test(pathname);
}

export function formatCairoExpiry(expiresAt: number | null): string {
  if (!expiresAt || !Number.isFinite(expiresAt)) return '';
  try {
    return new Date(expiresAt).toLocaleString('ar-EG', {
      timeZone: 'Africa/Cairo',
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  } catch {
    return '';
  }
}

async function fetchJsonWithTimeout<T>(
  url: string,
  init: RequestInit,
  timeoutMs = 15_000,
  fetchImpl: typeof fetch = fetch,
): Promise<{ status: number; ok: boolean; data: T }> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { ...init, signal: ctl.signal });
    const data = (await res.json().catch(() => ({}))) as T;
    return { status: res.status, ok: res.ok, data };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchInviteCard(
  code: string,
  fetchImpl: typeof fetch = fetch,
): Promise<InviteCardData> {
  const clean = code.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (clean.length < 6) {
    return { ok: false, valid: false, style: 'classic', name: null, welcome: null, mode: 'temp', expiresAt: null };
  }
  try {
    const { ok, data } = await fetchJsonWithTimeout<Partial<InviteCardData>>(
      `${EDGE_URL}/api/v6/invite-card?c=${encodeURIComponent(clean)}`,
      { method: 'GET', credentials: 'omit' },
      12_000,
      fetchImpl,
    );
    if (!ok || !data?.ok || !data.valid) {
      return { ok: false, valid: false, style: 'classic', name: null, welcome: null, mode: 'temp', expiresAt: null };
    }
    return {
      ok: true,
      valid: true,
      style: data.style === 'silent' ? 'silent' : 'classic',
      name: typeof data.name === 'string' && data.name.trim() ? data.name.trim() : null,
      welcome: typeof data.welcome === 'string' && data.welcome.trim() ? data.welcome.trim() : null,
      mode: data.mode === 'perm' ? 'perm' : 'temp',
      expiresAt: typeof data.expiresAt === 'number' && Number.isFinite(data.expiresAt) ? data.expiresAt : null,
    };
  } catch {
    return { ok: false, valid: false, style: 'classic', name: null, welcome: null, mode: 'temp', expiresAt: null };
  }
}

function persistGateToken(token: string, expiresAt?: number | null): void {
  try {
    localStorage.setItem(GATE_TOKEN_KEY, token);
  } catch {
    /* private mode */
  }
  if (typeof expiresAt === 'number' && Number.isFinite(expiresAt) && expiresAt > Date.now()) {
    writeTempSession({ exp: expiresAt, via: 'code' });
  }
}

export async function redeemInviteCode(
  code: string,
  fetchImpl: typeof fetch = fetch,
): Promise<RedeemResult> {
  const clean = code.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (clean.length < 6) {
    return { ok: false, message: 'كود الدعوة غير صالح — اتأكد من الرابط وجرّب تاني.' };
  }

  let primaryError = '';
  try {
    const fp = (() => {
      try {
        return getFingerprint();
      } catch {
        return 'invite-fp';
      }
    })();
    const res = await fetchJsonWithTimeout<{
      token?: string;
      expiresAt?: number;
      ttlMin?: number;
      expel?: string;
      error?: { message?: string };
      message?: string;
    }>(
      `${EDGE_URL}/api/v6/access/verify`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: clean, fp }),
      },
      15_000,
      fetchImpl,
    );
    if (res.ok && res.data?.token) {
      persistGateToken(res.data.token, res.data.expiresAt ?? null);
      return {
        ok: true,
        token: res.data.token,
        expiresAt: res.data.expiresAt ?? null,
        ttlMin: res.data.ttlMin ?? null,
      };
    }
    primaryError = res.data?.error?.message || res.data?.message || '';
  } catch (e) {
    primaryError = e instanceof Error && e.name === 'AbortError'
      ? 'الاتصال أخد وقت طويل — اتأكد من النت وجرّب تاني.'
      : '';
  }

  // Legacy fallback matching Gate.tsx (for codes minted in legacy KV/D1 store)
  try {
    const fallback = await fetchJsonWithTimeout<{
      token?: string;
      error?: { message?: string };
      message?: string;
    }>(
      `${EDGE_URL}/api/gate/redeem`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: clean }),
      },
      12_000,
      fetchImpl,
    );
    if (fallback.ok && fallback.data?.token) {
      persistGateToken(fallback.data.token, null);
      return { ok: true, token: fallback.data.token, expiresAt: null, ttlMin: null };
    }
    const fbErr = fallback.data?.error?.message || fallback.data?.message || '';
    return {
      ok: false,
      message: primaryError || fbErr || 'الدعوة دي مش شغالة أو انتهت صلاحيتها — جرّب تاني أو ارجع للبوابة.',
    };
  } catch {
    return {
      ok: false,
      message: primaryError || 'تعذّر الاتصال بخادم صفقة دلوقتي — اتأكد من الإنترنت وجرّب تاني.',
    };
  }
}
