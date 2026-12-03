// In-memory catalog queries with the same response shapes as catalog/api.ts (D1). Used by the replica Durable
// Object and the static snapshot builder when D1 is unavailable. No I/O here: pure + unit-tested.
import { CATEGORIES, normAr, normQuery, searchText } from '../catalog/core';
import { MAX_SANE_PRICE, storeInfo, toCard } from '../catalog/api';

// biome-ignore lint/suspicious/noExplicitAny: catalog rows.
export type Row = Record<string, any>;
export interface Mem { rows: Row[]; byId: Map<string, Row>; text: Map<string, string> }

export function build(rows: Row[]): Mem {
  const byId = new Map<string, Row>(); const text = new Map<string, string>();
  for (const r of rows) { byId.set(r.id, r); text.set(r.id, searchText(r.title, r.title_ar, r.brand)); }
  return { rows, byId, text };
}

const count = (rows: Row[], k: string) => Object.entries(rows.reduce<Record<string, number>>((a, r) => { const v = r[k] ?? 'other'; a[v] = (a[v] ?? 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([id, n]) => ({ id, n }));

export function search(m: Mem, sp: URLSearchParams) {
  const qRaw = (sp.get('q') ?? '').slice(0, 120);
  const cat = sp.get('cat') || sp.get('category');
  const store = sp.get('store');
  const sort = sp.get('sort') ?? (qRaw ? 'relevance' : 'heat');
  const min = Number(sp.get('min') ?? 0) || 0, max = Number(sp.get('max') ?? 0) || 0;
  const cond = sp.get('cond');
  const inStock = sp.get('instock') === '1';
  const limit = Math.min(Number(sp.get('limit') ?? 40) || 40, 100);
  const page = Math.max(0, Number(sp.get('page') ?? 0) || 0);
  const q = qRaw ? normQuery(qRaw) : '';
  const words = q ? q.split(' ').filter(Boolean) : [];
  let rows = m.rows.filter((r) => (!cat || r.category === cat) && (!store || r.store === store) && (!min || r.price >= min) && (!max || r.price <= max)
    && (!cond || r.cond === cond) && (!inStock || r.in_stock) && r.price != null && r.price < MAX_SANE_PRICE);
  if (words.length) {
    const scored: { r: Row; s: number }[] = [];
    for (const r of rows) {
      const t = m.text.get(r.id) ?? normAr(`${r.title} ${r.title_ar ?? ''}`);
      let hit = 0; for (const w of words) if (t.includes(w)) hit++;
      if (hit === words.length) scored.push({ r, s: hit * 1000 + (r.heat ?? 0) });
    }
    rows = scored.sort((a, b) => b.s - a.s).map((x) => x.r).slice(0, 300);
    if (sort === 'price') rows.sort((a, b) => a.price - b.price);
    else if (sort === '-price') rows.sort((a, b) => b.price - a.price);
    else if (sort === 'heat') rows.sort((a, b) => b.heat - a.heat);
    else if (sort === 'drop') rows.sort((a, b) => (b.drop_pct ?? 0) - (a.drop_pct ?? 0));
    return { items: rows.slice(page * limit, page * limit + limit).map(toCard), page, more: rows.length > (page + 1) * limit, total: rows.length, fuzzy: false, query: q, facets: { categories: count(rows, 'category'), stores: count(rows, 'store') } };
  }
  if (sort === 'drop') rows = rows.filter((r) => r.drop_at);
  const cmp: Record<string, (a: Row, b: Row) => number> = {
    price: (a, b) => a.price - b.price, '-price': (a, b) => b.price - a.price,
    drop: (a, b) => String(b.drop_at).localeCompare(String(a.drop_at)), new: (a, b) => String(b.first_seen).localeCompare(String(a.first_seen)),
  };
  rows = [...rows].sort(cmp[sort] ?? ((a, b) => (b.heat ?? 0) - (a.heat ?? 0)));
  return { items: rows.slice(page * limit, page * limit + limit).map(toCard), page, more: rows.length > (page + 1) * limit, total: null, fuzzy: false };
}
export const deals = (m: Mem, sp: URLSearchParams) => search(m, new URLSearchParams({ cat: sp.get('cat') ?? '', sort: sp.get('sort') ?? 'heat', limit: sp.get('limit') ?? '40', page: sp.get('page') ?? '0', instock: '1' }));
export function suggest(m: Mem, sp: URLSearchParams) {
  const r = search(m, new URLSearchParams({ q: sp.get('q') ?? '', limit: '8' }));
  return { items: r.items.map((x) => ({ id: x.id, title: x.titleAr, image: x.image, price: x.lowestPriceEgp, store: x.bestOffer.store.nameAr })), fuzzy: false };
}
export function feed(m: Mem, sp: URLSearchParams) {
  const cats = (sp.get('cats') ?? '').split(',').filter(Boolean).slice(0, 5);
  const brands = (sp.get('brands') ?? '').split(',').map((b) => normAr(b)).filter(Boolean).slice(0, 5);
  const max = Number(sp.get('max') ?? 0) || 0;
  const hot = m.rows.filter((r) => r.in_stock && (!max || r.price <= max)).sort((a, b) => b.heat - a.heat);
  const out: Row[] = [];
  for (const c of cats) out.push(...hot.filter((r) => r.category === c).slice(0, 12));
  for (const b of brands) out.push(...hot.filter((r) => normAr(r.brand) === b).slice(0, 8));
  if (out.length < 12) out.push(...hot.slice(0, 24));
  const seen = new Set<string>();
  return { items: out.filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true))).sort((a, b) => b.heat - a.heat).slice(0, 40).map(toCard), personalised: cats.length + brands.length > 0 };
}
export function similar(m: Mem, r: Row): Row[] {
  return m.rows.filter((x) => x.category === r.category && x.id !== r.id && (x.brand ?? null) === (r.brand ?? null) && x.price < MAX_SANE_PRICE).sort((a, b) => b.heat - a.heat).slice(0, 8);
}
export function meta(m: Mem, base: Row, stores: Row[], dropRows: Row[], flags: { amazon: boolean; noon: boolean }) {
  const cats = new Map<string, number>(); for (const r of m.rows) cats.set(r.category, (cats.get(r.category) ?? 0) + 1);
  // Per-store counts computed from the replica rows themselves (2026-12-03): the stores
  // table's `products` column is stale (0 for shard stores), which showed «⏳ بيتجهز» chips
  // for amazon-eg/noon while their products were live. Same best-store semantics as the
  // primary meta()'s GROUP BY store; the shard merge (replica metaMerged) adds shard counts.
  const byStore = new Map<string, number>(); for (const r of m.rows) byStore.set(String(r.store), (byStore.get(String(r.store)) ?? 0) + 1);
  const since = new Date(Date.now() - 86400_000).toISOString();
  return {
    ...base, products: m.rows.length, offers: m.rows.reduce((n, r) => n + (Number(r.n_offers) || 0), 0),
    drops24: dropRows.filter((d) => d.at > since).length, ...flags,
    stores: stores.map((s) => ({ ...storeInfo(s.id), kind: s.kind, products: byStore.get(String(s.id)) ?? s.products ?? 0, lastCrawl: s.last_crawl })),
    categories: CATEGORIES.map((c) => ({ slug: c.slug, nameAr: c.ar, nameEn: c.en, emoji: c.emoji, n: cats.get(c.slug) ?? 0 })),
  };
}
/** dropRows: newest first, raw drops rows {id, product_id, store, old, new, pct, at}. */
export function drops(m: Mem, dropRows: Row[], since: number, limit = 30) {
  const items = dropRows.filter((d) => d.id > since && m.byId.has(d.product_id)).slice(0, limit)
    .map((d) => ({ dropId: d.id, old: d.old, new: d.new, pct: d.pct, at: d.at, store: storeInfo(d.store), product: toCard(m.byId.get(d.product_id)!) }));
  return { items, last: items[0]?.dropId ?? since };
}
