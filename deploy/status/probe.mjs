// 🟢 Safqa uptime probe (Upptime-style, MIT idea): run by .github/workflows/pulse.yml every
// ~10 minutes. Appends to DATA/status/history.json (7 days) and writes DATA/status/summary.json,
// which the site's /status page and the Hub read from raw.githubusercontent.com.
// Usage: node probe.mjs <dataDir>
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const DATA = process.argv[2] || 'status-data';
const UA = 'SafqaPulse/1 (+https://safqaeg.pages.dev/status)';
const CHECKS = [
  { id: 'site', name: 'الموقع', nameEn: 'Website', url: 'https://safqaeg.pages.dev/', expect: (r, t) => r.status === 200 && t.includes('صفقة') },
  // Dynamic target: the old fixed product id was re-keyed away by the merge-repair, so the check
  // measured a dead URL. Resolve the current top deal's id at probe time (see probeProduct below).
  { id: 'product', name: 'صفحات المنتجات + كارت المشاركة', nameEn: 'Product pages + share card', url: 'https://safqaeg.pages.dev/p/p39da220c22786eeec61c', expect: (r, t) => r.status === 200 && t.includes('application/ld+json') },
  // User-experience probe: a real catalog read through the failover tiers must answer with real
  // products. (The old /api/health ok:true check marked the API down whenever the D1 free quota
  // was exhausted, even while users were served fine from replica/static tiers — 2026-12-03.
  // The D1 budget itself is displayed honestly on /status from /api/v6/status.)
  { id: 'api', name: 'واجهة البرمجة (API)', nameEn: 'API', url: 'https://safqa-api.safqaeg.workers.dev/api/v5/meta', expect: (r, t) => { if (r.status !== 200) return false; try { return (JSON.parse(t).products ?? 0) > 0; } catch { return false; } } },
  { id: 'catalog', name: 'الكتالوج والأسعار', nameEn: 'Catalog & prices', url: 'https://safqa-api.safqaeg.workers.dev/api/v5/deals?limit=1', expect: (r, t) => r.status === 200 && t.includes('"items"') },
  { id: 'hub', name: 'لوحة التحكم Safqa Hub', nameEn: 'Safqa Hub', url: 'https://safqa-admin.pages.dev/', expect: (r) => r.status === 200 },
  { id: 'app', name: 'تحميل التطبيق (APK)', nameEn: 'App download (APK)', url: 'https://github.com/Omar08263/safqa/releases/latest/download/safqa.apk', range: true, expect: (r) => r.status === 200 || r.status === 206 }, // real download (first byte); api.github.com 403s unauthenticated runners
];

async function probe(c) {
  const t0 = Date.now();
  try {
    const r = await fetch(c.url, { headers: { 'user-agent': UA, accept: '*/*', ...(c.range ? { range: 'bytes=0-0' } : {}) }, redirect: 'follow', signal: AbortSignal.timeout(20000) });
    const text = c.range ? (await r.body?.cancel(), '') : await r.text();
    return { id: c.id, ok: Boolean(c.expect(r, text)), ms: Date.now() - t0, code: r.status };
  } catch (e) {
    return { id: c.id, ok: false, ms: Date.now() - t0, code: 0, err: String(e).slice(0, 120) };
  }
}

// Product check probes a product that exists NOW (top deal), not a fixed id that can be re-keyed.
async function probeProduct() {
  const t0 = Date.now();
  try {
    const dr = await fetch('https://safqa-api.safqaeg.workers.dev/api/v5/deals?limit=1', { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(20000) });
    if (!dr.ok) return { id: 'product', ok: false, ms: Date.now() - t0, code: dr.status };
    const dj = await dr.json();
    const id = dj.items?.[0]?.id;
    if (!id) return { id: 'product', ok: false, ms: Date.now() - t0, code: 0 };
    const r = await fetch(`https://safqaeg.pages.dev/p/${id}`, { headers: { 'user-agent': UA, accept: '*/*' }, redirect: 'follow', signal: AbortSignal.timeout(20000) });
    const text = await r.text();
    return { id: 'product', ok: r.status === 200 && text.includes('application/ld+json'), ms: Date.now() - t0, code: r.status };
  } catch (e) {
    return { id: 'product', ok: false, ms: Date.now() - t0, code: 0, err: String(e).slice(0, 120) };
  }
}

const dir = join(DATA, 'status'); mkdirSync(dir, { recursive: true });
const hp = join(dir, 'history.json');
const hist = existsSync(hp) ? JSON.parse(readFileSync(hp, 'utf8')) : { points: {}, incidents: [] };
// APK false alarms before the checker fix (api.github.com 403; the download itself worked).
const APK_FALSE_UNTIL = Date.parse('2026-11-25T05:16:00Z');
for (const p of hist.points?.app ?? []) if (!p[2] && Date.parse(p[0]) < APK_FALSE_UNTIL) p[2] = 1;
for (const i of hist.incidents ?? []) if (i.id === 'app' && Date.parse(i.at) < APK_FALSE_UNTIL) { i.note = 'تحميل التطبيق (APK): إنذار خاطئ — اتحل'; i.until ??= new Date(APK_FALSE_UNTIL).toISOString(); }
const at = new Date().toISOString();
let results = await Promise.all(CHECKS.map((c) => (c.id === 'product' ? probeProduct() : probe(c))));
// One retry for failures (transient network blips shouldn't page anyone).
results = await Promise.all(results.map(async (r, i) => (r.ok ? r : (CHECKS[i].id === 'product' ? probeProduct() : probe(CHECKS[i])))));
const week = Date.now() - 7 * 86400_000, day = Date.now() - 86400_000;
for (const r of results) {
  const pts = (hist.points[r.id] ??= []);
  pts.push([at, r.ms, r.ok ? 1 : 0]);
  hist.points[r.id] = pts.filter((p) => Date.parse(p[0]) > week);
  const open = hist.incidents.find((x) => x.id === r.id && !x.until);
  if (!r.ok && !open) hist.incidents.unshift({ id: r.id, at, until: null, note: `${CHECKS.find((c) => c.id === r.id).name}: ${r.code || 'timeout'}` });
  if (r.ok && open) open.until = at;
}
hist.incidents = hist.incidents.slice(0, 50);
const pct = (pts) => (pts.length ? Math.round((1000 * pts.filter((p) => p[2]).length) / pts.length) / 10 : null);
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const summary = {
  at, ok: results.every((r) => r.ok),
  checks: CHECKS.map((c) => {
    const r = results.find((x) => x.id === c.id); const pts = hist.points[c.id] ?? [];
    const d = pts.filter((p) => Date.parse(p[0]) > day);
    return { id: c.id, name: c.name, nameEn: c.nameEn, url: c.url, ok: r.ok, ms: r.ms, code: r.code, uptime24: pct(d), uptime7d: pct(pts), p50: median(d.filter((p) => p[2]).map((p) => p[1])), last: pts.slice(-48) };
  }),
  incidents: hist.incidents.slice(0, 10),
};
writeFileSync(hp, JSON.stringify(hist));
writeFileSync(join(dir, 'summary.json'), JSON.stringify(summary));
console.log(summary.ok ? 'all ok' : 'DEGRADED', results.map((r) => `${r.id}:${r.ok ? 'ok' : 'FAIL'}:${r.ms}ms`).join(' '));
