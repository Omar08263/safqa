#!/usr/bin/env node
// 🔀 Static failover snapshot (tier 4) built from Turso + the public API — no ops
// secret needed. Replaces the replica-export path (build-static.mjs) whose secret
// is unavailable in CI, which froze /fb/v5 at the 2026-11-25 demo snapshot
// (229 products, UUID ids -> dead product links; ZG smoke 2026-12-04).
// Output (OUT, default ~/.safqa/pages-assets/fb/v5): meta.json, deals.json,
// search.json, p/<xx>.json (shards for products appearing in deals lists).
// Env: TURSO_DB_URL, TURSO_FB_TOKEN (or TURSO_DB_TOKEN), SAFQA_EDGE, OUT,
//      FB_SKIP_PRODUCTS=1 to skip p shards.
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const API = (process.env.SAFQA_EDGE || 'https://safqa-api.safqaeg.workers.dev').replace(/\/$/, '');
// Default must match the live catalog account in apps/edge/wrangler.toml (om5r since
// the 2026-12-06 flip); the old om4r default + a token for another account made CI
// fail with "turso 404 auth role not found" and ship the stale demo deals.json
// (UUID ids -> dead /p/<uuid> links, live case 2026-12-08).
const TURSO = (process.env.TURSO_DB_URL || 'https://safqa-catalog-om5r.aws-eu-central-1.turso.io').replace(/\/$/, '');
const TOKEN = process.env.TURSO_FB_TOKEN || process.env.TURSO_DB_TOKEN || '';
const OUT = process.env.OUT || join(homedir(), '.safqa/pages-assets/fb/v5');
if (!TOKEN) { console.error('fb-turso: no Turso token — skipped'); process.exit(0); }

const get = async (path) => {
  const r = await fetch(`${API}${path}`, { headers: { 'user-agent': 'SafqaSmokeBot/1.0' }, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`${r.status} ${path}`);
  return r.json();
};
const turso = async (sql, args = []) => {
  const r = await fetch(`${TURSO}/v2/pipeline`, {
    method: 'POST',
    headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ requests: [{ type: 'execute', stmt: { sql, args: args.map((a) => ({ type: 'text', value: String(a) })) } }, { type: 'close' }] }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!r.ok) throw new Error(`turso ${r.status}: ${(await r.text()).slice(0, 160)}`);
  const j = await r.json();
  const res = j.results?.[0]?.response?.result;
  if (!res) throw new Error(`turso: no result ${JSON.stringify(j).slice(0, 160)}`);
  return res.rows.map((row) => row.map((c) => (c.type === 'null' ? null : c.type === 'integer' || c.type === 'float' ? Number(c.value) : c.value)));
};

const tmp = `${OUT}.tmp`;
rmSync(tmp, { recursive: true, force: true });
mkdirSync(join(tmp, 'p'), { recursive: true });
const t0 = Date.now();

const meta = await get('/api/v5/meta');
if (!meta.products || meta.products < 1000) { console.error(`fb-turso: suspicious meta (${meta.products}) — keeping previous`); process.exit(1); }
const drops = await get('/api/v5/drops?limit=60');
writeFileSync(join(tmp, 'meta.json'), JSON.stringify({ meta, drops, at: new Date().toISOString() }));

const cats = ['', ...meta.categories.filter((c) => c.n > 0).map((c) => c.slug)];
const deals = {};
const dealIds = new Set();
for (const c of cats) {
  deals[c || 'all'] = {};
  for (const s of ['heat', 'drop', 'price', 'new']) {
    const r = await get(`/api/v5/deals?${c ? `cat=${c}&` : ''}sort=${s}&limit=48`);
    r.items = (r.items || []).slice(0, 24); r.more = false;
    for (const it of r.items) dealIds.add(it.id);
    deals[c || 'all'][s] = r;
  }
}
writeFileSync(join(tmp, 'deals.json'), JSON.stringify(deals));

// Compact search index from the Turso catalog view, chunked by id prefix.
const COLS = ['id', 'title', 'titleAr', 'brand', 'category', 'price', 'listPrice', 'store', 'heat', 'image', 'inStock', 'offers', 'dropPct', 'cond', 'url', 'checkedAt'];
const rows = [];
for (const hex of '0123456789abcdef') {
  const chunk = await turso(
    `SELECT id,title,title_ar,brand,category,price,list_price,store,heat,image,in_stock,n_offers,drop_pct,cond,url,checked_at FROM catalog WHERE id LIKE ?`,
    [`p${hex}%`],
  );
  rows.push(...chunk);
}
if (rows.length < 1000) { console.error(`fb-turso: suspicious index (${rows.length}) — keeping previous`); process.exit(1); }
// Pages rejects files over 25 MiB and the raw index crossed it at 66,934 rows
// (25.1 MiB, deploy failure 2026-12-08): trim fields the fallback card only
// displays approximately (checkedAt to the day, heat/dropPct rounded, long
// titles capped) so the index stays shippable as the catalog grows.
for (const r of rows) {
  if (typeof r[1] === 'string') r[1] = r[1].slice(0, 90);
  if (typeof r[2] === 'string') r[2] = r[2].slice(0, 90);
  if (typeof r[8] === 'number') r[8] = Math.round(r[8]);
  if (typeof r[12] === 'number') r[12] = Math.round(r[12] * 10) / 10;
  if (typeof r[15] === 'string') r[15] = r[15].slice(0, 10);
  if (typeof r[5] === 'number') r[5] = Math.round(r[5]);
  if (typeof r[6] === 'number') r[6] = Math.round(r[6]); // prices: whole EGP in fallback index (2026-12-09 size trim)
}
const indexJson = JSON.stringify({ at: new Date().toISOString(), cols: COLS, rows });
if (indexJson.length > 24.5 * 1024 * 1024) { console.error(`fb-turso: search index ${(indexJson.length / 1048576).toFixed(1)} MiB over Pages-safe size — keeping previous`); process.exit(1); }
writeFileSync(join(tmp, 'search.json'), indexJson);

// Product shards for deals-listed products (the ones fallback cards link to).
let n = 0;
if (!process.env.FB_SKIP_PRODUCTS) {
  const shards = new Map();
  const ids = [...dealIds];
  for (let i = 0; i < ids.length; i += 8) {
    await Promise.all(ids.slice(i, i + 8).map(async (id) => {
      try {
        const p = await get(`/api/v5/product/${id}`);
        const { history, similar, ...rest } = p;
        const b = id.slice(1, 3);
        if (!shards.has(b)) shards.set(b, []);
        shards.get(b).push({ ...rest, similar: [], history: [] });
        n++;
      } catch { /* one missing shard product is fine */ }
    }));
  }
  for (const [b, items] of shards) writeFileSync(join(tmp, 'p', `${b}.json`), JSON.stringify(items));
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, '..'), { recursive: true });
renameSync(tmp, OUT);
console.log(`fb-turso: ${rows.length} index rows, ${n} product shards, meta ${meta.products} products -> ${OUT} (${Date.now() - t0} ms)`);
