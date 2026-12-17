// Visual regression + route QA (T-7). Light on the production API by design.
//
// CI (replay, zero production API load): build apps/web, `vite preview`, then
//   VISUAL_BASE_URL=http://127.0.0.1:47321 VISUAL_REPLAY=1 node visual.mjs
//   Every request to the API host is answered from e2e-smoke/visual-fixtures (recorded responses);
//   an API request with no fixture gets a 503 and never leaves the machine. WebSockets are closed locally.
//
// Record fixtures + baselines (manual, one slow pass over the live site, ~6 routes x 2 sizes):
//   VISUAL_RECORD=1 node visual.mjs --update
//
// Checks per route/size: screenshot vs baseline (pixelmatch), console errors, horizontal overflow, blank page.
import { chromium } from '@playwright/test';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, appendFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const HERE = dirname(fileURLToPath(import.meta.url));
const BASE = process.env.VISUAL_BASE_URL || 'https://safqaeg.pages.dev';
const REPLAY = process.env.VISUAL_REPLAY === '1';
const RECORD = process.env.VISUAL_RECORD === '1';
const UPDATE = process.argv.includes('--update');
const MAX = Number(process.env.VISUAL_MAX_DIFF || 0.04);
const PAUSE = Number(process.env.VISUAL_PAUSE_MS || 3000);
const OUT = join(HERE, 'visual-out');
const BL = join(HERE, 'visual-baselines');
const FX = join(HERE, 'visual-fixtures');
for (const d of [OUT, BL, FX]) mkdirSync(d, { recursive: true });
const SIZES = [[360, 800], [768, 1024]];
const ROUTES = ['/', '/search', '/hot', '/drops', '/whats-new', '/settings'];
const API_HOST = 'safqa-api.safqaeg.workers.dev';
const IGNORE = /GroupMarkerNotSet|AudioContext was not allowed|swiftshader|ERR_BLOCKED_BY_ORB|Download the React DevTools|Invalid DOM property/;
const fixtureKey = (method, url) => { const u = new URL(url); return createHash('sha1').update(method + ' ' + u.pathname + u.search).digest('hex').slice(0, 16); };

const stats = { apiFromNetwork: 0, apiReplayed: 0, apiNoFixture: 0 };
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const report = { base: BASE, mode: REPLAY ? 'replay' : RECORD ? 'record' : 'live', at: new Date().toISOString(), shots: [], problems: [] };
let product = null;
if (existsSync(join(FX, 'product.txt'))) product = readFileSync(join(FX, 'product.txt'), 'utf8').trim() || null;

for (const [w, h] of SIZES) {
  const ctx = await browser.newContext({
    userAgent: 'SafqaSmokeBot/1.0 (visual QA; +https://safqaeg.pages.dev)',
    viewport: { width: w, height: h }, locale: 'ar-EG', deviceScaleFactor: 1, isMobile: w < 500, hasTouch: true, reducedMotion: 'reduce',
  });
  await ctx.addInitScript(() => {
    for (const k of ['safqa.welcome.v3', 'safqa.welcome.v4', 'safqa.welcome.v5', 'safqa.tourDone.v1']) localStorage.setItem(k, 'true');
    localStorage.setItem('safqa.whatsnew.seen.v1', '"9.9.9"');
    localStorage.setItem('safqa.installBanner.v1', JSON.stringify({ visits: 1, snoozeUntil: Date.now() + 864e5 }));
  });
  if (REPLAY) {
    await ctx.route((url) => url.hostname === API_HOST || (url.pathname.startsWith('/api/') && url.hostname === new URL(BASE).hostname), async (route) => {
      const req = route.request();
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const f = join(FX, fixtureKey(req.method(), req.url()) + '.json');
      if (existsSync(f)) {
        const fx = JSON.parse(readFileSync(f, 'utf8'));
        stats.apiReplayed++;
        return route.fulfill({ status: fx.status, headers: { ...cors, 'content-type': fx.contentType || 'application/json' }, body: Buffer.from(fx.body, 'base64') });
      }
      stats.apiNoFixture++;
      return route.fulfill({ status: 503, headers: { ...cors, 'content-type': 'application/json' }, body: '{"error":{"code":"visual_replay_no_fixture"}}' });
    });
    await ctx.routeWebSocket(/.*/, (ws) => ws.close());
  } else if (RECORD) {
    await ctx.route((url) => url.hostname === API_HOST || (url.pathname.startsWith('/api/') && url.hostname === new URL(BASE).hostname), async (route) => {
      const req = route.request();
      stats.apiFromNetwork++;
      try {
        const res = await route.fetch();
        if (req.method() !== 'OPTIONS' && res.status() === 200) {
          const body = await res.body();
          writeFileSync(join(FX, fixtureKey(req.method(), req.url()) + '.json'), JSON.stringify({ url: req.url().replace(/^https:\/\/[^/]+/, ''), method: req.method(), status: res.status(), contentType: res.headers()['content-type'], body: body.toString('base64') }));
        }
        await route.fulfill({ response: res });
      } catch { await route.abort().catch(() => {}); }
    });
  }
  const page = await ctx.newPage();
  let errs = [];
  page.on('console', (m) => {
    if (m.type() !== 'error' || IGNORE.test(m.text())) return;
    // In replay, a 503 for an endpoint without a fixture is expected (offline by design).
    if (/status of 503/.test(m.text())) return;
    // replay only: endpoints without a fixture make the app try the public snapshot mirror, which 404s (not a site bug).
    if (REPLAY && /safqa-snapshot/.test(m.location()?.url || '')) return;
    errs.push(m.text().slice(0, 200) + ' @ ' + (m.location()?.url || '').slice(0, 120));
  });
  page.on('pageerror', (e) => errs.push('pageerror: ' + String(e).slice(0, 200)));
  const routes = [...ROUTES];
  for (let idx = 0; idx < routes.length + (product ? 1 : 0); idx++) {
    const route = idx < routes.length ? routes[idx] : '/p/' + product;
    errs = [];
    await page.goto(BASE + route, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch((e) => errs.push('nav: ' + String(e).slice(0, 120)));
    await page.waitForTimeout(6000);
    // close the «اعرف الجديد» story if it auto-opened (it would hide the page)
    for (let k = 0; k < 3; k++) { if (await page.locator('[aria-modal="true"]').count()) { await page.keyboard.press('Escape'); await page.waitForTimeout(600); } }
    if (!product && route === '/') {
      const href = await page.evaluate(() => [...document.querySelectorAll('a[href^="/p/"]')].map((a) => a.getAttribute('href'))[0] || null);
      if (href) { product = href.split('/')[2]; if (RECORD) writeFileSync(join(FX, 'product.txt'), product + '\n'); }
    }
    const info = await page.evaluate(() => { const de = document.documentElement; return { scrollW: de.scrollWidth, vw: de.clientWidth, len: document.body.innerText.trim().length, modal: document.querySelectorAll('[aria-modal="true"]').length }; });
    const name = (route === '/' ? 'home' : route.startsWith('/p/') ? 'product' : route.slice(1).replace(/[/$]/g, '_')) + '-' + w + 'x' + h;
    const file = join(OUT, name + '.png');
    await page.screenshot({ path: file, animations: 'disabled', caret: 'hide' });
    const rec = { route, w, h, errors: [...new Set(errs)], overflow: info.scrollW > info.vw + 1, textLen: info.len, modal: info.modal, diff: null, status: 'ok' };
    if (rec.errors.length) report.problems.push(route + ' ' + w + 'x' + h + ': console ' + rec.errors.join(' | '));
    if (rec.overflow) report.problems.push(route + ' ' + w + 'x' + h + ': horizontal overflow ' + info.scrollW + '>' + info.vw);
    if (info.len < 200) report.problems.push(route + ' ' + w + 'x' + h + ': page looks blank (' + info.len + ' chars)');
    const bl = join(BL, name + '.png');
    if (UPDATE) { copyFileSync(file, bl); rec.status = 'baseline-updated'; }
    else if (!existsSync(bl)) rec.status = 'no-baseline';
    else {
      const a = PNG.sync.read(readFileSync(bl)); const b = PNG.sync.read(readFileSync(file));
      if (a.width !== b.width || a.height !== b.height) { rec.status = 'size-changed'; rec.diff = 1; }
      else {
        const d = new PNG({ width: a.width, height: a.height });
        const n = pixelmatch(a.data, b.data, d.data, a.width, a.height, { threshold: 0.2 });
        rec.diff = +(n / (a.width * a.height)).toFixed(4);
        if (rec.diff > MAX) { rec.status = 'changed'; writeFileSync(join(OUT, name + '.diff.png'), PNG.sync.write(d)); }
      }
    }
    report.shots.push(rec);
    console.log(rec.status.padEnd(16) + ' ' + name + '  diff=' + (rec.diff ?? '-') + '  errs=' + rec.errors.length + '  overflow=' + rec.overflow + '  modal=' + rec.modal);
    await page.waitForTimeout(PAUSE); // one route at a time, pause between routes
  }
  await ctx.close();
}
await browser.close();
report.api = stats;
writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 1));
const changed = report.shots.filter((s) => s.status === 'changed' || s.status === 'size-changed');
const summary = '## Visual QA (' + report.mode + ') ' + BASE + '\n\n- shots: ' + report.shots.length + '\n- visual changes > ' + (MAX * 100) + '%: ' + changed.length + (changed.length ? ' (' + changed.map((s) => s.route + ' ' + s.w + 'x' + s.h + ' ' + Math.round((s.diff ?? 0) * 100) + '%').join(', ') + ')' : '') + '\n- API: ' + JSON.stringify(stats) + '\n- problems: ' + report.problems.length + '\n' + report.problems.map((p) => '  - ' + p).join('\n') + '\n';
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
if (report.problems.length) process.exitCode = 1;
if (changed.length && process.env.VISUAL_STRICT === '1') process.exitCode = 1;
