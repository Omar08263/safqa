import { describe, expect, it } from 'vitest';
import { ingest, rate, summarize } from './rum';

describe('rum', () => {
  it('rates with web-vitals thresholds when no rating is sent', () => {
    expect(rate('LCP', 2400)).toBe('g');
    expect(rate('LCP', 3000)).toBe('n');
    expect(rate('INP', 900)).toBe('p');
    expect(rate('CLS', 50, 'poor')).toBe('p');
  });
  it('ingests valid metrics only and aggregates per surface', () => {
    const m = new Map<string, number>();
    expect(
      ingest(
        {
          m: [
            { n: 'LCP', v: 1200, r: 'good' },
            { n: 'XSS', v: 1 },
            { n: 'INP', v: -5 },
            { n: 'CLS', v: 1e9 },
          ],
        },
        m,
        '2026-12-09',
      ),
    ).toBe(1);
    ingest({ app: 1, m: [{ n: 'LCP', v: 5000 }] }, m, '2026-12-09');
    expect(m.get('rum:2026-12-09:web:LCP:g')).toBe(1);
    expect(m.get('rum:2026-12-09:app:LCP:p')).toBe(1);
    const s = summarize(
      [...m.entries()].map(([key, count]) => ({ key, count })),
    );
    expect(s['web:2026-12-09']?.LCP).toMatchObject({
      n: 1,
      good: 1,
      avg: 1200,
      goodPct: 100,
    });
    expect(s['app:2026-12-09']?.LCP).toMatchObject({
      n: 1,
      poor: 1,
      avg: 5000,
      goodPct: 0,
    });
  });
});
