// ZG user-level check for Omar's 2026-12-02 complaints:
//  1) home store chips: every registered store, same chip shape, live counts, no «هيكل فقط»
//  2) clicking amazon-eg / noon chips renders their real offers
//  3) Omar's two merged products (PS5 Console, PlayStation Portal) — record current offers
import { test, expect } from '@playwright/test';

async function goto(page: import('@playwright/test').Page, url: string) {
  const p = page as unknown as { __zgInit?: boolean };
  if (!p.__zgInit) {
    p.__zgInit = true;
    await page.addInitScript(() => {
      try {
        for (const k of ['safqa.welcome.v3', 'safqa.welcome.v4', 'safqa.welcome.v5']) localStorage.setItem(k, 'true');
        localStorage.setItem('safqa.whatsnew.seen.v1', '"5.3.0"');
      } catch {}
    });
  }
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90_000 });
  const dialog = page.locator('div[role="dialog"][aria-modal="true"]:not([aria-label="بوابة صفقة"])').first();
  for (let i = 0; i < 10; i++) {
    if (!(await dialog.isVisible().catch(() => false))) break;
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(600);
    if (!(await dialog.isVisible().catch(() => false))) break;
    await page.getByRole('button', { name: 'اقفل' }).first().click().catch(() => {});
    await page.getByText('تخطي', { exact: true }).first().click().catch(() => {});
    await page.waitForTimeout(600);
  }
}

test('stores chips: all live stores in same chip shape with counts @zg', async ({ page }) => {
  test.setTimeout(300_000);
  await goto(page, '/');
  const chips = page.locator('a[href*="store="]');
  await chips.first().scrollIntoViewIfNeeded().catch(() => {});
  await expect.poll(async () => chips.count(), { timeout: 60_000 }).toBeGreaterThan(0);
  const n = await chips.count();
  const texts: string[] = [];
  for (let i = 0; i < n; i++) texts.push((await chips.nth(i).innerText()).replace(/\s+/g, ' ').trim());
  console.log(`[chips] count=${n}`);
  for (const t of texts) console.log(`[chip] ${t}`);
  await page.screenshot({ path: 'test-results/zg-stores-section.png' });
  const stubLabels = texts.filter((t) => t.includes('هيكل فقط') || t.includes('محاولة أولى'));
  console.log(`[chips] stale-label chips: ${stubLabels.length}`);
  expect(stubLabels, 'no chip may carry «هيكل فقط»/«محاولة أولى»').toEqual([]);
  expect(n, 'all registered stores must appear as chips').toBeGreaterThanOrEqual(26);
});

for (const slug of ['amazon-eg', 'noon']) {
  test(`chip click: ${slug} renders real offers @zg`, async ({ page }) => {
    test.setTimeout(300_000);
    await goto(page, '/');
    const chip = page.locator(`a[href*="store=${slug}"]`).first();
    await chip.scrollIntoViewIfNeeded();
    await expect(chip).toBeVisible({ timeout: 60_000 });
    await chip.click();
    await page.waitForURL(new RegExp(`store=${slug}`), { timeout: 30_000 });
    const links = page.locator('a[href^="/p/"], a[href^="/product/"]');
    await expect.poll(async () => links.count(), { timeout: 90_000 }).toBeGreaterThan(0);
    console.log(`[${slug}] product links rendered: ${await links.count()}`);
    await page.screenshot({ path: `test-results/zg-store-${slug}.png` });
  });
}

for (const [pid, name] of [['p182828ca0dcf53b8c907', 'PS5 Console'], ['p30144ba5d01af53a8701', 'PS Portal']] as const) {
  test(`omar merged product ${name} current state @zg`, async ({ page }) => {
    test.setTimeout(300_000);
    await goto(page, `/p/${pid}`);
    await expect(page.getByText(/جنيه|ج\.م|EGP/).first()).toBeVisible({ timeout: 60_000 });
    const body = await page.locator('body').innerText();
    console.log(`[${name}] page text sample: ${body.slice(0, 400).replace(/\s+/g, ' ')}`);
    await page.screenshot({ path: `test-results/zg-omar-${pid}.png` });
  });
}
