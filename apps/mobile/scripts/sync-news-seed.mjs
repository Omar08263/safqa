// Copies the shared bulletin seed (packages/shared/src/news-seed.json) next to the app so the app bundles it offline
// (this app has its own lockfile and Metro root, so it cannot import from ../../packages). Checked by apps/edge/src/news/news.test.ts.
import { copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
copyFileSync(here('../../../packages/shared/src/news-seed.json'), here('../src/lib/news-seed.json'));
console.log('synced news-seed.json');
