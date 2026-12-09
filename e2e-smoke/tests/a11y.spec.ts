// Accessibility (axe-core, WCAG 2.0/2.1 A + AA) on every public route — Wave 2, 2026-12-09.
// Gate: a NEW critical violation fails the run. Serious/moderate ones are attached as JSON evidence and
// listed in the log so they can be burned down; KNOWN holds today's accepted findings (rule ids per route)
// so the gate catches regressions without blocking on pre-existing debt.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const ROUTES = ['/', '/hot', '/search?q=iphone', '/p/p7d0c07da6f06a99e6a29', '/whats-new', '/news', '/stores', '/compare', '/coupons', '/drops', '/watchlist', '/alerts', '/tools', '/toolbox', '/chat', '/live', '/community', '/agents', '/status', '/login', '/privacy', '/terms'];
const KNOWN: Record<string, string[]> = {};

async function settle(page: import('@playwright/test').Page) {
  await page.waitForTimeout(3500);
  for (let i = 0; i < 4; i++) await page.keyboard.press('Escape').catch(() => undefined); // What's New / sheets
  await page.waitForTimeout(600);
}

for (const route of ROUTES) {
  test(`a11y ${route} @a11y`, async ({ page }, info) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(route, { waitUntil: 'domcontentloaded' });
    await settle(page);
    const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    const v = res.violations.map((x) => ({ id: x.id, impact: x.impact, nodes: x.nodes.length, help: x.help, sample: x.nodes[0]?.target?.join(' ')?.slice(0, 140) }));
    await info.attach('axe.json', { body: JSON.stringify(v, null, 1), contentType: 'application/json' });
    for (const x of v) console.log(`[${route}] ${x.impact} ${x.id} ×${x.nodes} — ${x.help} @ ${x.sample}`);
    const known = new Set(KNOWN[route] ?? []);
    const newCritical = v.filter((x) => x.impact === 'critical' && !known.has(x.id)).map((x) => `${x.id} @ ${x.sample}`);
    expect(newCritical, `new critical a11y violations on ${route}`).toEqual([]);
  });
}
