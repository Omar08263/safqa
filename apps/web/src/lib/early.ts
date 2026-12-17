// LCP: on a product deep link, start the product request (and then its hero photo) before the router
// and page code download. useV5Product picks the in-flight promise up instead of asking again.
import { EDGE_URL } from './auth-tokens';

/** Same sizing rule as RemoteThumb (Shopify CDN resizes on the fly). */
export const imgSrc = (u?: string | null, w = 400) => {
  if (!u) return null;
  u = u.replace(/^http:\/\//i, 'https://'); // kimostore & co: http answers 500, https works
  if (/cdn\.shopify\.com/.test(u)) return u.includes('?') ? `${u}&width=${w}` : `${u}?width=${w}`;
  // 2026-12-17: card-size variants on other CDNs that resize on the fly (noon width=, IKEA _s4 = 500 px, Jumia fit-in).
  if (/(^|\/\/)f\.nooncdn\.com\//.test(u) && /[?&]width=\d+/.test(u)) return u.replace(/([?&]width=)\d+/, `$1${w}`);
  if (/^https:\/\/www\.ikea\.com\/.*_s[5-9]\.(jpe?g|png|webp)(\?.*)?$/i.test(u)) return u.replace(/_s[5-9]\.(jpe?g|png|webp)/i, '_s4.$1');
  if (/^https:\/\/[a-z]+\.jumia\.is\/unsafe\/fit-in\/\d+x\d+\//.test(u)) return u.replace(/fit-in\/\d+x\d+/, `fit-in/${w}x${w}`);
  return u;
};

/**
 * Smaller copy to try first for hosts without resize params: WordPress uploads usually ship a
 * -300x300 thumbnail (almicrophone.net PNG 468 KB → 129 KB). Not guaranteed to exist, so callers
 * fall back to imgSrc() when it errors (see useCardImage).
 */
export const imgSmall = (u?: string | null, w = 400): string | null => {
  const base = imgSrc(u, w);
  if (!base || w > 400) return base;
  const m = /^(https:\/\/[^/]+\/wp-content\/uploads\/.+)\.(jpe?g|png|webp)(\?.*)?$/i.exec(base);
  if (!m || /-\d+x\d+$/.test(m[1]!)) return base;
  return `${m[1]}-300x300.${m[2]}${m[3] ?? ''}`;
};

// Card images that failed in this session: never requested again (no repeat 404s), so the placeholder shows at once.
const failedImgs = new Set<string>();
export const imgFailed = (u?: string | null) => !!u && failedImgs.has(u);
export const markImgFailed = (u?: string | null) => { if (u) failedImgs.add(u); };

const early = new Map<string, Promise<unknown>>();

export function startEarlyProduct(pathname: string) {
  const m = /^\/p\/(p[0-9a-f]{20})\/?$/.exec(pathname);
  if (!m) return;
  const id = m[1]!;
  const p = fetch(`${EDGE_URL}/api/v5/product/${id}`, { headers: { accept: 'application/json' } })
    .then((r) => { if (!r.ok) throw new Error(`v5 ${r.status}`); return r.json(); })
    .then((j: { image?: string | null }) => {
      const src = imgSrc(j.image, 800);
      if (src) { const l = document.createElement('link'); l.rel = 'preload'; l.as = 'image'; l.href = src; l.setAttribute('fetchpriority', 'high'); l.referrerPolicy = 'no-referrer'; document.head.appendChild(l); }
      return j;
    });
  p.catch(() => early.delete(id));
  early.set(id, p);
}

/** One-shot: the first caller for this id gets the early promise. */
export function takeEarly<T>(id: string): Promise<T> | null {
  const p = early.get(id);
  if (!p) return null;
  early.delete(id);
  return p as Promise<T>;
}
