#!/usr/bin/env node
// Reuse the live site's static failover snapshot when it is fresh (<6h), so a
// burst of deploys does not rebuild it from Turso every time (2026-12-09:
// 43 deploys in ~4.5h burned ~173M extra Turso reads). Exit 1 when stale or
// unavailable; the workflow then falls back to build-static-turso.mjs.
import { mkdirSync, writeFileSync, rmSync, renameSync } from 'node:fs';
import { join } from 'node:path';

const SITE = (process.env.SITE_URL || 'https://safqaeg.pages.dev').replace(/\/$/, '');
const OUT = process.env.OUT;
const MAX_AGE_MS = 6 * 60 * 60 * 1000;
if (!OUT) { console.error('fb-reuse: OUT not set'); process.exit(1); }

const get = async (path) => {
  const r = await fetch(`${SITE}/fb/v5/${path}?x=${Date.now()}`);
  if (!r.ok) throw new Error(`${r.status} ${path}`);
  return r.text();
};

try {
  const metaText = await get('meta.json');
  const at = Date.parse(JSON.parse(metaText).at || '');
  if (!at || Date.now() - at > MAX_AGE_MS) {
    console.log(`fb-reuse: live snapshot stale (${metaText.slice(0, 80)}) — rebuilding from Turso`);
    process.exit(1);
  }
  const tmp = `${OUT}.tmp`;
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(join(tmp, 'p'), { recursive: true });
  writeFileSync(join(tmp, 'meta.json'), metaText);
  for (const f of ['deals.json', 'search.json']) writeFileSync(join(tmp, f), await get(f));
  let shards = 0;
  const hex = '0123456789abcdef';
  const names = [...hex].flatMap((a) => [...hex].map((b) => `${a}${b}`));
  for (let i = 0; i < names.length; i += 16) {
    await Promise.all(names.slice(i, i + 16).map(async (n) => {
      try { writeFileSync(join(tmp, 'p', `${n}.json`), await get(`p/${n}.json`)); shards++; } catch { /* shard may not exist */ }
    }));
  }
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(join(OUT, '..'), { recursive: true });
  renameSync(tmp, OUT);
  console.log(`fb-reuse: reused live snapshot from ${new Date(at).toISOString()} (${shards} shards), zero Turso reads`);
} catch (e) {
  console.log(`fb-reuse: unavailable (${e.message}) — rebuilding from Turso`);
  process.exit(1);
}
