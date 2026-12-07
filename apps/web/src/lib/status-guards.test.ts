// Regression tests — /status crash (2026-12-07, Omar's phone screenshot):
// the page rendered TanStack Router's «Something went wrong!» + «Cannot read
// properties of undefined (reading 'toLocaleString')» and went fully blank.
// Root cause: /api/v6/failover returned `replica: {error}` (no `products`) when
// the replica status timed out, and FailoverCard called
// `f.replica.products.toLocaleString()` on it. The same crash class existed for
// any check without `ms` and any d1 field without a number.
// These tests pin the page-side contract: partial payloads render '—', never throw.
import { describe, expect, it } from 'vitest';
import { num, normalizeStatus } from './status-guards';
import type { StatusSummary } from './status-guards';

const base: StatusSummary = {
  at: '2026-12-07T11:00:24.000Z',
  ok: true,
  checks: [
    { id: 'api', name: 'API', nameEn: 'API', url: 'https://x', ok: true, ms: 206, code: 200, uptime24: 99.1, uptime7d: 99.5, p50: 180, last: [['2026-12-07T10:50:00.000Z', 200, 1]] },
  ],
  incidents: [],
  d1: { reads: 29538203, readCap: 5000000, readPct: 590.8, writes: 38202, writeCap: 100000, writePct: 38.2, level: 'ok', source: 'metered', day: '2026-12-07' },
};

describe('num() — never throws toLocaleString on a missing value', () => {
  it('renders a dash for undefined / null / NaN / Infinity / non-numbers', () => {
    expect(num(undefined)).toBe('—');
    expect(num(null)).toBe('—');
    expect(num(NaN)).toBe('—');
    expect(num(Infinity)).toBe('—');
    expect(num('61133')).toBe('—');
  });
  it('formats real numbers with thousands separators', () => {
    expect(num(61133)).toBe('61,133');
    expect(num(0)).toBe('0');
  });
});

describe('normalizeStatus() — partial payloads cannot crash the page', () => {
  it('fills a check missing ms/last with safe defaults', () => {
    const partial = { ...base, checks: [{ ...base.checks[0], ms: undefined, last: undefined } as unknown as StatusSummary['checks'][number]] };
    const n = normalizeStatus(partial);
    expect(n.checks[0]!.ms).toBe(0);
    expect(n.checks[0]!.last).toEqual([]);
    expect(n.ok).toBe(true);
  });
  it('fills d1 fields missing numbers with 0', () => {
    const partial = { ...base, d1: { ...base.d1, reads: undefined, readPct: undefined } as unknown as StatusSummary['d1'] };
    const n = normalizeStatus(partial);
    expect(n.d1!.reads).toBe(0);
    expect(n.d1!.readPct).toBe(0);
    expect(n.d1!.writes).toBe(38202);
  });
  it('drops malformed last-points instead of passing them to Bars', () => {
    const partial = { ...base, checks: [{ ...base.checks[0], last: [['2026-12-07T10:50:00.000Z', 200, 1], null, ['bad']] } as unknown as StatusSummary['checks'][number]] };
    const n = normalizeStatus(partial);
    expect(n.checks[0]!.last).toHaveLength(1);
  });
  it('passes a complete payload through unchanged', () => {
    const n = normalizeStatus(base);
    expect(n.checks[0]!.ms).toBe(206);
    expect(n.d1!.readPct).toBe(590.8);
    expect(n.ok).toBe(true);
  });
  it('recomputes ok from checks (a failing check means not-ok)', () => {
    const n = normalizeStatus({ ...base, ok: true, checks: [{ ...base.checks[0]!, ok: false }] });
    expect(n.ok).toBe(false);
  });
});
