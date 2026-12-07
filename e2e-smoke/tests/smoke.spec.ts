// Zero Gate @smoke — the exact failures of 2026-12-02, as tests:
//  1) counter regressed after a deploy (frozen 16,023)   -> UI counter must match live API
//  2) product page failed for Omar while API was 200      -> open real product pages, price visible
//  3) store search showed «0 نتيجة» while data existed   -> every store search renders products
//  4) invite gate regression                              -> gate shows for normal visitors
import { test, expect, request as pwRequest } from '@playwright/test';

const API = process.env.SMOKE_API_URL || 'https://safqa-api.safqaeg.workers.dev';
const OMAR_PRODUCT = 'p05dddbd38496618507c3'; // the product Omar opened when the error hit (2026-12-02)

type Meta = { products: number; offers: number; stores: { slug: string; products: number }[] };

async function fetchMeta(): Promise<Meta> {
  const ctx = await pwRequest.newContext({
    ignoreHTTPSErrors: !!process.env.SMOKE_PROXY,
    proxy: process.env.SMOKE_PROXY ? { server: process.env.SMOKE_PROXY } : undefined,
  });
  let lastErr: unknown;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await ctx.get(`${API}/api/v5/meta`, { timeout: 30_000 });
      expect(r.ok(), `meta API HTTP ${r.status()}`).toBeTruthy();
      return (await r.json()) as Meta;
    } catch (e) {
      lastErr = e;
      await new Promise((res) => setTimeout(res, 2000));
    }
  }
  throw lastErr;
}

async function dismissModal(page: import('@playwright/test').Page, timeoutMs = 15_000) {
  // First-visit overlays (welcome tour «جولة الترحيب», What's New «الجديد في صفقة») intercept clicks.
  const dialog = page.locator('div[role="dialog"][aria-modal="true"]:not([aria-label="بوابة صفقة"])').first();
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (await dialog.isVisible().catch(() => false)) {
      await page.keyboard.press('Escape').catch(() => {});
      await page.waitForTimeout(600);
      if (!(await dialog.isVisible().catch(() => false))) return;
      await page.getByRole('button', { name: 'اقفل' }).first().click().catch(() => {});
      await page.getByText('تخطي', { exact: true }).first().click().catch(() => {});
      await page.waitForTimeout(600);
      if (!(await dialog.isVisible().catch(() => false))) return;
    }
    await page.waitForTimeout(1000);
  }
}

async function goto(page: import('@playwright/test').Page, url: string) {
  const p = page as unknown as { __zgInit?: boolean };
  if (!p.__zgInit) {
    p.__zgInit = true;
    // Mark first-visit overlays as seen (welcome.tsx safqa.welcome.v4; whats-new.tsx safqa.whatsnew.seen.v1).
    await page.addInitScript(() => {
      try {
        for (const k of ['safqa.welcome.v3', 'safqa.welcome.v4', 'safqa.welcome.v5']) localStorage.setItem(k, 'true');
        localStorage.setItem('safqa.whatsnew.seen.v1', '"5.3.0"');
      } catch {}
    });
  }
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90_000 });
  await dismissModal(page, 8_000);
}

async function readCounter(page: import('@playwright/test').Page): Promise<number> {
  const badge = page.getByText(/بنتابع .* منتج/);
  const text = (await badge.first().innerText()).replace(/,/g, '');
  const m = text.match(/بنتابع\s+(\d+)\s+منتج/);
  return m ? Number(m[1]) : -1;
}

test('gate: normal visitor sees the invite gate @smoke', async ({ browser }) => {
  test.setTimeout(300_000);
  const ctx = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Galaxy A70) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36',
    ignoreHTTPSErrors: !!process.env.SMOKE_PROXY,
    proxy: process.env.SMOKE_PROXY ? { server: process.env.SMOKE_PROXY } : undefined,
  });
  const page = await ctx.newPage();
  await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await expect(page.getByText('صفقة بالدعوة بس')).toBeVisible({ timeout: 120_000 });
  await ctx.close();
});

test('counter: homepage counter is live and matches API @smoke', async ({ page }) => {
  const meta = await fetchMeta();
  await goto(page, '/');
  const badge = page.getByText(/بنتابع .* منتج/).first();
  await expect(badge).toBeVisible({ timeout: 90_000 });
  // The badge first renders a 0 fallback before v5meta lands — wait for the real number.
  await expect.poll(async () => readCounter(page), { timeout: 90_000 }).toBeGreaterThan(0);
  const ui = await readCounter(page);
  // Regression guard: UI must track the live API (frozen-counter bug showed 16,023 vs API 22,080).
  const tol = Math.max(500, Math.round(meta.products * 0.02));
  expect(Math.abs(ui - meta.products), `UI counter ${ui} vs API ${meta.products} (tol ${tol})`).toBeLessThanOrEqual(tol);
});

test('stores: every store search renders products @smoke', async ({ page }) => {
  test.setTimeout(900_000);
  const meta = await fetchMeta();
  let slugs = [...new Set([...meta.stores.filter((s) => s.products > 0).map((s) => s.slug), 'amazon-eg'])];
  if (process.env.SMOKE_STORES) slugs = slugs.filter((s) => process.env.SMOKE_STORES!.split(',').includes(s));
  const failures: string[] = [];
  for (const slug of slugs) {
    await test.step(`store ${slug}`, async () => {
      try {
        await goto(page, `/search?store=${slug}`);
        const links = page.locator('a[href^="/p/"], a[href^="/product/"]');
        const empty = page.getByText('ملقيناش حاجة بالاسم ده').first();
        await expect
          .poll(async () => (await links.count()) > 0 || (await empty.isVisible().catch(() => false)), { timeout: 90_000 })
          .toBeTruthy();
        const n = await links.count();
        console.log(`[store ${slug}] product links: ${n}`);
        if (n === 0) {
          await page.screenshot({ path: `test-results/store-${slug}-empty.png` });
          failures.push(`${slug}: 0 products rendered`);
        }
      } catch (e) {
        await page.screenshot({ path: `test-results/store-${slug}-error.png` }).catch(() => {});
        const msg = `${slug}: ${(e as Error).message.split('\n')[0]}`;
        console.log(`[store ${slug}] ERROR ${msg}`);
        failures.push(msg);
      }
    });
  }
  expect(failures, `stores with no rendered products:\n${failures.join('\n')}`).toEqual([]);
});

test('product: Omar product page opens with a price @smoke', async ({ page }) => {
  await goto(page, `/p/${OMAR_PRODUCT}`);
  await expect(page.getByText(/حصلت لخبطة/)).toHaveCount(0);
  // Price rendered in EGP (formatEGP) — Arabic locale shows جنيه or ج.م
  await expect(page.getByText(/جنيه|ج\.م|EGP/).first()).toBeVisible({ timeout: 60_000 });
});

test('product: first search result opens @smoke', async ({ page }) => {
  await goto(page, '/search?store=kimo');
  const first = page.locator('a[href^="/p/"], a[href^="/product/"]').first();
  await expect(first).toBeVisible({ timeout: 60_000 });
  await dismissModal(page, 20_000);
  const href = await first.getAttribute('href');
  expect(href, 'product link href').toBeTruthy();
  await first.click().catch(() => {});
  const navigated = await page
    .waitForURL(/\/(p|product)\//, { timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  if (!navigated) await goto(page, href!); // same URL a user click produces
  await expect(page).toHaveURL(/\/(p|product)\//);
  await expect(page.getByText(/حصلت لخبطة/)).toHaveCount(0);
  await expect(page.getByText(/جنيه|ج\.م|EGP/).first()).toBeVisible({ timeout: 60_000 });
});

test('home: deals render on homepage @smoke', async ({ page }) => {
  await goto(page, '/');
  await expect(page.locator('a[href^="/p/"], a[href^="/product/"]').first()).toBeVisible({ timeout: 90_000 });
});

test('status: /status renders without crashing, even with partial API data @smoke', async ({ page }) => {
  // Regression — 2026-12-07 Omar's phone: /status showed TanStack Router's
  // «Something went wrong!» + «Cannot read properties of undefined (reading
  // 'toLocaleString')» and went fully blank. Root cause: /api/v6/failover
  // returned `replica: {error}` (no `products`) when the replica status timed
  // out. The page must never crash on a partial payload from any of its
  // sources (status summary, failover, d1 budget).
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await goto(page, '/status');
  await expect(page.getByText('Something went wrong!')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'نبض صفقة' })).toBeVisible({ timeout: 90_000 });
  // At least one status section renders (check rows, D1 budget, or failover card).
  await expect(page.getByText(/الموقع|قاعدة البيانات|الكتالوج|لوحة التحكم|ميزانية قاعدة البيانات|بيرد دلوقتي من/).first()).toBeVisible({ timeout: 90_000 });
  // No uncaught exception at any point during load/render.
  expect(errors, `page errors on /status:\n${errors.join('\n')}`).toEqual([]);
});
