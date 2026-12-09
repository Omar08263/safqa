// Renders a sitemaps.org <urlset> for one product shard. Pure (unit-tested): the Pages Function only fetches + wraps.
export const SITE = 'https://safqaeg.pages.dev';
export const MAX_URLS = 50_000; // sitemaps.org protocol limit per file

export function productSitemapXml(ids: ReadonlyArray<readonly [string, string | null]>): string {
  const rows = ids
    .filter(([id]) => /^p[0-9a-f]{20}$/.test(id))
    .slice(0, MAX_URLS)
    .map(([id, at]) => `  <url><loc>${SITE}/p/${id}</loc>${at && /^\d{4}-\d{2}-\d{2}$/.test(at) ? `<lastmod>${at}</lastmod>` : ''}</url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join('\n')}\n</urlset>\n`;
}
