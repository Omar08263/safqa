// 🟢 نبض صفقة from the Worker cron (fallback until the GitHub Actions pulse workflow can be
// enabled): same checks as deploy/status/probe.mjs, every 20 min, one KV write per run
// (72/day of the 1k free KV writes), 7-day rolling history. Zero D1 writes.
import type { Env } from '../util';
import { systemOn } from './registry';

const KEY = 'sys:uptime:v1';
const UA = 'SafqaPulse/1 (+https://safqaeg.pages.dev/status)';
type Pt = [string, number, 0 | 1];
interface Hist { points: Record<string, Pt[]>; incidents: { id: string; at: string; until: string | null; note: string }[] }
const CHECKS: { id: string; name: string; nameEn: string; url: string; range?: boolean; ok: (s: number, t: string) => boolean }[] = [
  { id: 'site', name: 'الموقع', nameEn: 'Website', url: 'https://safqaeg.pages.dev/', ok: (s, t) => s === 200 && t.includes('صفقة') },
  { id: 'product', name: 'صفحات المنتجات + كارت المشاركة', nameEn: 'Product pages + share card', url: 'https://safqaeg.pages.dev/p/p39da220c22786eeec61c', ok: (s, t) => s === 200 && t.includes('application/ld+json') },
  { id: 'catalog', name: 'الكتالوج والأسعار', nameEn: 'Catalog & prices', url: 'https://safqa-api.safqaeg.workers.dev/api/v5/meta', ok: (s, t) => s === 200 && t.length > 20 },
  { id: 'hub', name: 'لوحة التحكم Safqa Hub', nameEn: 'Safqa Hub', url: 'https://safqa-admin.pages.dev/', ok: (s) => s === 200 },
  // The real download a phone makes: GET the latest release asset (GitHub 302 → signed CDN), first byte only.
  // (The old check hit api.github.com, which rate-limits Cloudflare's shared IPs with 403 → false alarms.)
  { id: 'app', name: 'تحميل التطبيق (APK)', nameEn: 'App download (APK)', url: 'https://github.com/Omar08263/safqa/releases/latest/download/safqa.apk', range: true, ok: (s) => s === 200 || s === 206 },
];

async function probe(c: (typeof CHECKS)[number]) {
  const t0 = Date.now();
  try {
    const r = await fetch(c.url, { headers: { 'user-agent': UA, accept: '*/*', ...(c.range ? { range: 'bytes=0-0' } : {}) }, redirect: 'follow', signal: AbortSignal.timeout(15000) });
    const t = c.range ? (await r.body?.cancel(), '') : await r.text();
    return { id: c.id, ok: c.ok(r.status, t), ms: Date.now() - t0, code: r.status };
  } catch { return { id: c.id, ok: false, ms: Date.now() - t0, code: 0 }; }
}

// The product check must probe a product that exists NOW: the old fixed id was re-keyed away by
// the merge-repair, so the check measured a dead URL (36% red) while real product pages worked.
// Take the current top deal's id, then require its share card (ld+json) — the real user path.
async function probeProduct() {
  const t0 = Date.now();
  try {
    const dr = await fetch('https://safqa-api.safqaeg.workers.dev/api/v5/deals?limit=1', { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(15000) });
    if (!dr.ok) return { id: 'product', ok: false, ms: Date.now() - t0, code: dr.status };
    const dj = (await dr.json()) as { items?: { id?: string }[] };
    const id = dj.items?.[0]?.id;
    if (!id) return { id: 'product', ok: false, ms: Date.now() - t0, code: 0 };
    const r = await fetch(`https://safqaeg.pages.dev/p/${id}`, { headers: { 'user-agent': UA, accept: '*/*' }, redirect: 'follow', signal: AbortSignal.timeout(15000) });
    const t = await r.text();
    return { id: 'product', ok: r.status === 200 && t.includes('application/ld+json'), ms: Date.now() - t0, code: r.status };
  } catch { return { id: 'product', ok: false, ms: Date.now() - t0, code: 0 }; }
}

// APK monitor false alarms (api.github.com 403 from shared Cloudflare IPs) before the checker fix: the real
// download worked (verified 302 → 200, 69.6 MB). Shown as up and their incidents labelled as false alarms.
const APK_FALSE_UNTIL = Date.parse('2026-11-25T05:16:00Z');
const fixFalse = (hist: Hist) => {
  for (const p of hist.points.app ?? []) if (!p[2] && Date.parse(p[0]) < APK_FALSE_UNTIL) p[2] = 1;
  for (const i of hist.incidents) if (i.id === 'app' && Date.parse(i.at) < APK_FALSE_UNTIL) { i.note = 'تحميل التطبيق (APK): إنذار خاطئ — اتحل (الفاحص كان بيتمنع من GitHub API، والتحميل نفسه كان شغال)'; i.until ??= new Date(APK_FALSE_UNTIL).toISOString(); }
  return hist;
};

export async function uptimeTick(env: Env, d: Date) {
  if (d.getUTCMinutes() % 20 >= 10) return null;
  if (!(await systemOn(env, 'uptime'))) return null;
  const hist = fixFalse((await env.KV.get<Hist>(KEY, 'json')) ?? { points: {}, incidents: [] });
  const at = d.toISOString();
  // The 'api' check measures what a user experiences: a real catalog read through the failover
  // tiers (/api/v5/meta must answer 200 with real products). A raw D1 probe alone marked the API
  // down all day while users were served fine from replica/static tiers (2026-12-03). The D1
  // state stays honest on the page via the budget card (/api/v6/status d1 field) and in the
  // incident note when the user-facing read actually fails.
  const t0 = Date.now();
  let dbOk = true; try { await env.DB.prepare('SELECT key FROM kstate LIMIT 1').first(); } catch { dbOk = false; }
  let metaOk = false, metaCode = 0;
  try {
    const r = await fetch('https://safqa-api.safqaeg.workers.dev/api/v5/meta', { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(15000) });
    metaCode = r.status;
    if (r.ok) { const j = (await r.json()) as { products?: number }; metaOk = (j.products ?? 0) > 0; }
  } catch { metaOk = false; }
  const apiRes = { id: 'api', ok: metaOk, ms: Date.now() - t0, code: metaCode || (metaOk ? 200 : 503), note: metaOk ? undefined : `واجهة البرمجة (API) وقاعدة البيانات: قراءة الكتالوج فشلت (${metaCode || 'timeout'})${dbOk ? '' : ' — D1 مش بيرد (حصة/عطل)'}` };
  const [productRes, ...restRes] = await Promise.all([probeProduct(), ...CHECKS.filter((c) => c.id !== 'product').map(probe)]);
  const res = [apiRes, productRes, ...restRes];
  const week = Date.now() - 7 * 86400_000;
  for (const r of res) {
    const pts = (hist.points[r.id] ??= []);
    pts.push([at, r.ms, r.ok ? 1 : 0]);
    hist.points[r.id] = pts.filter((p) => Date.parse(p[0]) > week);
    const open = hist.incidents.find((x) => x.id === r.id && !x.until);
    const name = r.id === 'api' ? 'واجهة البرمجة (API) وقاعدة البيانات' : CHECKS.find((c) => c.id === r.id)!.name;
    if (!r.ok && !open) hist.incidents.unshift({ id: r.id, at, until: null, note: (r as { note?: string }).note ?? `${name}: ${r.code || 'timeout'}` });
    if (r.ok && open) open.until = at;
  }
  hist.incidents = hist.incidents.slice(0, 50);
  await env.KV.put(KEY, JSON.stringify(hist));
  return res;
}

export async function uptimeSummary(env: Env) {
  const raw = await env.KV.get<Hist>(KEY, { type: 'json', cacheTtl: 120 });
  if (!raw) return null;
  const hist = fixFalse(raw);
  const day = Date.now() - 86400_000;
  const pct = (p: Pt[]) => (p.length ? Math.round((1000 * p.filter((x) => x[2]).length) / p.length) / 10 : null);
  const med = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]! : null);
  const all = [{ id: 'api', name: 'واجهة البرمجة (API) وقاعدة البيانات', nameEn: 'API & database', url: 'https://safqa-api.safqaeg.workers.dev/api/health' }, ...CHECKS];
  const checks = all.map((c) => {
    const pts = hist.points[c.id] ?? []; const last = pts[pts.length - 1];
    const d = pts.filter((p) => Date.parse(p[0]) > day);
    return { id: c.id, name: c.name, nameEn: c.nameEn, url: c.url, ok: Boolean(last?.[2]), ms: last?.[1] ?? 0, code: last?.[2] ? 200 : 0, uptime24: pct(d), uptime7d: pct(pts), p50: med(d.filter((p) => p[2]).map((p) => p[1])), last: pts.slice(-48) };
  });
  const at = checks.map((c) => c.last[c.last.length - 1]?.[0] ?? '').sort().pop() ?? new Date().toISOString();
  return { at, ok: checks.every((c) => c.ok), checks, incidents: hist.incidents.slice(0, 10), source: 'worker-cron' };
}
