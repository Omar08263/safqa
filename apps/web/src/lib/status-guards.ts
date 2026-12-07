// Pure helpers for the /status page (2026-12-07 crash: a partial payload from
// /api/v6/status or /api/v6/failover crashed the whole page with
// «Cannot read properties of undefined (reading 'toLocaleString')»).
// Kept in lib (no React/window imports) so unit tests can load them in node.
export interface StatusCheck { id: string; name: string; nameEn: string; url: string; ok: boolean; ms: number; code: number; uptime24: number | null; uptime7d: number | null; p50: number | null; last: [string, number, 0 | 1][] }
export interface D1Budget { reads: number; readCap: number; readPct: number; writes: number; writeCap: number; writePct: number; level: 'ok' | 'warn' | 'throttle' | 'critical'; source: string; day: string }
export interface StatusSummary { at: string; ok: boolean; checks: StatusCheck[]; incidents: { id: string; at: string; until: string | null; note: string }[]; d1?: D1Budget | null }

/** Number guard: a missing/non-numeric value must render '—', never throw `toLocaleString` on undefined. */
export const num = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? n.toLocaleString('en-US') : '—');
const numOr = (n: unknown, fallback: number) => (typeof n === 'number' && Number.isFinite(n) ? n : fallback);

/** Sanitize a status payload from either source: producers promise full shapes, but a stale/partial
 * payload must never crash the page (replica `{error}` without `products` crashed FailoverCard;
 * a check without `ms` would crash the checks list the same way). */
export function normalizeStatus(s: StatusSummary): StatusSummary {
  const checks = (s.checks ?? []).map((c) => ({
    ...c,
    ms: numOr(c.ms, 0),
    uptime24: typeof c.uptime24 === 'number' ? c.uptime24 : null,
    uptime7d: typeof c.uptime7d === 'number' ? c.uptime7d : null,
    last: Array.isArray(c.last) ? c.last.filter((p): p is StatusCheck['last'][number] => Array.isArray(p) && p.length >= 3 && typeof p[1] === 'number') : [],
  }));
  const d1 = s.d1 ? {
    ...s.d1,
    reads: numOr(s.d1.reads, 0), readCap: numOr(s.d1.readCap, 0), readPct: numOr(s.d1.readPct, 0),
    writes: numOr(s.d1.writes, 0), writeCap: numOr(s.d1.writeCap, 0), writePct: numOr(s.d1.writePct, 0),
  } : s.d1;
  return { ...s, checks, incidents: s.incidents ?? [], d1, ok: checks.length ? checks.every((c) => c.ok) : s.ok };
}
