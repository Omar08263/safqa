#!/usr/bin/env node
// 🔀 Static failover snapshot (tier 4, docs/db-failover.md): JSON files shipped inside the Pages site so the API
// and the web app keep answering when D1, the replica DO and KV are all unavailable.
// Source: the replica Durable Object's export (owner-only, no D1 reads). Output (OUT, default ~/.safqa/pages-assets/fb/v5):
//   meta.json      { meta, drops, at }
//   deals.json     { all|<cat>: { heat|drop|price|new: SearchRes (48 items) } }
//   search.json    { at, cols, rows }  compact index of every product (client-side search)
//   p/<xx>.json    full product page JSON for ids p<xx>… (256 shards)
// Usage: SAFQA_OPS_SECRET=… node deploy/fallback/build-static.mjs   (reads PUSH_SECRET from ~/.safqa/edge.env if unset)
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const API = (process.env.SAFQA_EDGE || 'https://safqa-api.safqaeg.workers.dev').replace(/\/$/, '');
const OUT = process.env.OUT || join(homedir(), '.safqa/pages-assets/fb/v5');
let secret = process.env.SAFQA_OPS_SECRET || '';
if (!secret && existsSync(join(homedir(), '.safqa/edge.env'))) secret = (readFileSync(join(homedir(), '.safqa/edge.env'), 'utf8').match(/^PUSH_SECRET=(.*)$/m)?.[1] ?? '').trim().replace(/^['"]|['"]$/g, '');
if (!secret) { console.error('fallback: no ops secret — skipped'); process.exit(0); }
const get = async (q) => {
  const r = await fetch(`${API}/api/v2/owner/failover/export?${q}`, { headers: { 'x-safqa-ops': secret } });
  if (!r.ok) throw new Error(`${r.status} ${q}: ${(await r.text()).slice(0, 120)}`);
  return r.json();
};
const tmp = `${OUT}.tmp`;
rmSync(tmp, { recursive: true, force: true }); mkdirSync(join(tmp, 'p'), { recursive: true });
const t0 = Date.now();
const meta = await get('part=meta');
writeFileSync(join(tmp, 'meta.json'), JSON.stringify(meta));
const deals = await get('part=deals');
for (const c of Object.values(deals)) for (const r of Object.values(c)) { r.items = r.items.slice(0, 24); r.more = false; }
writeFileSync(join(tmp, 'deals.json'), JSON.stringify(deals));
const rows = await get('part=index');
writeFileSync(join(tmp, 'search.json'), JSON.stringify({ at: meta.at, cols: ['id', 'title', 'titleAr', 'brand', 'category', 'price', 'listPrice', 'store', 'heat', 'image', 'inStock', 'offers', 'dropPct', 'cond', 'url', 'checkedAt'], rows }));
let n = 0;
for (let i = 0; i < 256; i += 16) {
  const got = await get(`part=buckets&b=${i}:16`);
  for (const [b, items] of Object.entries(got)) { n += items.length; writeFileSync(join(tmp, 'p', `${b}.json`), JSON.stringify(items.map(({ history, similar, ...p }) => ({ ...p, similar: [], history: [] }))));  /* series keeps the chart */ }
}
if (rows.length < 100 || n < rows.length * 0.9) { console.error(`fallback: suspicious export (${rows.length} index rows, ${n} product pages) — keeping the previous snapshot`); process.exit(1); }
rmSync(OUT, { recursive: true, force: true }); mkdirSync(join(OUT, '..'), { recursive: true }); renameSync(tmp, OUT);
console.log(`fallback: ${rows.length} products, ${n} product pages, data at ${meta.at} → ${OUT} (${Date.now() - t0} ms)`);
