#!/usr/bin/env node
// Build /fb/v5/{meta,deals,drops-shaped} JSON from the recorded Pages snapshot when the
// replica export is unavailable (no ops secret, or D1/replica down). The snapshot is real
// recorded catalog data (demo/snapshot.json), not invented prices. `at` is the snapshot's recordedAt.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const src = process.argv[2];
const out = process.argv[3];
if (!src || !out || !existsSync(src)) { console.error('from-snapshot: missing source'); process.exit(1); }
const snap = JSON.parse(readFileSync(src, 'utf8'));
const items = Array.isArray(snap.all) ? snap.all : [];
if (items.length < 10) { console.error(`from-snapshot: only ${items.length} products`); process.exit(1); }
const at = snap.recordedAt || new Date().toISOString();
const stores = (snap.routes?.['/api/stores']?.items ?? []).map((s) => ({
  id: s.slug, slug: s.slug, nameAr: s.nameAr, nameEn: s.nameEn, domain: s.domain, kind: 'store',
  products: items.filter((p) => p.bestOffer?.store?.slug === s.slug).length, lastCrawl: at,
}));
const catCount = {};
for (const p of items) { const sl = p.category?.slug || 'other'; catCount[sl] = (catCount[sl] || 0) + 1; }
const categories = (snap.routes?.['/api/categories']?.items ?? Object.keys(catCount).map((slug) => ({ slug, nameAr: slug, nameEn: slug }))).map((c) => ({
  slug: c.slug, nameAr: c.nameAr, nameEn: c.nameEn, emoji: c.emoji ?? '', n: catCount[c.slug] ?? 0,
}));
const card = (p) => ({ ...p, v5: p.v5 ?? { heat: p.bestOffer?.dealScore ?? 0, hot: 0, cold: 0, low: p.lowestPriceEgp, med30: null, dropPct: p.bestOffer?.discountPct ?? null, dropAt: null, firstSeen: null, checkedAt: p.bestOffer?.lastSeenAt ?? at } });
const list = (arr) => ({ items: arr.slice(0, 24).map(card), page: 0, more: arr.length > 24, total: arr.length });
const byHeat = [...items].sort((a, b) => (b.bestOffer?.dealScore ?? 0) - (a.bestOffer?.dealScore ?? 0));
const byPrice = [...items].sort((a, b) => (a.lowestPriceEgp ?? 0) - (b.lowestPriceEgp ?? 0));
const byDrop = [...items].sort((a, b) => (b.bestOffer?.discountPct ?? 0) - (a.bestOffer?.discountPct ?? 0));
const byNew = [...items].sort((a, b) => String(b.bestOffer?.lastSeenAt ?? '').localeCompare(String(a.bestOffer?.lastSeenAt ?? '')));
const block = (sub) => ({ heat: list(sub.slice().sort((a, b) => (b.bestOffer?.dealScore ?? 0) - (a.bestOffer?.dealScore ?? 0))), drop: list(sub.slice().sort((a, b) => (b.bestOffer?.discountPct ?? 0) - (a.bestOffer?.discountPct ?? 0))), price: list(sub.slice().sort((a, b) => (a.lowestPriceEgp ?? 0) - (b.lowestPriceEgp ?? 0))), new: list(sub.slice().sort((a, b) => String(b.bestOffer?.lastSeenAt ?? '').localeCompare(String(a.bestOffer?.lastSeenAt ?? '')))) });
const deals = { all: { heat: list(byHeat), drop: list(byDrop), price: list(byPrice), new: list(byNew) } };
for (const c of categories) {
  const sub = items.filter((p) => p.category?.slug === c.slug);
  if (sub.length) deals[c.slug] = block(sub);
}
mkdirSync(out, { recursive: true });
writeFileSync(`${out}/meta.json`, JSON.stringify({ at, source: 'snapshot', meta: { at, products: items.length, drops24: 0, amazon: false, noon: false, stores, categories }, drops: { items: [], last: 0 } }));
writeFileSync(`${out}/deals.json`, JSON.stringify(deals));
console.log(`from-snapshot: ${items.length} products @ ${at} → ${out}`);
