import { chromium } from 'playwright-core';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs';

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
  'https://safqaeg.pages.dev/search?store=amazon-eg',
  'https://safqaeg.pages.dev/p/p39da220c22786eeec61c',
  'https://safqaeg.pages.dev/status',
  'https://safqaeg.pages.dev/live',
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
const out = [];
for (const url of PAGES) {
  const page = await ctx.newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(5000);
  await dismissModal(page);
  await page.waitForTimeout(1000);
  const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  const v = res.violations.map((x) => ({ id: x.id, impact: x.impact, help: x.help, nodes: x.nodes.length, sample: x.nodes[0]?.target?.join(' ')?.slice(0, 120) }));
  out.push({ url, violations: v, passes: res.passes.length });
  console.log(`\n=== ${url} — violations: ${v.length}, passes: ${res.passes.length}`);
  v.forEach((x) => console.log(`  [${x.impact}] ${x.id} x${x.nodes} — ${x.help} @ ${x.sample}`));
  await page.close();
}
fs.writeFileSync(process.env.OUT || 'axe-results.json', JSON.stringify(out, null, 1));
await browser.close();
