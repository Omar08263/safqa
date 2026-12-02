// Merge repair (2026-12-02, Omar's video): the old matchKey merged DIFFERENT products into
// one catalog row (PS5 Console + DualSense controller; PlayStation Portal + Returnal; iPhone
// + its screen protector; six Chefaa medicines...). The code fix (core.ts matchKey + upsert
// guard) stops NEW merges; this script repairs EXISTING rows in three resumable phases:
//
//   A analyze (read-only): recompute every row's key from its stored title; classify
//     rekey (id changes under the fixed matchKey) and split-candidates (multi-offer rows).
//   B rekey+merge (writes): move rows to their correct id; rows colliding on the same new
//     id union their offers by URL. watchlist/votes/drops product_id references follow.
//   C split (writes+fetches): for multi-offer rows, refetch each offer URL (polite UA,
//     robots.txt respected, per-host delay), recompute the offer's true product key, and
//     move offers that belong to a different product into their correct row.
//
// Safety: dry-run by default (--apply to write). Resumable via state.json. Respects the
// worker write budget (checks /api/v5/budget; stops at cap). Run AFTER the D1 read quota
// resets (00:00 UTC) — reads are the constraint. Turso: re-run ops/turso-backfill after.
//
// Usage: python3 repair.py --db primary|shard --phase A|B|C [--apply] [--limit N]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { categorize, condition, extractProduct, guessBrand, matchKey, normAr, productId, rowHeat, searchText } from '../../apps/edge/src/catalog/core.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : dflt; };
const DBS = {
  primary: { account: 'd8144ffa208839893795dbac81f2438f', db: '63fe0a16-276c-493c-9889-d7c971422783' },
  shard: { account: '8d3e5f42d1547fe22364454f6a57dcf8', db: 'c1024e3f-7d1d-4c4e-9a0a-f96c3f52e9f9' },
};
const target = DBS[opt('db', 'primary')];
const PHASE = opt('phase', 'A');
const APPLY = args.includes('--apply');
const LIMIT = Number(opt('limit', '0')) || Infinity;
const TOKEN = process.env.CLOUDFLARE_API_TOKEN;
if (!TOKEN) { console.error('CLOUDFLARE_API_TOKEN missing (run via repair.py)'); process.exit(2); }
const UA = 'SafqaBot/5.0 (+https://safqaeg.pages.dev/about; price comparison)';
const STATE_FILE = join(HERE, `state-${opt('db', 'primary')}.json`);
const state = existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, 'utf8')) : { doneB: [], doneC: [], urlKeys: {} };
const saveState = () => writeFileSync(STATE_FILE, JSON.stringify(state));

async function d1(sql, params = []) {
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${target.account}/d1/database/${target.db}/query`, {
    method: 'POST', headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ sql, params }),
  });
  const j = await r.json();
  if (!j.success) throw new Error(`D1 error: ${JSON.stringify(j.errors).slice(0, 300)}`);
  return j.result[0];
}
async function budgetLeft() {
  try {
    const r = await fetch('https://safqa-api.safqaeg.workers.dev/api/v5/budget');
    const j = await r.json();
    return { used: j.used ?? j.rowsWritten ?? 0, cap: j.bgCap ?? j.cap ?? 40000, raw: j };
  } catch { return { used: 0, cap: 40000, raw: null }; }
}

const COLS = 'id,mkey,title,title_ar,brand,category,image,gtin,cond,price,list_price,store,url,n_offers,in_stock,offers,low,med30,heat,hot,cold,drop_pct,drop_at,source,first_seen,updated_at,checked_at';
async function readAllRows() {
  const rows = [];
  const PAGE = 400;
  for (let off = 0; ; off += PAGE) {
    const res = await d1(`SELECT ${COLS} FROM catalog ORDER BY heat DESC LIMIT ? OFFSET ?`, [PAGE, off]);
    rows.push(...res.results);
    if (res.results.length < PAGE) break;
  }
  return rows;
}
const parseJ = (s, d) => { try { return JSON.parse(s); } catch { return d; } };
const nowIso = () => new Date().toISOString();

/** Recompute derived row fields from an offers array (mirrors saveOffers in api.ts). */
function derive(offers, base) {
  const live = offers.filter((o) => o.k && o.src !== 'user');
  const pool = live.length ? live : offers.filter((o) => o.src !== 'user');
  const best = pool.reduce((a, b) => (b.p < a.p ? b : a));
  const pts = offers.filter((o) => o.src !== 'user').flatMap((o) => o.h.map(([, v]) => v));
  const low = Math.min(best.p, ...pts);
  const since = Math.floor(Date.now() / 60000) - 30 * 1440;
  const recent = offers.flatMap((o) => o.h.filter(([t]) => t >= since).map(([, v]) => v)).sort((a, b) => a - b);
  const med30 = recent.length ? recent[Math.floor(recent.length / 2)] : best.p;
  const claimed = best.l && best.l > best.p ? ((best.l - best.p) / best.l) * 100 : 0;
  const h = rowHeat({ hot: Number(base.hot ?? 0), cold: Number(base.cold ?? 0), dropPct: 0, vsMedian: med30 > best.p ? ((med30 - best.p) / med30) * 100 : 0, atLow: pts.length > 1 && best.p <= low, ageHours: 999, claimed, liveStores: live.length, price: best.p });
  return { price: best.p, list_price: best.l ?? null, store: best.s, url: best.u, n_offers: offers.length, in_stock: live.length ? 1 : 0, low, med30, heat: Math.max(0, h) };
}

const isStrongKey = (mkey) => typeof mkey === 'string' && (mkey.startsWith('g:') || mkey.startsWith('m:'));
const isTruncated = (r) => String(r.title ?? '').length >= 200;

async function phaseA(rows) {
  let rekey = 0, splitCand = 0, strong = 0, truncated = 0;
  const byNewId = new Map();
  for (const r of rows) {
    if (r.n_offers > 1) splitCand++;
    if (isStrongKey(r.mkey)) { strong++; continue; } // GTIN/MPN keys are authoritative; never rekey
    if (isTruncated(r)) { truncated++; continue; } // stored title was sliced at 200 chars: recompute unreliable
    const key = matchKey({ title: r.title, brand: r.brand, gtin: r.gtin });
    const nid = await productId(key);
    if (nid !== r.id) rekey++;
    if (!byNewId.has(nid)) byNewId.set(nid, []);
    byNewId.get(nid).push(r.id);
  }
  const collisions = [...byNewId.values()].filter((v) => v.length > 1).length;
  console.log(`[A] rows=${rows.length} strong(g:/m:)=${strong} rekey(t: only)=${rekey} truncated-deferred=${truncated} split-candidates(multi-offer)=${splitCand} new-id collisions=${collisions}`);
  return { rekey, splitCand, collisions };
}

async function phaseB(rows) {
  const groups = new Map();
  for (const r of rows) {
    if (isStrongKey(r.mkey) || isTruncated(r)) continue; // strong keys stay; truncated titles go to phase C (refetch)
    const key = matchKey({ title: r.title, brand: r.brand, gtin: r.gtin });
    const nid = await productId(key);
    if (!groups.has(nid)) groups.set(nid, { key, rows: [] });
    groups.get(nid).rows.push(r);
  }
  let writes = 0, done = 0;
  const budget = await budgetLeft();
  console.log(`[B] budget used=${budget.used} cap=${budget.cap}`);
  for (const [nid, g] of groups) {
    if (done >= LIMIT) break;
    const needsWork = g.rows.length > 1 || g.rows[0].id !== nid;
    if (!needsWork || state.doneB.includes(nid)) continue;
    // Union offers by URL (latest observation wins per URL).
    const byUrl = new Map();
    for (const r of g.rows) for (const o of parseJ(r.offers, [])) {
      const prev = byUrl.get(o.u);
      if (!prev || String(o.t) > String(prev.t)) byUrl.set(o.u, o);
    }
    const offers = [...byUrl.values()];
    if (!offers.length) continue;
    const canon = g.rows.find((r) => r.id === nid) ?? [...g.rows].sort((a, b) => (b.heat ?? 0) - (a.heat ?? 0))[0];
    const d = derive(offers, canon);
    const others = g.rows.filter((r) => r !== canon);
    console.log(`[B] ${APPLY ? 'APPLY' : 'dry'} ${g.rows.map((r) => r.id).join('+')} -> ${nid} offers=${offers.length} title="${String(canon.title).slice(0, 50)}"`);
    if (APPLY) {
      if (budget.used + writes > budget.cap) { console.log('[B] write budget cap reached — stopping (resumable)'); break; }
      const now = nowIso();
      if (canon.id !== nid) {
        // Move canonical row to the new id (insert new, delete old), keep FTS in sync.
        await d1(`INSERT INTO catalog (${COLS}) VALUES (${COLS.split(',').map(() => '?').join(',')})`,
          [nid, g.key, canon.title, canon.title_ar, canon.brand, canon.category, canon.image, canon.gtin, canon.cond, d.price, d.list_price, d.store, d.url, d.n_offers, d.in_stock, JSON.stringify(offers), d.low, d.med30, d.heat, canon.hot, canon.cold, canon.drop_pct, canon.drop_at, canon.source, canon.first_seen, now, now]);
        await d1(`INSERT INTO catalog_fts (rowid, text) SELECT rowid, ? FROM catalog WHERE id=?`, [searchText(canon.title, canon.brand).slice(0, 600), nid]);
        await d1(`DELETE FROM catalog_fts WHERE rowid IN (SELECT rowid FROM catalog WHERE id=?)`, [canon.id]).catch(() => {});
        await d1(`DELETE FROM catalog WHERE id=?`, [canon.id]);
        for (const tbl of ['watchlist', 'votes', 'drops']) await d1(`UPDATE ${tbl} SET product_id=? WHERE product_id=?`, [nid, canon.id]).catch(() => {});
        writes += 6;
      } else {
        await d1(`UPDATE catalog SET mkey=?, offers=?, price=?, list_price=?, store=?, url=?, n_offers=?, in_stock=?, low=?, med30=?, heat=?, updated_at=? WHERE id=?`,
          [g.key, JSON.stringify(offers), d.price, d.list_price, d.store, d.url, d.n_offers, d.in_stock, d.low, d.med30, d.heat, now, nid]);
        writes += 3;
      }
      for (const o of others) {
        await d1(`DELETE FROM catalog_fts WHERE rowid IN (SELECT rowid FROM catalog WHERE id=?)`, [o.id]).catch(() => {});
        await d1(`DELETE FROM catalog WHERE id=?`, [o.id]);
        for (const tbl of ['watchlist', 'votes', 'drops']) await d1(`UPDATE ${tbl} SET product_id=? WHERE product_id=?`, [nid, o.id]).catch(() => {});
        writes += 5;
      }
      state.doneB.push(nid); saveState();
    }
    done++;
  }
  console.log(`[B] processed=${done} approxWrites=${writes}`);
}

// --- polite fetch for phase C ---
const robotsCache = new Map();
async function robotsOk(u) {
  const host = u.host;
  if (!robotsCache.has(host)) {
    try { const r = await fetch(`${u.origin}/robots.txt`, { headers: { 'user-agent': UA } }); robotsCache.set(host, r.ok ? (await r.text()).slice(0, 20000) : ''); }
    catch { robotsCache.set(host, ''); }
  }
  const txt = robotsCache.get(host);
  let active = false, best = null;
  const path = u.pathname + u.search;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim(); const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i); if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === 'user-agent') { active = v === '*' || /safqabot/i.test(v); continue; }
    if (!active || (k !== 'allow' && k !== 'disallow') || !v) continue;
    const re = new RegExp('^' + v.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
    if (re.test(path) && (!best || v.length > best.len)) best = { allow: k === 'allow', len: v.length };
  }
  return best ? best.allow : true;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function titleForUrl(url) {
  if (state.urlKeys[url]) return state.urlKeys[url];
  let out = null;
  try {
    const u = new URL(url);
    if (await robotsOk(u)) {
      const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html' }, redirect: 'follow' });
      if (r.ok) {
        const html = (await r.text()).slice(0, 400_000);
        const ex = extractProduct(html);
        if (ex?.title) {
          const brand = guessBrand(ex.title, ex.brand);
          const key = matchKey({ title: ex.title, brand, gtin: ex.gtin, mpn: ex.mpn });
          out = { key, id: await productId(key), title: ex.title.slice(0, 200), brand, image: ex.image ?? null, gtin: ex.gtin ?? null, crumbs: ex.crumbs ?? [] };
        }
      }
    }
  } catch { /* keep null: offer stays where it is */ }
  state.urlKeys[url] = out; saveState();
  await sleep(1500); // polite per-fetch delay (single-threaded loop)
  return out;
}

async function phaseC(rows) {
  // Multi-offer rows (possible wrong merges) + truncated-title rows (stored title sliced at
  // 200 chars, so only a refetch can recompute the true key). Strong-key single-offer rows
  // with full titles need nothing.
  const multi = rows.filter((r) => (r.n_offers > 1 || (isTruncated(r) && !isStrongKey(r.mkey))) && !state.doneC.includes(r.id));
  console.log(`[C] rows to inspect (multi-offer + truncated): ${multi.length}`);
  let done = 0, splits = 0;
  const budget = await budgetLeft();
  for (const r of multi) {
    if (done >= LIMIT) break;
    const offers = parseJ(r.offers, []);
    const groups = new Map(); // targetId -> {info, offers[]}
    for (const o of offers) {
      const info = await titleForUrl(o.u);
      const tid = info?.id ?? r.id;
      if (!groups.has(tid)) groups.set(tid, { info, offers: [] });
      groups.get(tid).offers.push(o);
    }
    const onlyTid = groups.size === 1 ? [...groups.keys()][0] : null;
    if (onlyTid === r.id) { state.doneC.push(r.id); saveState(); done++; continue; }
    splits++;
    console.log(`[C] ${APPLY ? 'APPLY' : 'dry'} ${onlyTid ? 'REKEY' : 'SPLIT'} ${r.id} "${String(r.title).slice(0, 50)}" -> ${[...groups.entries()].map(([id, g]) => `${id}(${g.offers.length})`).join(' ')}`);
    if (APPLY) {
      if (budget.used > budget.cap) { console.log('[C] budget cap — stopping'); break; }
      const now = nowIso();
      for (const [tid, g] of groups) {
        if (tid === r.id) {
          const d = derive(g.offers, r);
          await d1(`UPDATE catalog SET offers=?, price=?, list_price=?, store=?, url=?, n_offers=?, in_stock=?, low=?, med30=?, heat=?, updated_at=? WHERE id=?`,
            [JSON.stringify(g.offers), d.price, d.list_price, d.store, d.url, d.n_offers, d.in_stock, d.low, d.med30, d.heat, now, r.id]);
        } else {
          const existing = (await d1(`SELECT ${COLS} FROM catalog WHERE id=?`, [tid])).results[0];
          if (existing) {
            const merged = [...parseJ(existing.offers, []).filter((x) => !g.offers.some((y) => y.u === x.u)), ...g.offers];
            const d = derive(merged, existing);
            await d1(`UPDATE catalog SET offers=?, price=?, list_price=?, store=?, url=?, n_offers=?, in_stock=?, low=?, med30=?, heat=?, updated_at=? WHERE id=?`,
              [JSON.stringify(merged), d.price, d.list_price, d.store, d.url, d.n_offers, d.in_stock, d.low, d.med30, d.heat, now, tid]);
          } else if (g.info) {
            const info = g.info;
            const best = g.offers.reduce((a, b) => (b.p < a.p ? b : a));
            await d1(`INSERT INTO catalog (${COLS}) VALUES (${COLS.split(',').map(() => '?').join(',')})`,
              [tid, info.key, info.title, /[\u0600-\u06FF]/.test(info.title) ? info.title : null, info.brand, categorize(info.title, info.crumbs), info.image ?? best.i ?? null, info.gtin, condition(info.title), best.p, best.l ?? null, best.s, best.u, g.offers.length, best.k, JSON.stringify(g.offers), best.p, best.p, 0, 0, 0, null, null, 'repair', now, now, now]);
            await d1(`INSERT INTO catalog_fts (rowid, text) SELECT rowid, ? FROM catalog WHERE id=?`, [searchText(info.title, info.brand).slice(0, 600), tid]);
          }
        }
      }
      if (!groups.has(r.id)) {
        // Every offer moved out: delete the emptied row; user refs follow the largest group.
        const mainTid = [...groups.entries()].sort((a, b) => b[1].offers.length - a[1].offers.length)[0][0];
        await d1(`DELETE FROM catalog_fts WHERE rowid IN (SELECT rowid FROM catalog WHERE id=?)`, [r.id]).catch(() => {});
        await d1(`DELETE FROM catalog WHERE id=?`, [r.id]);
        for (const tbl of ['watchlist', 'votes', 'drops']) await d1(`UPDATE ${tbl} SET product_id=? WHERE product_id=?`, [mainTid, r.id]).catch(() => {});
      }
      state.doneC.push(r.id); saveState();
    }
    done++;
  }
  console.log(`[C] processed=${done} splits=${splits}`);
}

const rows = await readAllRows();
console.log(`[repair] db=${opt('db', 'primary')} phase=${PHASE} apply=${APPLY} rows=${rows.length}`);
if (PHASE === 'A') await phaseA(rows);
else if (PHASE === 'B') await phaseB(rows);
else if (PHASE === 'C') await phaseC(rows);
else { console.error('unknown phase'); process.exit(2); }
