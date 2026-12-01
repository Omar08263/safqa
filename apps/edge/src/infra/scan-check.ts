// Query-plan audit for the cron paths (run by d1-scans.test.ts and `node --experimental-strip-types`):
// every SQL literal in the files below goes through SQLite's EXPLAIN QUERY PLAN against the real migrations;
// a full table SCAN of a big table (no index) is a finding unless it is listed in scan-baseline.json with a reason.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const CRON_FILES = ['catalog/ingest.ts', 'catalog/smart.ts', 'catalog/hunter.ts', 'brain/index.ts', 'autopilot.ts', 'community.ts', 'telegram.ts', 'systems/uptime.ts', 'systems/registry.ts', 'security/audit.ts', 'security/agents.ts', 'infra/budget.ts', 'infra/state.ts', 'jobs.ts'];
export const BIG = /^SCAN (catalog|drops|price_events|products|offers|watchlist|users|client_events|sec_events|penalties|sessions|alerts|votes|posts|comments|product_embeddings_v1|product_matches_v1)\b/;

export const norm = (q: string) => q.replace(/\s+/g, ' ').trim().slice(0, 160);

export function extract(src: string): string[] {
  const out: string[] = [];
  for (const m of src.matchAll(/(?:prepare|\bq(?:<[^>()]*>)?)\(\s*(`(?:[^`\\]|\\.)*`|'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")/g)) {
    let q = m[1]!.slice(1, -1).replace(/\\'/g, "'").replace(/\\"/g, '"');
    // ${…} in the select list → *, anywhere else → nothing (optional clauses / IN (…) lists).
    q = q.replace(/^(\s*SELECT\s+)([\s\S]*?)(\s+FROM\s)/i, (_a, a: string, cols: string, b: string) => a + (cols.includes('${') ? '*' : cols) + b).replace(/\$\{[^}]*\}/g, '').replace(/IN \(\s*\)/gi, 'IN (?)');
    if (/^\s*(SELECT|WITH|UPDATE|DELETE)/i.test(q)) out.push(q);
  }
  return [...new Set(out)];
}

export function schemaDb(migDir: string) {
  const db = new DatabaseSync(':memory:');
  for (const f of readdirSync(migDir).filter((x) => x.endsWith('.sql')).sort()) {
    for (const stmt of readFileSync(join(migDir, f), 'utf8').replace(/--.*$/gm, '').split(/;\s*$/m)) { const t = stmt.trim(); if (t) try { db.exec(t); } catch { /* D1-only syntax / re-runs */ } }
  }
  return db;
}

export interface Finding { file: string; sql: string; plan: string }
export function audit(srcDir: string, migDir: string): { findings: Finding[]; checked: number; skipped: number } {
  const db = schemaDb(migDir);
  const findings: Finding[] = []; let checked = 0, skipped = 0;
  for (const file of CRON_FILES) {
    let src = ''; try { src = readFileSync(join(srcDir, file), 'utf8'); } catch { continue; }
    for (const q of extract(src)) {
      let rows: { detail: string }[];
      try { const st = db.prepare(`EXPLAIN QUERY PLAN ${q}`); rows = st.all(...Array((q.match(/\?/g) ?? []).length).fill(null)) as { detail: string }[]; } catch { skipped++; continue; }
      checked++;
      // An index-ordered SCAN is fine only with a LIMIT; a SCAN … USING COVERING INDEX without LIMIT still reads every row.
      const bad = rows.map((r) => r.detail).filter((d) => BIG.test(d) && !(/USING (COVERING )?INDEX|USING INTEGER PRIMARY KEY/.test(d) && /\bLIMIT\b/i.test(q)));
      if (bad.length) findings.push({ file, sql: norm(q), plan: bad.join(' | ') });
    }
  }
  return { findings, checked, skipped };
}
