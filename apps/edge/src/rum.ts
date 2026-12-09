// Real-user Core Web Vitals (Wave 2, 2026-12-09). The site samples ~10% of sessions with `web-vitals` and
// beacons {LCP, INP, CLS, FCP, TTFB} + Google's rating (good / needs-improvement / poor) here.
// Cost guard: nothing is written per request. Each isolate aggregates in memory and flushes at most once a
// minute as ONE batch of counter upserts into the existing `rate` table (keys rum:<day>:<surface>:<metric>:<g|n|p|sum>,
// 35-day TTL). No IPs, no user ids, no URLs beyond a coarse route template are kept.
import { type Env, fail, rateLimit } from './util';

type Ctx = {
  req: Request;
  env: Env;
  url: URL;
  p: string[];
  exec: ExecutionContext;
};
type On = (m: string, path: string, h: (c: Ctx) => unknown) => void;

export const METRICS = ['LCP', 'INP', 'CLS', 'FCP', 'TTFB'] as const;
export type Metric = (typeof METRICS)[number];
const RATING: Record<string, 'g' | 'n' | 'p'> = {
  good: 'g',
  'needs-improvement': 'n',
  poor: 'p',
};
/** Web-vitals thresholds (good ≤ a, poor > b) — used when a client sends no rating. CLS is ×1000 on the wire. */
export const THRESHOLDS: Record<Metric, [number, number]> = {
  LCP: [2500, 4000],
  INP: [200, 500],
  CLS: [100, 250],
  FCP: [1800, 3000],
  TTFB: [800, 1800],
};
const MAX_VALUE: Record<Metric, number> = {
  LCP: 60_000,
  INP: 30_000,
  CLS: 10_000,
  FCP: 60_000,
  TTFB: 60_000,
};

export function rate(
  metric: Metric,
  value: number,
  given?: string,
): 'g' | 'n' | 'p' {
  const r = given ? RATING[given] : undefined;
  if (r) return r;
  const [a, b] = THRESHOLDS[metric];
  return value <= a ? 'g' : value <= b ? 'n' : 'p';
}

const agg = new Map<string, number>();
let lastFlush = 0;
const cairoDay = () =>
  new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 10);

/** Pure-ish: fold one beacon into the in-memory aggregate. Returns how many metrics were accepted. */
export function ingest(body: unknown, into = agg, day = cairoDay()): number {
  const b = (body ?? {}) as { m?: unknown; app?: unknown };
  const surface = b.app === 1 || b.app === true ? 'app' : 'web';
  let n = 0;
  for (const raw of Array.isArray(b.m) ? b.m.slice(0, 8) : []) {
    const x = raw as { n?: unknown; v?: unknown; r?: unknown };
    const metric = String(x?.n ?? '') as Metric;
    const value = Number(x?.v);
    if (
      !METRICS.includes(metric) ||
      !Number.isFinite(value) ||
      value < 0 ||
      value > MAX_VALUE[metric]
    )
      continue;
    const base = `rum:${day}:${surface}:${metric}`;
    const r = rate(metric, value, typeof x.r === 'string' ? x.r : undefined);
    into.set(`${base}:${r}`, (into.get(`${base}:${r}`) ?? 0) + 1);
    into.set(`${base}:sum`, (into.get(`${base}:sum`) ?? 0) + Math.round(value));
    n++;
  }
  return n;
}

async function flush(env: Env) {
  if (!agg.size) return;
  const items = [...agg.entries()];
  agg.clear();
  lastFlush = Date.now();
  const reset = Math.floor(Date.now() / 1000) + 35 * 86400;
  const sql =
    'INSERT INTO rate (key,count,reset) VALUES (?1,?2,?3) ON CONFLICT(key) DO UPDATE SET count = count + ?2';
  await env.DB.batch(
    items.map(([k, v]) => env.DB.prepare(sql).bind(k, v, reset)),
  ).catch(() => undefined);
}

export type RumSummary = Record<
  string,
  Record<
    string,
    {
      n: number;
      good: number;
      ni: number;
      poor: number;
      avg: number;
      goodPct: number;
    }
  >
>;

/** Pure: rate-table rows → { 'web:2026-12-09': { LCP: {...} } }. */
export function summarize(rows: { key: string; count: number }[]): RumSummary {
  const out: RumSummary = {};
  for (const { key, count } of rows) {
    const [, day, surface, metric, part] = key.split(':');
    if (!day || !surface || !metric || !part) continue;
    const slot = ((out[`${surface}:${day}`] ??= {})[metric] ??= {
      n: 0,
      good: 0,
      ni: 0,
      poor: 0,
      avg: 0,
      goodPct: 0,
    });
    if (part === 'g') slot.good += count;
    else if (part === 'n') slot.ni += count;
    else if (part === 'p') slot.poor += count;
    else if (part === 'sum') slot.avg += count; // sum for now
  }
  for (const day of Object.values(out))
    for (const s of Object.values(day)) {
      s.n = s.good + s.ni + s.poor;
      s.avg = s.n ? Math.round(s.avg / s.n) : 0;
      s.goodPct = s.n ? Math.round((100 * s.good) / s.n) : 0;
    }
  return out;
}

export function registerRum(
  on: On,
  d: { needAdmin: (c: Ctx) => Promise<string> },
) {
  on('POST', '/api/v2/rum', async (c) => {
    const ip = c.req.headers.get('cf-connecting-ip') ?? 'x';
    if (!(await rateLimit(c.env, `rum:${ip}`, 20, 600)))
      return { ok: true, dropped: true };
    const text = await c.req.text();
    if (text.length > 4000) fail(413, 'too_large', 'too large');
    let body: unknown = null;
    try {
      body = JSON.parse(text || '{}');
    } catch {
      fail(400, 'invalid_json', 'Body must be JSON');
    }
    const n = ingest(body);
    if (Date.now() - lastFlush > 60_000) c.exec.waitUntil(flush(c.env));
    return { ok: true, n };
  });
  on('GET', '/api/v2/admin/rum', async (c) => {
    await d.needAdmin(c);
    await flush(c.env);
    const rows = (
      await c.env.DB.prepare(
        "SELECT key, count FROM rate WHERE key LIKE 'rum:%' AND reset > ? ORDER BY key DESC LIMIT 2000",
      )
        .bind(Math.floor(Date.now() / 1000))
        .all<{ key: string; count: number }>()
    ).results;
    return {
      thresholds: THRESHOLDS,
      note: 'CLS is ×1000. goodPct ≥ 75 on every metric = passes Core Web Vitals.',
      days: summarize(rows),
    };
  });
}
