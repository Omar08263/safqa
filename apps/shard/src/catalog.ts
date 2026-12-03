// Shard catalog: verbatim copies of the matching/write logic from apps/edge/src/catalog/api.ts
// (product ids MUST stay identical across shards: same matchKey -> same id). Slimmed: no user alerts/price_events (main-site features).
import { aePoint } from './budget';
import type { Env } from './util';
import { nowIso, parseJ } from './util';
import { categorize, condition, guessBrand, matchKey, normAr, productId, rowHeat, searchText, hasDistinguishingDiff, titleOverlap, type Extracted } from './core';

// biome-ignore lint/suspicious/noExplicitAny: D1 rows.
export type Row = Record<string, any>;
export interface Offer { s: string; u: string; p: number; l: number | null; k: 0 | 1; t: string; r?: number | null; src?: string; h: [number, number][]; /** this store's own product image */ i?: string | null }
export const MAX_SANE_PRICE = 1_000_000;

export const STORE_NAMES: Record<string, [string, string, string]> = {
  kimo: ['كيمو ستور', 'Kimo Store', 'kimostore.net'], compumarts: ['كمبيومارتس', 'Compumarts', 'compumarts.com'], tradeline: ['تريدلاين', 'Tradeline', 'tradelinestores.com'],
  btech: ['بي.تك', 'B.TECH', 'btech.com'], '2b': ['تو بي', '2B', '2b.com.eg'], raya: ['راية شوب', 'Raya Shop', 'rayashop.com'], elaraby: ['العربي جروب', 'El Araby', 'elarabygroup.com'],
  sigma: ['سيجما كمبيوتر', 'Sigma Computer', 'sigma-computer.com'], elbadr: ['البدر جروب', 'El Badr Group', 'elbadrgroupeg.store'], jumia: ['جوميا', 'Jumia', 'jumia.com.eg'],
  'amazon-eg': ['أمازون مصر', 'Amazon.eg', 'amazon.eg'], noon: ['نون', 'noon', 'noon.com'], user: ['رابط من مستخدم', 'User link', ''],
  // safqa-hunter stores (ids match the hunter's stores.ts; the sink answers unknown_store for any id missing here).
  dream2000: ['دريم 2000', 'Dream 2000', 'dream2000.com'], homzmart: ['هومزمارت', 'Homzmart', 'homzmart.com'], egyptlaptop: ['إيجيبت لاب توب', 'Egyptlaptop', 'egyptlaptop.com'],
  raneen: ['رنين', 'Raneen', 'raneen.com'], spinneys: ['سبينيس مصر', 'Spinneys Egypt', 'spinneys-egypt.com'], chefaa: ['شفا', 'Chefaa', 'chefaa.com'],
  decathlon: ['ديكاتلون مصر', 'Decathlon Egypt', 'decathlon.eg'], ikea: ['ايكيا مصر', 'IKEA Egypt', 'ikea.com'], seif: ['سيف أونلاين', 'Seif Online', 'seif-online.com'],
  imedia: ['آي ميديا', 'iMedia', 'imediastores.com'], kenzz: ['كنز', 'Kenzz', 'kenzz.com'], activ: ['أكتيف', 'Activ', 'activ.eg'],
  sourcebeauty: ['سورس بيوتي', 'Source Beauty', 'sourcebeauty.com'], azzam: ['صيدلية عزام', 'Azzam Pharmacy', 'azzampharmacy.com'], wayup: ['واي أب سبورتس', 'WayUp Sports', 'wayupsports.com'],
  mlameh: ['ملامح', 'Mlameh', 'mlameh.com'], bloom: ['صيدلية بلوم', 'Bloom Pharmacy', 'bloompharmacy.com'], eloutlet: ['الأوتلت', 'El Outlet', 'eloutleteg.com'],
  almicrophone: ['الميكروفون', 'Al Microphone', 'almicrophone.net'], egytools: ['إيجي تولز', 'Egytools', 'egytools.net'], gourmet: ['جورميه إيجيبت', 'Gourmet Egypt', 'gourmetegypt.com'],
};
const SHOPIFY = new Set(['kimo', 'compumarts', 'tradeline', 'dream2000']);
/** Stores refreshed only by the hunter (never by an on-view Worker fetch): Raneen sets Crawl-Delay 10 s and its product pages are ~1.2 MB. */
export const storeInfo = (id: string) => { const s = STORE_NAMES[id]; return { slug: id, nameAr: s?.[0] ?? id, nameEn: s?.[1] ?? id, domain: s?.[2] ?? '' }; };

export function storeFromHost(host: string): string | null {
  const h = host.replace(/^www\./, '');
  for (const [id, v] of Object.entries(STORE_NAMES)) if (v[2] && (h === v[2] || h.endsWith(`.${v[2]}`))) return id;
  return null;
}

export const CARD_COLS = 'id,title,title_ar,brand,category,image,gtin,cond,price,list_price,store,url,n_offers,in_stock,low,med30,drop_pct,drop_at,heat,hot,cold,first_seen,updated_at,checked_at';

export async function saveOffers(env: Env, r: Row, offers: Offer[]): Promise<{ changed: boolean; drop?: number }> {
  const live = offers.filter((o) => o.k && o.src !== 'user');
  const pool = live.length ? live : offers.filter((o) => o.src !== 'user');
  if (!pool.length) return { changed: false };
  const best = pool.reduce((a, b) => (b.p < a.p ? b : a));
  const pts = offers.filter((o) => o.src !== 'user').flatMap((o) => o.h.map(([, v]) => v));
  const low = Math.min(best.p, ...pts);
  const since = Math.floor(Date.now() / 60000) - 30 * 1440;
  const recent = offers.flatMap((o) => o.h.filter(([t]) => t >= since).map(([, v]) => v)).sort((a, b) => a - b);
  const med30 = recent.length ? recent[Math.floor(recent.length / 2)]! : best.p;
  const now = nowIso();
  // Write budget: if nothing a user can see changed, only stamp checked_at (1 row, unindexed column)
  // instead of rewriting the row and both heat indexes (3+ rows).
  const strip = (os: Offer[]) => JSON.stringify(os.map(({ t: _t, ...o }) => o));
  if (best.p === Number(r.price) && (best.l ?? null) === (r.list_price ?? null) && (live.length ? 1 : 0) === Number(r.in_stock) && offers.length === Number(r.n_offers) && best.s === r.store && strip(offers) === strip(parseJ<Offer[]>(r.offers, []))) {
    await env.DB.prepare('UPDATE catalog SET checked_at=? WHERE id=?').bind(now, r.id).run();
    aePoint(env, 'obs', [r.id, best.s, 'same'], [best.p]);
    return { changed: false };
  }
  aePoint(env, 'obs', [r.id, best.s, 'changed'], [best.p, Number(r.price) || 0]);
  let dropPct = r.drop_pct, dropAt = r.drop_at, drop: number | undefined;
  if (r.price && best.p < r.price * 0.995 && live.length) {
    dropPct = Math.round(((r.price - best.p) / r.price) * 1000) / 10; dropAt = now; drop = dropPct;
    await env.DB.prepare('INSERT INTO drops (product_id, store, old, new, pct, at) VALUES (?,?,?,?,?,?)').bind(r.id, best.s, r.price, best.p, dropPct, now).run();
    // shard: user alerts + price_events live on the main site only (watchlist/users are main-DB features).
  }
  const ageH = dropAt ? (Date.now() - Date.parse(dropAt)) / 3600_000 : 999;
  const claimed = best.l && best.l > best.p ? ((best.l - best.p) / best.l) * 100 : 0;
  const h = rowHeat({ hot: Number(r.hot), cold: Number(r.cold), dropPct: ageH < 168 ? dropPct : 0, vsMedian: med30 > best.p ? ((med30 - best.p) / med30) * 100 : 0, atLow: pts.length > 1 && best.p <= low, ageHours: Math.min(ageH, 72), claimed, liveStores: live.length, price: best.p });
  await env.DB.prepare('UPDATE catalog SET offers=?, price=?, list_price=?, store=?, url=?, n_offers=?, in_stock=?, low=?, med30=?, drop_pct=?, drop_at=?, heat=?, checked_at=?, updated_at=? WHERE id=?')
    .bind(JSON.stringify(offers), best.p, best.l, best.s, best.u, offers.length, live.length ? 1 : 0, low, med30, dropPct, dropAt, Math.max(0, h), now, now, r.id).run();
  return { changed: best.p !== r.price, drop };
}

export async function upsertOffer(env: Env, ex: Extracted, url: string, storeId: string, src: string): Promise<{ id: string; created: boolean }> {
  const brand = guessBrand(ex.title, ex.brand);
  let key = matchKey({ title: ex.title, brand, gtin: ex.gtin, mpn: ex.mpn });
  let id = await productId(key);
  const now = nowIso();
  if (!ex.price || ex.price >= MAX_SANE_PRICE) throw new Error('implausible_price');
  const offer: Offer = { s: storeId, u: url, p: ex.price!, l: ex.listPrice ?? null, k: ex.inStock === false ? 0 : 1, t: now, src, h: [[Math.floor(Date.now() / 60000), ex.price!]], ...(ex.image ? { i: String(ex.image).slice(0, 400) } : {}) };
  let r = await env.DB.prepare('SELECT * FROM catalog WHERE id=?').bind(id).first<Row>();
  // Merge guard (2026-12-02, Omar's video): a title-key collision must not attach a different
  // product's offer to this row (wrong photo/price/offers on the page). New URL + near-zero
  // title overlap -> keep them apart under the fine key. GTIN/MPN keys are never second-guessed.
  if (r && key.startsWith('t:') && !parseJ<Offer[]>(r.offers, []).some((o) => o.u === url)  && (titleOverlap(ex.title, r.title) < 0.2 || hasDistinguishingDiff(ex.title, r.title))) {
    const fine = `${key}|${normAr(ex.title).split(' ').sort().join('-').slice(0, 160)}`;
    const fid = await productId(fine);
    const fr = await env.DB.prepare('SELECT * FROM catalog WHERE id=?').bind(fid).first<Row>();
    if (fr) { r = fr; id = fid; } else { key = fine; id = fid; r = null; }
  }
  if (r) {
    const all = parseJ<Offer[]>(r.offers, []);
    const prev = all.find((o) => o.u === url);
    if (prev?.h.length) offer.h = [...prev.h, ...(prev.h[prev.h.length - 1]![1] !== offer.p ? offer.h : [])].slice(-240); // keep history
    const offers = all.filter((o) => o.u !== url);
    offers.push(offer);
    await saveOffers(env, r, offers);
    return { id, created: false };
  }
  const cat = categorize(ex.title, ex.crumbs);
  const isAr = /[\u0600-\u06FF]/.test(ex.title);
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO catalog (id,mkey,title,title_ar,brand,category,image,gtin,cond,price,list_price,store,url,n_offers,in_stock,offers,low,med30,heat,source,first_seen,updated_at,checked_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,?,0,?,?,?,?)`)
      .bind(id, key, ex.title.slice(0, 200), isAr ? ex.title.slice(0, 200) : null, brand, cat, ex.image ?? null, ex.gtin ?? null, condition(ex.title), ex.price, ex.listPrice ?? null, storeId, url, offer.k, JSON.stringify([offer]), ex.price, ex.price, src, now, now, now),
    env.DB.prepare('INSERT INTO catalog_fts (rowid, text) SELECT rowid, ? FROM catalog WHERE id=?').bind(searchText(ex.title, brand).slice(0, 600), id),
  ]);
  return { id, created: true };
}

// ---------------- coupons ----------------
