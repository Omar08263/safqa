#!/usr/bin/env node
// Automated quality & security regression gates (zero dependencies).
// Enforces standards established across Safqa Deep Audits (Rounds 1–8).
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const walk = (dir, exts) => {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === 'node_modules' || ent.name === 'dist' || ent.name === 'vendor') continue;
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walk(p, exts));
    else if (exts.some((e) => ent.name.endsWith(e)) && !ent.name.endsWith('.test.ts') && !ent.name.endsWith('.test.tsx')) out.push(p);
  }
  return out;
};

const errors = [];
const check = (label, count, detail) => {
  if (count > 0) errors.push(`FAIL [${label}]: ${count} issue(s)${detail ? ` — ${detail}` : ''}`);
  else console.log(`OK   [${label}]`);
};

// 1. No sub-12px text classes in apps/web/src
const sub12 = [];
for (const f of walk(path.join(root, 'apps/web/src'), ['.ts', '.tsx', '.css'])) {
  const s = fs.readFileSync(f, 'utf8');
  if (/text-\[(9|10|11)px\]/.test(s)) sub12.push(path.relative(root, f));
}
check('web-min-font-12px', sub12.length, sub12.slice(0, 5).join(', '));

// 2. Every target="_blank" in web & admin has noopener noreferrer
const badBlank = [];
for (const d of ['apps/web/src', 'apps/admin/public']) {
  for (const f of walk(path.join(root, d), ['.ts', '.tsx', '.js', '.html'])) {
    const lines = fs.readFileSync(f, 'utf8').split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (!lines[i].includes('target="_blank"')) continue;
      const win = lines.slice(i, i + 3).join(' ');
      if (!/rel="[^"]*noopener[^"]*noreferrer[^"]*"|rel="[^"]*noreferrer[^"]*noopener[^"]*"/.test(win)) {
        badBlank.push(`${path.relative(root, f)}:${i + 1}`);
      }
    }
  }
}
check('target-blank-noopener-noreferrer', badBlank.length, badBlank.slice(0, 5).join(', '));

// 3. No legacy .jpg refs in changelog.json or changelog-lib.ts
const cl = fs.readFileSync(path.join(root, 'apps/web/src/features/changelog.json'), 'utf8');
const clLib = fs.readFileSync(path.join(root, 'apps/web/src/features/changelog-lib.ts'), 'utf8');
const jpgRefs = (cl.match(/whats-new\/art\/[^"]+\.jpg/g) || []).length + (clLib.match(/whats-new\/art\/[^`'"]+\.jpg/g) || []).length;
check('changelog-webp-only', jpgRefs, `${jpgRefs} .jpg refs`);

// 4. Zero Math.random() in apps/edge/src/auth.ts
const authSrc = fs.readFileSync(path.join(root, 'apps/edge/src/auth.ts'), 'utf8');
check('edge-auth-csprng', (authSrc.match(/Math\.random\(/g) || []).length, 'Math.random() found in auth.ts');

// 5. No unguarded decodeURIComponent in edge route handlers
const badDecode = [];
for (const f of walk(path.join(root, 'apps/edge/src'), ['.ts'])) {
  const rel = path.relative(root, f);
  if (rel.endsWith('util.ts') || rel.endsWith('threat.ts') || rel.endsWith('shield.ts')) continue;
  const lines = fs.readFileSync(f, 'utf8').split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes('decodeURIComponent(') && !lines[i].includes('try')) {
      badDecode.push(`${rel}:${i + 1}`);
    }
  }
}
check('edge-safe-decode', badDecode.length, badDecode.slice(0, 5).join(', '));

// 6. No un-timed fetch() in apps/mobile/src
const badMobFetch = [];
for (const f of walk(path.join(root, 'apps/mobile/src'), ['.ts', '.tsx'])) {
  const lines = fs.readFileSync(f, 'utf8').split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (/\bfetch\(/.test(lines[i]) && !/signal|timeout|AbortController/.test(lines.slice(i, i + 4).join(' '))) {
      badMobFetch.push(`${path.relative(root, f)}:${i + 1}`);
    }
  }
}
check('mobile-fetch-timeout', badMobFetch.length, badMobFetch.slice(0, 5).join(', '));

// 7. Every <button> in apps/admin/public has an explicit type= attribute
const badAdminBtn = [];
for (const f of walk(path.join(root, 'apps/admin/public'), ['.js', '.html'])) {
  const s = fs.readFileSync(f, 'utf8');
  for (const m of s.matchAll(/<button\b[^>]*>/g)) {
    if (!/\btype=/.test(m[0])) badAdminBtn.push(path.relative(root, f));
  }
}
check('admin-button-type', badAdminBtn.length, badAdminBtn.slice(0, 5).join(', '));

// 8. Every .switch button in apps/admin/public has role="switch", aria-checked, and aria-label
const badSwitch = [];
for (const f of walk(path.join(root, 'apps/admin/public'), ['.js', '.html'])) {
  const s = fs.readFileSync(f, 'utf8');
  for (const m of s.matchAll(/<button\b[^>]*class="switch\b[^>]*>/g)) {
    if (!/\brole="switch"/.test(m[0]) || !/\baria-checked=/.test(m[0]) || !/\baria-label=/.test(m[0])) {
      badSwitch.push(path.relative(root, f));
    }
  }
}
check('admin-switch-aria', badSwitch.length, badSwitch.slice(0, 5).join(', '));

// 9. Every <img> in apps/admin/public has alt= and decoding=
const badAdminImg = [];
for (const f of walk(path.join(root, 'apps/admin/public'), ['.js', '.html'])) {
  const s = fs.readFileSync(f, 'utf8');
  for (const m of s.matchAll(/<img\b[^>]*>/g)) {
    if (!/\balt=/.test(m[0]) || !/\bdecoding=/.test(m[0])) badAdminImg.push(path.relative(root, f));
  }
}
check('admin-img-decoding', badAdminImg.length, badAdminImg.slice(0, 5).join(', '));

// 10. Zero console.log() in client bundles (web, admin, mobile, hub)
const badLogs = [];
for (const d of ['apps/web/src', 'apps/admin/public', 'apps/mobile/src', 'apps/hub/src']) {
  for (const f of walk(path.join(root, d), ['.ts', '.tsx', '.js'])) {
    const s = fs.readFileSync(f, 'utf8');
    if (/\bconsole\.log\(/.test(s)) badLogs.push(path.relative(root, f));
  }
}
check('client-no-console-log', badLogs.length, badLogs.slice(0, 5).join(', '));

// 11. No sub-12px font-size in apps/web/src CSS files
const sub12Css = [];
for (const f of walk(path.join(root, 'apps/web/src'), ['.css'])) {
  const s = fs.readFileSync(f, 'utf8');
  if (/font-size:\s*([0-9]|10|11)(\.[0-9]+)?px\b/.test(s)) sub12Css.push(path.relative(root, f));
}
check('web-css-min-font-12px', sub12Css.length, sub12Css.slice(0, 5).join(', '));

// 12. Shard /api/v5/budget endpoint requires auth
const shardSrc = fs.readFileSync(path.join(root, 'apps/shard/src/index.ts'), 'utf8');
const budgetLine = shardSrc.split('\n').find((l) => l.includes("'/api/v5/budget'")) || '';
check('edge-shard-budget-auth', budgetLine.includes('authed(') ? 0 : 1, 'GET /api/v5/budget missing authed()');

// 13. Zero Math.random() in apps/edge/src/games.ts
const gamesSrc = fs.readFileSync(path.join(root, 'apps/edge/src/games.ts'), 'utf8');
check('edge-games-csprng', (gamesSrc.match(/Math\.random/g) || []).length, 'Math.random found in games.ts');

// 14. redeemUpgrade in payments.ts requires active=1
const paySrc = fs.readFileSync(path.join(root, 'apps/edge/src/payments.ts'), 'utf8');
const redeemLine = paySrc.split('\n').find((l) => l.includes('UPDATE codes SET uses=uses+1')) || '';
check('edge-payments-code-active', redeemLine.includes('active=1') ? 0 : 1, 'redeemUpgrade missing active=1');

if (errors.length) {
  for (const e of errors) console.error(e);
  process.exit(1);
}
console.log('OK: All 14 automated quality gates passed.');
