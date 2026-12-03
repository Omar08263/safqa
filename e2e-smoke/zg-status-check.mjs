import { chromium } from 'playwright-core';

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] });
const ctx = await browser.newContext({
  userAgent: 'SafqaSmokeBot/1.0 (zero-gate checks; +https://safqaeg.pages.dev)',
  ignoreHTTPSErrors: true,
  proxy: { server: 'http://127.0.0.1:18080' },
  viewport: { width: 1280, height: 1400 },
  locale: 'ar-EG',
});
const page = await ctx.newPage();
const bad = [];
page.on('response', (r) => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url().slice(0, 140)}`); });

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

await page.goto('https://safqaeg.pages.dev/status', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(8000);
await dismissModal(page);
await page.waitForTimeout(2000);
const text = (await page.locator('body').innerText()).replace(/\n{2,}/g, '\n');
console.log(text.slice(0, 4000));
console.log('\n--- BAD RESPONSES ---');
[...new Set(bad)].slice(0, 20).forEach((b) => console.log(b));
await page.screenshot({ path: 'test-results/status-before.png', fullPage: true });
await browser.close();
