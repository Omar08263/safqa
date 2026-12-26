#!/usr/bin/env node
// Automated API-contract & Admin-shell parity check (zero dependencies).
// Verifies:
//   1. Every /api/... endpoint called by apps/admin/public/*.js (+ advisory scan of apps/web/src, apps/mobile/src, apps/hub/src) matches a registered route in apps/edge/src/**/*.ts
//   2. Every local .js/.css ref in apps/admin/public/index.html exists on disk and in sw.js SHELL (exact ?v= parity)
//   3. No stale legacy route references in apps/admin/public/sw.js SHELL
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const edgeDir = path.join(root, 'apps/edge/src');
const adminDir = path.join(root, 'apps/admin/public');

function walk(dir, exts) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === 'node_modules' || ent.name === 'dist') continue;
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walk(p, exts));
    else if (exts.some((e) => ent.name.endsWith(e)) && !ent.name.endsWith('.test.ts')) out.push(p);
  }
  return out;
}

// 1. Collect all registered routes in apps/edge/src/**/*.ts
const edgeRoutes = [];
const routeRe = /\bon\(\s*['"]([A-Z]+)['"]\s*,\s*['"](\/api\/[^'"]+)['"]/g;
const routeRe2 = /\b(?:on|get|post|put|del|patch)\(\s*['"](\/api\/[^'"]+)['"]/g;
const rawApiRe = /['"](\/api\/(?:v\d+|auth|gate|health|products|watchlist|alerts|me)[A-Za-z0-9_/:.-]*)['"]/g;

const routePatterns = new Map();
const addRoute = (route) => {
  const clean = route.replace(/\?.*$/, '').replace(/\/$/, '') || '/';
  if (routePatterns.has(clean)) return;
  const rx = new RegExp('^' + clean.replace(/:\w+/g, '[^/]+').replace(/\*/g, '.*') + '$');
  routePatterns.set(clean, rx);
};

for (const f of walk(edgeDir, ['.ts'])) {
  const src = fs.readFileSync(f, 'utf8');
  let m;
  while ((m = routeRe.exec(src))) addRoute(m[2]);
  while ((m = routeRe2.exec(src))) addRoute(m[1]);
  // Some files use helper tables or regex dispatch (e.g. if (path === '/api/...'))
  while ((m = rawApiRe.exec(src))) {
    if (m[1].length > 5 && !m[1].endsWith('/')) addRoute(m[1]);
  }
}

const regexList = [...routePatterns.entries()].map(([pat, rx]) => ({ pat, rx }));

// Only narrow wildcard prefixes genuinely handled via startsWith/regex dispatch
const prefixAllows = [
  /^\/api\/v2\/admin\/2fa(\/|$)/,
  /^\/api\/v6\/invite-card(\/|$)/,
];

function matchesAny(p) {
  const norm = p.replace(/\?.*$/, '').replace(/\$\{[^}]+\}/g, 'PLACEHOLDER').replace(/\/$/, '') || '/';
  if (regexList.some(({ rx }) => rx.test(norm))) return true;
  if (norm.endsWith('/PLACEHOLDER')) {
    const base = norm.slice(0, -'/PLACEHOLDER'.length);
    if (regexList.some(({ pat }) => pat.startsWith(base + '/:'))) return true;
  }
  return prefixAllows.some((rx) => rx.test(norm));
}

// 2. Scan client apps for /api/... calls
const scanClient = (dir, exts, skipRe) => {
  const misses = [];
  if (!fs.existsSync(dir)) return misses;
  const callRe = /['"`](\/api\/[A-Za-z0-9_/${}.:?=&%-]+)['"`]/g;
  for (const f of walk(dir, exts)) {
    const src = fs.readFileSync(f, 'utf8');
    const lines = src.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^\s*\/\//.test(line)) continue;
      let m;
      callRe.lastIndex = 0;
      while ((m = callRe.exec(line))) {
        let p = m[1].split('?')[0].replace(/['"`].*$/, '');
        if (p.length <= 5 || p.endsWith('/')) continue;
        if (skipRe && skipRe.test(p)) continue;
        // Ignore concatenation prefixes like '/api/v2/admin/payments/' + id
        if (/\/(?:payments|codes|users|penalties|posts|comments|messages|news|events|rules|agents|members|invites|proposals|tickets|escalations|threads|tasks|channels|product|report)$/.test(p) && /[+]\s*/.test(line.slice(m.index + m[0].length, m.index + m[0].length + 6))) continue;
        if (!matchesAny(p)) misses.push({ file: path.relative(root, f), line: i + 1, path: p });
      }
    }
  }
  return misses;
};

const missingRoutes = scanClient(adminDir, ['.js']);
const extraTargets = [
  ['web', path.join(root, 'apps/web/src'), ['.ts', '.tsx'], /^\/api\/(meta|events|products\/|alerts|watchlist)/],
  ['mobile', path.join(root, 'apps/mobile/src'), ['.ts', '.tsx'], /^\/api\/(meta|products\/|alerts|watchlist)/],
  ['hub', path.join(root, 'apps/hub/src'), ['.ts', '.tsx'], /^\/api\/meta$/],
];
const clientWarnings = [];
for (const [label, dir, exts, skip] of extraTargets) {
  for (const m of scanClient(dir, exts, skip)) clientWarnings.push({ label, ...m });
}

// 3. Check Admin index.html vs sw.js SHELL parity
const html = fs.readFileSync(path.join(adminDir, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(adminDir, 'sw.js'), 'utf8');
const sm = sw.match(/const\s+SHELL\s*=\s*\[([\s\S]*?)\];/);
const shell = sm ? [...sm[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : [];
const refs = [...html.matchAll(/(?:src|href)="(\/[^"]+\.(?:js|css)(?:\?v=\d+)?)"/g)].map((x) => x[1]);

const missingInShell = refs.filter((r) => !shell.includes(r));
const missingOnDisk = shell.filter((s) => {
  const clean = s.split('?')[0];
  if (clean === '/') return false;
  return !fs.existsSync(path.join(adminDir, clean));
});

console.log(`edge route patterns: ${regexList.length}`);
console.log(`admin HTML refs: ${refs.length}, sw.js SHELL entries: ${shell.length}`);

let failed = false;
if (missingInShell.length) {
  console.error('FAIL: Admin index.html refs missing from sw.js SHELL:', missingInShell);
  failed = true;
}
if (missingOnDisk.length) {
  console.error('FAIL: Admin sw.js SHELL entries missing on disk:', missingOnDisk);
  failed = true;
}
if (missingRoutes.length) {
  console.error(`WARN/FAIL: ${missingRoutes.length} admin API call(s) not matched in apps/edge/src:`);
  for (const r of missingRoutes) console.error(`  - ${r.file}:${r.line}  ${r.path}`);
  failed = true;
}
if (clientWarnings.length) {
  console.log(`ADVISORY: ${clientWarnings.length} web/mobile/hub API call(s) not matched in apps/edge/src:`);
  for (const r of clientWarnings) console.log(`  - [${r.label}] ${r.file}:${r.line}  ${r.path}`);
}

if (!failed) {
  console.log('OK: API contracts & Admin SW SHELL parity passed.');
  process.exit(0);
}
process.exit(process.argv.includes('--warn') ? 0 : 1);
