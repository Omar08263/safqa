#!/usr/bin/env node
// Prints the commits since the last «الجديد» release, grouped by conventional-commit kind,
// as raw material for the next changelog.json entry (docs/whats-new.md). Read-only.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const cl = JSON.parse(readFileSync(new URL('../apps/web/src/features/changelog.json', import.meta.url), 'utf8'));
const since = process.argv[2] || cl.releases[0].date;
const log = execFileSync('git', ['log', `--since=${since}T23:59:59`, '--no-merges', '--pretty=%h\t%s', 'origin/main'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean);
const map = { feat: 'new', perf: 'speed', fix: 'fix', sec: 'security', security: 'security', refactor: 'better', style: 'better' };
const groups = {};
for (const line of log) {
  const [h, s] = line.split('\t');
  const m = /^(\w+)(\(([^)]+)\))?!?:/.exec(s);
  const kind = m ? map[m[1]] ?? (/(guard|csp|secur|auth)/i.test(s) ? 'security' : null) : null;
  if (!kind) continue; // chore/test/docs/ci are not user-visible
  groups[kind] = groups[kind] ?? [];
  groups[kind].push(`${h} ${s.slice(0, 140)}`);
}
console.log(`Last release v${cl.latest} (${cl.releases[0].date}); ${log.length} commits since ${since}.\n`);
for (const [k, xs] of Object.entries(groups)) console.log(`## ${k} (${xs.length})\n${xs.map((x) => `- ${x}`).join('\n')}\n`);
