#!/usr/bin/env node
// Pull the static failover snapshot from the public read-only mirror (GitHub Omar08263/safqa-snapshot via jsDelivr,
// then raw.githubusercontent) when the live /fb/v5 copy is missing or broken. No D1 / Turso reads.
// Usage: OUT=... node deploy/fallback/reuse-mirror-fb.mjs
import { mkdirSync, writeFileSync, rmSync, renameSync } from 'node:fs';
import { join } from 'node:path';
const OUT = process.env.OUT;
if (!OUT) { console.error('fb-mirror: OUT not set'); process.exit(1); }
const BASES = ['https://cdn.jsdelivr.net/gh/Omar08263/safqa-snapshot@main/v5', 'https://raw.githubusercontent.com/Omar08263/safqa-snapshot/main/v5'];
const isJson = (t, start) => typeof t === 'string' && t.trimStart().startsWith(start);
async function pull(base) {
  const get = async (p) => { const r = await fetch(base + '/' + p + '?x=' + Date.now(), { signal: AbortSignal.timeout(30_000) }); if (!r.ok) throw new Error(r.status + ' ' + p); return r.text(); };
  const tmp = OUT + '.tmp';
  rmSync(tmp, { recursive: true, force: true }); mkdirSync(join(tmp, 'p'), { recursive: true });
  const meta = await get('meta.json'); if (!isJson(meta, '{')) throw new Error('meta not json');
  writeFileSync(join(tmp, 'meta.json'), meta);
  for (const f of ['deals.json', 'search.json']) { const t = await get(f); if (!isJson(t, '{')) throw new Error(f + ' not json'); writeFileSync(join(tmp, f), t); }
  const hex = '0123456789abcdef';
  const names = [...hex].flatMap((a) => [...hex].map((b) => a + b));
  let shards = 0;
  for (let i = 0; i < names.length; i += 16) {
    await Promise.all(names.slice(i, i + 16).map(async (n) => { const t = await get('p/' + n + '.json'); if (!isJson(t, '[')) throw new Error('shard ' + n + ' not json'); writeFileSync(join(tmp, 'p', n + '.json'), t); shards++; }));
  }
  rmSync(OUT, { recursive: true, force: true }); renameSync(tmp, OUT);
  return shards;
}
let ok = false;
for (const b of BASES) {
  try { const n = await pull(b); console.log('fb-mirror: pulled snapshot from ' + b + ' (' + n + ' shards)'); ok = true; break; }
  catch (e) { console.log('fb-mirror: ' + b + ' unavailable (' + e.message + ')'); }
}
process.exit(ok ? 0 : 1);
