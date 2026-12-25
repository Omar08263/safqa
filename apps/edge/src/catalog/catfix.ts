// Reversible category sanity pass (2026-12-09). Stores' own taxonomies put mice, RAM, cables and laptop bags under
// «laptops»/«tvs»/…; sanityCategory() (catalog/core.ts) is conservative and rule-based. This cron step walks the catalog
// in id order, a bounded slice per tick, and fixes the stored category. EVERY change is logged in `settings`
// (`catfix:<id>` = {old,new,at}) so it can be undone with revertCategoryFixes() / POST /api/v2/owner/category-fix/revert.
import { isTursoPrimary } from '../infra/tursodb';
import type { Env } from '../util';
import { nowIso, parseJ } from '../util';
import { sanityCategory } from './core';

const SLICE = 300;
const RESCAN_MS = 7 * 86400_000;
const CURSOR = 'catfix:cursor';

interface Cur { last: string; doneAt?: string }

export async function categoryPass(env: Env): Promise<{ scanned: number; fixed: number; done: boolean } | null> {
  if (!isTursoPrimary(env)) return null; // split `products` schema only
  const cur = parseJ<Cur>((await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(CURSOR).first<{ value: string }>())?.value, { last: '' });
  if (cur.doneAt && Date.now() - Date.parse(cur.doneAt) < RESCAN_MS) return null;
  const rows = (await env.DB.prepare('SELECT id, title, title_ar, category FROM products WHERE id > ? ORDER BY id LIMIT ?').bind(cur.last, SLICE).all<{ id: string; title: string | null; title_ar: string | null; category: string | null }>()).results;
  const at = nowIso();
  const stmts: ReturnType<Env['DB']['prepare']>[] = [];
  let fixed = 0;
  for (const r of rows) {
    const to = sanityCategory(r.title || r.title_ar || '', r.category);
    if (!to || to === r.category) continue;
    fixed++;
    stmts.push(env.DB.prepare('UPDATE products SET category=?, updated_at=? WHERE id=?').bind(to, at, r.id));
    stmts.push(env.DB.prepare("INSERT OR REPLACE INTO settings (key,value) VALUES (?,?)").bind(`catfix:${r.id}`, JSON.stringify({ old: r.category, new: to, at })));
  }
  const done = rows.length < SLICE;
  stmts.push(env.DB.prepare("INSERT OR REPLACE INTO settings (key,value) VALUES (?,?)").bind(CURSOR, JSON.stringify(done ? { last: '', doneAt: at } : { last: rows[rows.length - 1]!.id })));
  await env.DB.batch(stmts);
  return { scanned: rows.length, fixed, done };
}

/** Undo recorded fixes (newest first, bounded per call). Only reverts rows still holding the category we set. */
export async function revertCategoryFixes(env: Env, limit = 200): Promise<{ reverted: number; remaining: number }> {
  const logs = (await env.DB.prepare("SELECT key, value FROM settings WHERE key LIKE 'catfix:p%' LIMIT ?").bind(limit).all<{ key: string; value: string }>()).results;
  const stmts: ReturnType<Env['DB']['prepare']>[] = [];
  for (const l of logs) {
    const id = l.key.slice('catfix:'.length);
    const v = parseJ<{ old: string | null; new: string }>(l.value, { old: null, new: '' });
    const tbl = isTursoPrimary(env) ? 'products' : 'catalog';
    stmts.push(env.DB.prepare(`UPDATE ${tbl} SET category=?, updated_at=? WHERE id=? AND category=?`).bind(v.old, nowIso(), id, v.new));
    stmts.push(env.DB.prepare('DELETE FROM settings WHERE key=?').bind(l.key));
  }
  if (stmts.length) await env.DB.batch(stmts);
  const remaining = Number((await env.DB.prepare("SELECT COUNT(*) AS n FROM settings WHERE key LIKE 'catfix:p%'").first<{ n: number }>())?.n ?? 0);
  return { reverted: logs.length, remaining };
}
