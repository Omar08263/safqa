/**
 * Prepare fetched storefront HTML for MarkItDown / the LLM path.
 *
 * JSON-LD is parsed from the original page in `parseJsonLdOffer`. This
 * cleanup is only for compact readable text: drop nav chrome, start at the
 * product H1 when one exists, and strip media that turns into bulky image
 * markdown. On a captured Noon product page this cut about 98% of the
 * characters sent to the model while keeping the title and price.
 */

const CHROME_TAGS = ['script', 'style', 'noscript', 'svg', 'iframe', 'header', 'nav', 'footer', 'aside', 'picture'] as const;
const MEDIA_OPEN = /<(?:img|source|video|audio|canvas)\b[^>]*>/gi;
const MEDIA_CLOSE = /<\/(?:img|source|video|audio|canvas|picture)\b[^>]*>/gi;

function stripComments(input: string): string {
  let out = '';
  let i = 0;
  while (i < input.length) {
    const start = input.indexOf('<!--', i);
    if (start < 0) {
      out += input.slice(i);
      break;
    }
    out += input.slice(i, start);
    const end = input.indexOf('-->', start + 4);
    if (end < 0) break;
    i = end + 3;
  }
  return out;
}

function stripPairedTag(input: string, tag: string): string {
  const lower = input.toLowerCase();
  const openPrefix = `<${tag}`;
  const closePrefix = `</${tag}`;
  let out = '';
  let i = 0;
  while (i < input.length) {
    const start = lower.indexOf(openPrefix, i);
    if (start < 0) {
      out += input.slice(i);
      break;
    }
    const nextChar = lower[start + openPrefix.length] ?? '';
    if (nextChar && !/[\s/>]/.test(nextChar)) {
      out += input.slice(i, start + openPrefix.length);
      i = start + openPrefix.length;
      continue;
    }
    out += input.slice(i, start);
    const closeStart = lower.indexOf(closePrefix, start + openPrefix.length);
    if (closeStart < 0) break;
    const closeEnd = lower.indexOf('>', closeStart + closePrefix.length);
    if (closeEnd < 0) break;
    i = closeEnd + 1;
  }
  return out;
}

/** Remove chrome and media that bloat an LLM prompt but do not carry the listing. */
export function stripHtmlNoise(html: string): string {
  let cur = html;
  let prev = '';
  for (let pass = 0; pass < 4 && cur !== prev; pass++) {
    prev = cur;
    cur = stripComments(cur);
    for (const tag of CHROME_TAGS) cur = stripPairedTag(cur, tag);
    cur = cur.replace(MEDIA_OPEN, '').replace(MEDIA_CLOSE, '');
  }
  return cur;
}

/**
 * Drop everything before the first product heading. Noon and similar
 * storefronts put a large nav/search shell ahead of the H1, even when it
 * is not wrapped in <nav> or <header>.
 */
export function startFromProductHeading(html: string): string {
  const match = /<h1\b/i.exec(html);
  if (!match) return html;
  return `<!doctype html><html><body>${html.slice(match.index)}</body></html>`;
}

/** HTML that MarkItDown should see: heading-first, without nav/media noise. */
export function prepareHtmlForMarkdown(html: string): string {
  return stripHtmlNoise(startFromProductHeading(html));
}
