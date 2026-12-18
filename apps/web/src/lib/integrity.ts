// Intelligent startup integrity self-check & lightweight client-side tamper awareness.
// Piggybacks on /api/health (zero extra D1 reads). Server remains the sole source of truth.
import { EDGE_URL } from './auth-tokens';

export interface IntegrityReport {
  ok: boolean;
  checkedAt: number;
  apiOk: boolean;
  clockSkewMs: number;
  tamperPurged: string[];
  recoveredKeys: string[];
  swHealthy: boolean;
}

const TOKEN_KEY = 'safqa.gate.v1';
const TEMP_KEY = 'safqa.temp.session';
const WL_KEY = 'safqa.wl.ticket';
const rawFetch: typeof fetch = typeof window !== 'undefined' ? window.fetch.bind(window) : globalThis.fetch.bind(globalThis);

function parseJwtPayload(tok: string): Record<string, unknown> | null {
  const parts = tok.split('.');
  if (parts.length !== 3) return null;
  try {
    const b64 = parts[1]!.replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
    return JSON.parse(atob(b64 + pad)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Verify local gate state has not been forged or corrupted; purge obvious tampering before React trusts it. */
export function auditLocalGateState(now = Date.now()): { tamperPurged: string[]; recoveredKeys: string[] } {
  const tamperPurged: string[] = [];
  const recoveredKeys: string[] = [];
  try {
    const tok = localStorage.getItem(TOKEN_KEY);
    let validTok = false;
    let tokenExpMs: number | null = null;
    if (tok) {
      const p = parseJwtPayload(tok);
      const exp = typeof p?.exp === 'number' ? p.exp * 1000 : null;
      const iat = typeof p?.iat === 'number' ? p.iat * 1000 : null;
      if (!p || p.typ !== 'gate' || (exp != null && exp <= now) || (iat != null && iat > now + 180_000)) {
        localStorage.removeItem(TOKEN_KEY);
        tamperPurged.push(TOKEN_KEY);
      } else {
        validTok = true;
        tokenExpMs = exp;
      }
    }
    const rawTemp = localStorage.getItem(TEMP_KEY);
    if (rawTemp) {
      try {
        const parsed = JSON.parse(rawTemp) as { exp?: unknown; via?: unknown };
        const exp = typeof parsed?.exp === 'number' ? parsed.exp : 0;
        // Forged local temp session without a valid token, or extended past the server-signed token's exp
        if (!validTok || exp <= now || (tokenExpMs != null && exp > tokenExpMs + 60_000)) {
          localStorage.removeItem(TEMP_KEY);
          tamperPurged.push(TEMP_KEY);
        }
      } catch {
        localStorage.removeItem(TEMP_KEY);
        recoveredKeys.push(TEMP_KEY);
      }
    }
    const wl = localStorage.getItem(WL_KEY);
    if (wl && wl.split('.').length !== 3) {
      localStorage.removeItem(WL_KEY);
      recoveredKeys.push(WL_KEY);
    }
  } catch { /* storage unavailable */ }
  return { tamperPurged, recoveredKeys };
}

let inflight: Promise<IntegrityReport> | null = null;

export function runStartupIntegrityCheck(): Promise<IntegrityReport> {
  if (inflight) return inflight;
  inflight = (async () => {
    const { tamperPurged, recoveredKeys } = auditLocalGateState();
    let apiOk = false;
    let clockSkewMs = 0;
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 5000);
      try {
        const r = await rawFetch(`${EDGE_URL}/api/health`, { method: 'GET', signal: ctl.signal });
        if (r.ok) {
          const j = (await r.json().catch(() => null)) as { ok?: boolean; ts?: number; at?: string } | null;
          apiOk = Boolean(j?.ok);
          const serverMs = typeof j?.ts === 'number' ? j.ts : (j?.at ? Date.parse(j.at) : NaN);
          if (Number.isFinite(serverMs)) clockSkewMs = Math.round(Date.now() - serverMs);
        }
      } finally { clearTimeout(t); }
    } catch { apiOk = false; }

    let swHealthy = true;
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        for (const reg of regs) {
          if (reg.installing === null && reg.waiting === null && reg.active === null) {
            swHealthy = false;
            void reg.unregister();
          }
        }
      }
    } catch { /* ignore */ }

    const report: IntegrityReport = {
      ok: apiOk && swHealthy && tamperPurged.length === 0,
      checkedAt: Date.now(),
      apiOk,
      clockSkewMs,
      tamperPurged,
      recoveredKeys,
      swHealthy,
    };
    try { (window as unknown as { __safqaIntegrity?: IntegrityReport }).__safqaIntegrity = report; } catch { /* ignore */ }
    return report;
  })();
  return inflight;
}
