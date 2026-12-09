// 🗺️ /sitemap-products/<0-7>.xml — product URLs for search engines (the static /sitemap.xml index lists the 8 shards).
// Reads the edge's cached /api/v6/sitemap/<n> (one range scan per shard per day); never writes.
import { productSitemapXml } from '../../functions-lib/sitemap';

const API = 'https://safqa-api.safqaeg.workers.dev';

export const onRequestGet = async (ctx: { params: { n: string } }) => {
  const n = Number.parseInt(String(ctx.params.n ?? '').replace(/\.xml$/, ''), 10);
  if (!Number.isInteger(n) || n < 0 || n > 7) return new Response('not found', { status: 404 });
  try {
    const r = await fetch(`${API}/api/v6/sitemap/${n}`, { cf: { cacheTtl: 3600, cacheEverything: true } } as RequestInit);
    if (!r.ok) throw new Error(`api ${r.status}`);
    const body = (await r.json()) as { ids?: [string, string | null][] };
    if (!body.ids?.length) throw new Error('empty');
    return new Response(productSitemapXml(body.ids), { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
  } catch {
    // 503 (not an empty urlset) so a crawler retries instead of believing the shard is empty.
    return new Response('sitemap temporarily unavailable', { status: 503, headers: { 'retry-after': '600', 'cache-control': 'no-store' } });
  }
};
