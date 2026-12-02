// Evidence screenshot: homepage as an unlocked user sees it (bot UA passes invite overlay by design).
import { chromium } from 'playwright-core';

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/home/hatch/workspace/craft_test/chrome-linux64/chrome',
  args: ['--no-sandbox', '--disable-gpu'],
  proxy: process.env.SMOKE_PROXY ? { server: process.env.SMOKE_PROXY } : undefined,
});
const ctx = await browser.newContext({
  ignoreHTTPSErrors: !!process.env.SMOKE_PROXY,
  viewport: { width: 1280, height: 900 },
  userAgent: 'SafqaSmokeBot/1.0 (zero-gate checks)',
  locale: 'ar-EG',
});
const page = await ctx.newPage();
await page.addInitScript(() => {
  try {
    for (const k of ['safqa.welcome.v3', 'safqa.welcome.v4', 'safqa.welcome.v5']) localStorage.setItem(k, 'true');
    localStorage.setItem('safqa.whatsnew.seen.v1', '"5.3.0"');
  } catch {}
});
await page.goto('https://safqaeg.pages.dev/', { waitUntil: 'domcontentloaded', timeout: 90000 });
await page.waitForTimeout(3000);
const dialog = page.locator('div[role="dialog"][aria-modal="true"]:not([aria-label="بوابة صفقة"])').first();
for (let i = 0; i < 10 && (await dialog.isVisible().catch(() => false)); i++) {
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(700);
  if (await dialog.isVisible().catch(() => false)) {
    await page.getByRole('button', { name: 'اقفل' }).first().click().catch(() => {});
    await page.waitForTimeout(700);
  }
}
// Deployed tour variant: wait for it, then click its close button (found in DOM).
await page.waitForTimeout(5000);
const closed = await page.evaluate(() => {
  const btns = [...document.querySelectorAll('button')];
  const b = btns.find((x) => /اقفل|اغلق|إغلاق|close/i.test(x.getAttribute('aria-label') || '') || x.textContent.trim() === '×');
  if (b) { b.click(); return true; }
  return false;
});
console.log('tour close clicked:', closed);
await page.waitForTimeout(1500);
const badge = page.getByText(/بنتابع .* منتج/).first();
await badge.waitFor({ timeout: 90000 });
await page.waitForTimeout(3000);
console.log('COUNTER:', (await badge.innerText()).trim());
await page.screenshot({ path: new URL('./evidence-home.png', import.meta.url).pathname });
await browser.close();
console.log('saved evidence-home.png');
