// Search relevance re-rank (Wave 2, 2026-12-09).
// The SQL/Turso paths find candidates (FTS5 / LIKE over folded text) but `sort=relevance` had no ordering of
// its own: results came back heat- or bm25-ordered, so «ايفون 15» could list a case before the phone.
// uFuzzy (vendored, MIT) re-ranks the candidate set over the SAME Arabic-folded text the matcher uses:
// أ/إ/آ→ا, ى→ي, ة→ه, ؤ→و, ئ→ي, Arabic-Indic/Persian digits→0-9, tashkeel/tatweel dropped (core.normAr) and
// Arabic brand words mapped to their Latin tokens (core.searchText / normQuery). Pure + deterministic.
import uFuzzy from '../vendor/ufuzzy/uFuzzy.mjs';
import { normQuery, searchText } from './core';

const uf = new uFuzzy({
  unicode: true,
  interSplit: '[^\\p{L}\\p{N}+.]+',
  intraSplit: '\\p{Ll}\\p{Lu}',
  intraBound: '\\p{L}\\d|\\d\\p{L}|\\p{Ll}\\p{Lu}',
  intraChars: "[\\p{L}\\p{N}']",
  intraMode: 1, // one typo (sub/ins/del/transpose) per term of ≥ 5 chars
  intraIns: 1,
});

// Accessory words: when the query is NOT about an accessory, those rows sink below the products themselves.
const ACCESSORY =
  /\b(case|cover|protector|tempered|glass|strap|band|cable|adapter|charger|holder|stand|skin|sticker|pouch|sleeve)\b|جراب|كفر|حافظه|اسكرينه|لزقه|سلك|كابل|شاحن|حامل|استاند/;
const accessoryOf = (text: string, needle: string) =>
  ACCESSORY.test(text) && !ACCESSORY.test(needle) ? 1 : 0;

type Rankable = {
  title?: string | null;
  title_ar?: string | null;
  brand?: string | null;
};

/** Re-order `rows` by fuzzy relevance to `query`; rows the matcher cannot place keep their order, after. */
export function rankByRelevance<T extends Rankable>(
  rows: T[],
  query: string,
): T[] {
  const needle = normQuery(query);
  if (!needle || rows.length < 2) return rows;
  const hay = rows.map((r) => searchText(r.title, r.title_ar, r.brand));
  let ranked: number[] = [];
  try {
    const [idxs, info, order] = uf.search(hay, needle, 1, 1e3);
    if (idxs && info && order) ranked = order.map((i) => info.idx[i] as number);
    else if (idxs) ranked = idxs;
  } catch {
    return rows; // malformed needle (regex edge cases) → keep matcher order
  }
  if (!ranked.length) return rows;
  const used = new Set(ranked);
  const all = [...ranked, ...rows.map((_, i) => i).filter((i) => !used.has(i))];
  const pos = new Map(all.map((i, k) => [i, k]));
  const pen = all.map((i) => accessoryOf(hay[i] as string, needle));
  const order = all.map((i, k) => ({
    i,
    p: pen[k] as number,
    k: pos.get(i) as number,
  }));
  order.sort((a, b) => a.p - b.p || a.k - b.k); // stable: uFuzzy order within each group
  return order.map((o) => rows[o.i] as T);
}
