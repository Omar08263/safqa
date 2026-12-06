// ZG user check (2026-12-06): homepage deal sections must show LIVE catalog products
// (home-deals snapshot), and card prices must match the product pages they open.
import { chromium } from 'playwright-core';

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/home/hatch/workspace/craft_test/chrome-linux64/chrome',
  args: ['--no-sandbox', '--disable-gpu'],
  proxy: process.env.SMOKE_PROXY ? { server: process.env.SMOKE_PROXY } : undefined,
});
const ctx = await browser.newContext({
  ignoreHTTPSErrors: !!process.env.SMOKE_PROXY,
  viewport: { width: 1280, height: 1000 },
  userAgent: 'SafqaSmokeBot/1.0 (zero-gate checks; +https://safqaeg.pages.dev)',
  locale: 'ar-EG',
});
await ctx.addInitScript(() => {
  try {
    localStorage.setItem('safqa.welcome.v4', '1');
    localStorage.setItem('safqa.whatsnew.seen.v1', '1');
  } catch {}
});
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE_ERROR:', m.text().slice(0, 200)); });
page.on('requestfailed', (r) => console.log('REQ_FAILED:', r.url().slice(0, 120), r.failure()?.errorText));
page.on('response', (r) => { if (r.url().includes('/api/')) console.log('API:', r.status(), r.url().slice(0, 110)); });
const BASE = process.env.BASE_URL || 'https://safqaeg.pages.dev';

await page.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 90000 });
// Shim latency can exceed the app's 8s fetch timeout; React Query retries and the
// edge cache warms — wait until deal cards actually render (up to ~90s).
await page.waitForFunction(() => document.body.innerText.includes('أحسن 3 صفقات'), null, { timeout: 120000 }).catch(() => console.log('WARN: top3 heading not seen in 120s'));
await page.waitForTimeout(3000);
await page.keyboard.press('Escape').catch(() => {});
const skip = page.locator('button, a').filter({ hasText: 'تخطي' }).first();
if (await skip.count().catch(() => 0)) { await skip.click().catch(() => {}); await page.waitForTimeout(1500); }

const home = await page.evaluate(() => {
  const t = document.body.innerText;
  const heads = [...document.querySelectorAll('h2')].map((h) => h.innerText.trim()).filter(Boolean);
  const cards = [...document.querySelectorAll('a[href^="/p/"]')].map((a) => ({ href: a.getAttribute('href'), label: a.getAttribute('aria-label') || '' })).filter((c) => c.label.includes('ج'));
  return { heads, cards: cards.slice(0, 30), hasServerWord: t.includes('سيرفر'), snippet: t.slice(0, 400) };
});
console.log('HEADINGS:', JSON.stringify(home.heads));
console.log('SERVER_WORD:', home.hasServerWord);
console.log('CARDS:', JSON.stringify(home.cards.slice(0, 12), null, 1));

// Open first 3 distinct product cards and compare the price in the card label vs the page.
const seen = new Set(); const targets = [];
for (const c of home.cards) { if (!seen.has(c.href)) { seen.add(c.href); targets.push(c); } if (targets.length >= 3) break; }
for (const c of targets) {
  const m = /([\d,]+(?:\.\d+)?)\s*ج/.exec(c.label);
  const cardPrice = m ? m[1].replace(/,/g, '') : '?';
  await page.goto(BASE + c.href, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForFunction(() => document.body.innerText.includes('أحسن سعر'), null, { timeout: 90000 }).catch(() => {});
  await page.waitForTimeout(2000);
  const pagePrice = await page.evaluate(() => {
    const t = document.body.innerText;
    const i = t.indexOf('أحسن سعر');
    const seg = i >= 0 ? t.slice(i, i + 300) : t.slice(0, 600);
    const mm = /([\d,]+(?:\.\d+)?)\s*ج/.exec(seg);
    return { price: mm ? mm[1].replace(/,/g, '') : '?', seg: seg.slice(0, 160) };
  });
  console.log(`PRICE_MATCH ${c.href} card=${cardPrice} page=${pagePrice.price} ${cardPrice === pagePrice.price ? 'OK' : 'MISMATCH'} :: ${JSON.stringify(pagePrice.seg)}`);
}
await browser.close();
