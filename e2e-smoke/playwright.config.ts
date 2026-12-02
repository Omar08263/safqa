// Zero Gate (ZG) smoke suite — verifies Safqa AS OMAR SEES IT (real browser, rendered DOM).
// Local VM runs: SMOKE_PROXY=http://127.0.0.1:18080 (proxy-shim.mjs) + CHROME_PATH=<chrome binary>.
// GitHub Actions: plain (playwright install chromium), no proxy.
import { defineConfig } from '@playwright/test';

const proxyServer = process.env.SMOKE_PROXY || '';
export default defineConfig({
  testDir: './tests',
  timeout: 120_000,
  expect: { timeout: 30_000 },
  retries: 1,
  workers: 2,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report' }],
    ['json', { outputFile: 'results.json' }],
  ],
  use: {
    baseURL: process.env.SMOKE_BASE_URL || 'https://safqaeg.pages.dev',
    // Bot UA passes the invite overlay by design (Gate.tsx BOT regex) so tests see the
    // same rendered app an unlocked user sees. A separate test verifies the gate itself.
    userAgent: 'SafqaSmokeBot/1.0 (zero-gate checks; +https://safqaeg.pages.dev)',
    ignoreHTTPSErrors: !!proxyServer,
    proxy: proxyServer ? { server: proxyServer } : undefined,
    launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    viewport: { width: 1280, height: 900 },
    locale: 'ar-EG',
  },
});
