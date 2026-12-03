import { chromium } from 'playwright-core';
import fs from 'node:fs';

const OUT = process.env.OUT || 'sweep-results.json';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] });
const ctx = await browser.newContext({
  userAgent: 'SafqaSmokeBot/1.0 (zero-gate checks; +https://safqaeg.pages.dev)',
  ignoreHTTPSErrors: true,
  proxy: { server: 'http://127.0.0.1:18080' },
  viewport: { width: 1280, height: 900 },
  locale: 'ar-EG',
});

const PAGES = [
  'https://safqaeg.pages.dev/',
  'https://safqaeg.pages.dev/live',
  'https://safqaeg.pages.dev/search?store=amazon-eg',
  'https://safqaeg.pages.dev/search?store=noon',
  'https://safqaeg.pages.dev/search?q=iphone',
  'https://safqaeg.pages.dev/pay',
  'https://safqaeg.pages.dev/p/p6e6256cd69fae74db8b5',
];

async function dismissModal(p) {
  for (let i = 0; i < 5; i++) {
    const close = p.locator('button', { hasText: 'اقفل' }).first();
    const x = p.locator('[aria-label="اعرف الجديد في صفقة"] button').first();
    try {
      if (await close.isVisible({ timeout: 1000 })) { await close.click(); await p.waitForTimeout(600); }
      else if (await x.isVisible({ timeout: 600 })) { await x.click(); await p.waitForTimeout(600); }
      else break;
    } catch { break; }
  }
  await p.keyboard.press('Escape').catch(() => {});
}

const results = [];
for (const url of PAGES) {
  const page = await ctx.newPage();
  const consoleErrors = [], pageErrors = [], failedReqs = [], badStatus = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 300)); });
  page.on('pageerror', (e) => pageErrors.push(String(e).slice(0, 300)));
  page.on('requestfailed', (r) => failedReqs.push({ url: r.url().slice(0, 160), err: r.failure()?.errorText }));
  page.on('response', (r) => { if (r.status() >= 400) badStatus.push({ url: r.url().slice(0, 160), status: r.status() }); });
  let navError = null;
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(6000);
    await dismissModal(page);
    await page.waitForTimeout(1500);
  } catch (e) { navError = String(e).slice(0, 200); }
  const brokenImgs = await page.evaluate(() => {
    const out = [];
    for (const img of document.images) {
      if (img.complete && img.naturalWidth === 0 && img.src) out.push(img.src.slice(0, 160));
    }
    return out.slice(0, 20);
  }).catch(() => []);
  const bodyText = await page.locator('body').innerText().catch(() => '');
  const banner = /السيرفر مش متاح|سيرفر غير متاح|غير متاح دلوقتي/.test(bodyText);
  const slug = url.replace(/https:\/\/safqaeg\.pages\.dev\/?/, '').replace(/[^a-z0-9]+/gi, '_') || 'home';
  await page.screenshot({ path: `test-results/sweep-${slug}.png` }).catch(() => {});
  results.push({ url, navError, consoleErrors: [...new Set(consoleErrors)].slice(0, 15), pageErrors: [...new Set(pageErrors)].slice(0, 10), failedReqs: failedReqs.slice(0, 15), badStatus: badStatus.slice(0, 20), brokenImgs, banner, title: await page.title().catch(() => '') });
  await page.close();
}
fs.writeFileSync(OUT, JSON.stringify(results, null, 1));
for (const r of results) {
  console.log(`\n=== ${r.url}`);
  console.log(`navError=${r.navError} banner=${r.banner} consoleErr=${r.consoleErrors.length} pageErr=${r.pageErrors.length} failedReq=${r.failedReqs.length} badStatus=${r.badStatus.length} brokenImg=${r.brokenImgs.length}`);
  r.consoleErrors.slice(0, 5).forEach((e) => console.log('  CONSOLE: ' + e.slice(0, 180)));
  r.pageErrors.slice(0, 3).forEach((e) => console.log('  PAGEERR: ' + e.slice(0, 180)));
  r.badStatus.slice(0, 8).forEach((b) => console.log(`  HTTP${b.status}: ${b.url}`));
  r.brokenImgs.slice(0, 5).forEach((b) => console.log('  BROKENIMG: ' + b));
}
await browser.close();
