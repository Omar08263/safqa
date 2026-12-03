// ZG AFTER (homepage fix 2026-12-03): amazon/noon on homepage + chips with counts + neighbors.
// Same user pattern as zg-before-*.mjs: CHROME_PATH + proxy 127.0.0.1:18080 + SafqaSmokeBot UA.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const EVIDENCE = '/home/hatch/workspace/goals/safqa-price-engine/hidden_files/scale-fix-20261203/evidence-after';
const BASE = 'https://safqaeg.pages.dev';
const exe = process.env.CHROME_PATH || '/home/hatch/workspace/craft_test/chrome-linux64/chrome';
fs.mkdirSync(EVIDENCE, { recursive: true });
const logLines = [];
function log(s) { console.log(s); logLines.push(s); }
const results = {};

const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox', '--disable-gpu'] });
const ctx = await browser.newContext({
  userAgent: 'SafqaSmokeBot/1.0 (zero-gate checks; +https://safqaeg.pages.dev)',
  ignoreHTTPSErrors: true,
  proxy: { server: 'http://127.0.0.1:18080' },
  viewport: { width: 1280, height: 900 },
  locale: 'ar-EG',
});
const page = await ctx.newPage();
page.setDefaultTimeout(90000);
await page.addInitScript(() => {
  try {
    for (const k of ['safqa.welcome.v3', 'safqa.welcome.v4', 'safqa.welcome.v5']) localStorage.setItem(k, 'true');
    localStorage.setItem('safqa.whatsnew.seen.v1', '"5.3.0"');
  } catch {}
});

async function dismissModal(p) {
  for (let i = 0; i < 8; i++) {
    const close = p.locator('button', { hasText: 'اقفل' }).first();
    const x = p.locator('[aria-label="اعرف الجديد في صفقة"] button').first();
    const dialog = p.locator('div[role="dialog"][aria-modal="true"]:not([aria-label="بوابة صفقة"])').first();
    try {
      if (await close.isVisible({ timeout: 1500 })) { await close.click(); await p.waitForTimeout(800); }
      else if (await x.isVisible({ timeout: 800 })) { await x.click(); await p.waitForTimeout(800); }
      else if (await dialog.isVisible({ timeout: 800 })) {
        await p.keyboard.press('Escape').catch(() => {});
        await p.waitForTimeout(600);
        await p.getByText('تخطي', { exact: true }).first().click().catch(() => {});
        await p.waitForTimeout(600);
      } else break;
    } catch { break; }
  }
  await p.keyboard.press('Escape').catch(() => {});
}
async function gotoUser(url, waitMs = 3500) {
  const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForTimeout(waitMs);
  await dismissModal(page);
  await page.waitForTimeout(1500);
  return resp;
}
async function scrollAll() {
  await page.evaluate(async () => {
    const h = document.body.scrollHeight;
    for (let y = 0; y < h; y += 700) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 250)); }
    window.scrollTo(0, 0);
  });
  await page.waitForTimeout(1500);
}

// ---- 1) Homepage ----
log('=== HOMEPAGE AFTER ===');
const homeResp = await gotoUser(BASE + '/');
await scrollAll();
const home = await page.evaluate(() => {
  const txt = (el) => (el ? (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim() : '');
  const body = document.body.innerText || '';
  const counter = (body.match(/بنتابع[^\n]{0,90}/) || [''])[0];
  const all = [...document.querySelectorAll('h2, a[href^="/p/"], a[href^="/product/"]')];
  let section = '(before first h2)';
  const rows = [];
  const seen = new Set();
  for (const el of all) {
    if (el.tagName === 'H2') { section = txt(el); continue; }
    const href = el.getAttribute('href') || '';
    if (seen.has(href)) continue;
    seen.add(href);
    const img = el.querySelector('img');
    const parentTxt = el.parentElement ? txt(el.parentElement).slice(0, 320) : '';
    rows.push({ href, section, own: txt(el).slice(0, 260), parentTxt, imgAlt: img ? (img.getAttribute('alt') || '') : '' });
  }
  const chips = [...document.querySelectorAll('a[href*="store="]')].map((a) => ({ href: a.getAttribute('href'), text: txt(a) }));
  return {
    counter, rows, chips,
    serverBanner: /سيرفر غير متاح|حصلت لخبطة/.test(body),
    title: document.title,
  };
});
results.home = { http: homeResp ? homeResp.status() : null, counter: home.counter, serverBanner: home.serverBanner, uniqueProducts: home.rows.length };
log(`HTTP=${results.home.http} COUNTER=${home.counter} UNIQUE_PRODUCTS=${home.rows.length} SERVER_BANNER=${home.serverBanner}`);
const amz = home.rows.filter((r) => /أمازون|amazon/i.test(r.own + r.imgAlt + r.parentTxt));
const noon = home.rows.filter((r) => /نون|noon/i.test(r.own + r.imgAlt + r.parentTxt));
results.home.amazon = amz.map((r) => ({ href: r.href, section: r.section, own: r.own }));
results.home.noon = noon.map((r) => ({ href: r.href, section: r.section, own: r.own }));
log(`AMAZON_ON_HOME: ${amz.length}`);
amz.forEach((r) => log(`  AMZ href=${r.href} section=${r.section} own=${r.own}`));
log(`NOON_ON_HOME: ${noon.length}`);
noon.forEach((r) => log(`  NOON href=${r.href} section=${r.section} own=${r.own}`));
const amzChip = home.chips.find((c) => /amazon-eg/.test(c.href || ''));
const noonChip = home.chips.find((c) => /store=noon/.test(c.href || ''));
results.chips = { total: home.chips.length, amazon: amzChip || null, noon: noonChip || null };
log(`CHIPS total=${home.chips.length} amazon=${JSON.stringify(amzChip)} noon=${JSON.stringify(noonChip)}`);
fs.writeFileSync(path.join(EVIDENCE, 'homepage-cards-after.txt'),
  home.rows.map((r, i) => `[${i}] section=${r.section} href=${r.href} own=${r.own} imgAlt=${r.imgAlt}`).join('\n'), 'utf8');
await page.screenshot({ path: path.join(EVIDENCE, 'homepage-top-after.png') });
await page.screenshot({ path: path.join(EVIDENCE, 'homepage-fullpage-after.png'), fullPage: true });
log('SCREENSHOTS: homepage-top-after.png homepage-fullpage-after.png');

// ---- 2) Neighbors: store search amazon/noon/kimo (48) ----
results.search = {};
for (const slug of ['amazon-eg', 'noon', 'kimo']) {
  await gotoUser(`${BASE}/search?store=${slug}`);
  for (let i = 0; i < 20; i++) {
    const n = await page.locator('a[href^="/p/"], a[href^="/product/"]').count();
    if (n > 0) break;
    await page.waitForTimeout(2000);
  }
  const s = await page.evaluate(() => {
    const body = document.body.innerText || '';
    const m = body.match(/(\d+)\s*نتيجة/);
    const links = new Set([...document.querySelectorAll('a[href^="/p/"], a[href^="/product/"]')].map((a) => a.getAttribute('href')));
    return { countText: m ? m[1] : null, links: links.size, zero: /0 نتيجة|ملقيناش/.test(body), first: [...links][0] || null };
  });
  results.search[slug] = s;
  log(`SEARCH ${slug}: countText=${s.countText} links=${s.links} zero=${s.zero} first=${s.first}`);
  await page.screenshot({ path: path.join(EVIDENCE, `store-${slug}-after.png`) });
}

// ---- 3) Neighbors: product page from amazon + noon first results ----
results.product = {};
for (const slug of ['amazon-eg', 'noon']) {
  const first = results.search[slug]?.first;
  if (!first) { results.product[slug] = null; continue; }
  const resp = await gotoUser(BASE + first, 4000);
  const p = await page.evaluate(() => {
    const body = document.body.innerText || '';
    const price = (body.match(/[\d,]+\s*ج\.م/) || [''])[0];
    return { h1: (document.querySelector('h1')?.innerText || '').slice(0, 80), price, bad: /سيرفر غير متاح|حصلت لخبطة/.test(body) };
  });
  results.product[slug] = { http: resp ? resp.status() : null, href: first, ...p };
  log(`PRODUCT ${slug}: http=${results.product[slug].http} h1=${p.h1} price=${p.price} bad=${p.bad}`);
  await page.screenshot({ path: path.join(EVIDENCE, `product-from-${slug}-after.png`) });
}

// ---- 4) Neighbors: /live no banner ----
const liveResp = await gotoUser(BASE + '/live', 4000);
const live = await page.evaluate(() => {
  const body = document.body.innerText || '';
  return { banner: /سيرفر غير متاح|حصلت لخبطة/.test(body), text: body.slice(0, 200).replace(/\s+/g, ' ') };
});
results.live = { http: liveResp ? liveResp.status() : null, ...live };
log(`LIVE http=${results.live.http} banner=${live.banner}`);
await page.screenshot({ path: path.join(EVIDENCE, 'live-after.png') });

fs.writeFileSync(path.join(EVIDENCE, 'results-after.json'), JSON.stringify(results, null, 1), 'utf8');
fs.writeFileSync(path.join(EVIDENCE, 'results-after.txt'), logLines.join('\n'), 'utf8');
await browser.close();
log('DONE after');
