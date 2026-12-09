import { describe, expect, it } from 'vitest';
import { MAX_URLS, productSitemapXml } from '../../functions-lib/sitemap';

describe('product sitemap xml', () => {
  it('lists /p/ urls with lastmod and drops malformed ids', () => {
    const xml = productSitemapXml([['pf7da23b429d2c886b37c', '2026-12-08'], ['bad', null], ['p00000000000000000001', null]]);
    expect(xml).toContain('<loc>https://safqaeg.pages.dev/p/pf7da23b429d2c886b37c</loc><lastmod>2026-12-08</lastmod>');
    expect(xml).toContain('<loc>https://safqaeg.pages.dev/p/p00000000000000000001</loc></url>');
    expect(xml).not.toContain('bad');
  });
  it('never exceeds the 50,000-url protocol limit', () => {
    const many = Array.from({ length: MAX_URLS + 10 }, (_, i) => [`p${i.toString(16).padStart(20, '0')}`, null] as const);
    expect(productSitemapXml(many).match(/<url>/g)).toHaveLength(MAX_URLS);
  });
});
