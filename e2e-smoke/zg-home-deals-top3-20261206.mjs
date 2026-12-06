// ZG: open the 3 «أحسن 3» product pages as a user and compare with home-deals card prices.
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
await ctx.addInitScript(() => { try { localStorage.setItem('safqa.welcome.v4', '1'); localStorage.setItem('safqa.whatsnew.seen.v1', '1'); } catch {} });
const page = await ctx.newPage();
const BASE = 'https://safqaeg.pages.dev';
const targets = [
  ['p42c1c5b2fb41ede582f5', '253.39'],
  ['p15e2e1426e163db9cd6a', '578'],
  ['pa18fd0d9c01312711d39', '746'],
  ['p8188326a29dca30fde8c', '170'],
];
for (const [id, cardPrice] of targets) {
  await page.goto(`${BASE}/p/${id}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForFunction(() => document.body.innerText.includes('أحسن سعر'), null, { timeout: 90000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const seg = await page.evaluate(() => {
    const t = document.body.innerText;
    const i = t.indexOf('أحسن سعر');
    return i >= 0 ? t.slice(i, i + 120) : t.slice(0, 200);
  });
  const m = /([\d,]+(?:\.\d+)?)/.exec(seg.split('\n').find((l) => /[\d]/.test(l) && !l.includes('أحسن')) || '');
  console.log(`${id} card=${cardPrice} pageSeg=${JSON.stringify(seg.slice(0, 80))}`);
}
await browser.close();
