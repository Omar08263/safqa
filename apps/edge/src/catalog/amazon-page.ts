// Amazon.eg on-demand product read, done honestly: identified as SafqaBot, robots.txt checked (strict, cached 24 h),
// at most 1 request / 3 s to Amazon, results cached 6 h, and a hard stop (circuit breaker) on any bot-check page.
// No UA spoofing, no headless browser, no proxies, no captcha solving, no retry around a block.
// Only public /dp/{ASIN} pages that robots.txt allows. Parsing is pure and unit-tested against saved fixtures.
import { edgeCacheGet, edgeCachePut } from '../infra/state';
import { outboundOk } from '../security/outbound';
import { type Env, parseJ } from '../util';

export const AMAZON_UA = 'SafqaBot/5.0 (+https://safqaeg.pages.dev/about; price comparison)';
const HOST = 'www.amazon.eg';
const SHORT = /^(amzn\.eu|amzn\.to|a\.co|amzn\.asia)$/i;
export const CACHE_S = 6 * 3600;
export const GAP_MS = 3000;
const DAILY_CAP = 400;
const BLOCK_S = 3600;

export interface AmazonProduct {
  asin: string; url: string; title: string; price: number; listPrice: number | null; currency: 'EGP'; image: string | null; inStock: boolean;
  /** buybox = the featured offer's price; lowest-new = "N new from X" (the page has no featured offer, so this is the cheapest other seller). */
  priceKind: 'buybox' | 'lowest-new'; fetchedAt: string;
}
export type AmazonResult =
  | { status: 'ok'; product: AmazonProduct; cached: boolean }
  | { status: 'robots' | 'blocked' | 'busy' | 'notfound' | 'noprice' | 'unsupported' | 'error'; message: string };

export const isAmazonHost = (h: string) => /(^|\.)amazon\.eg$/i.test(h) || SHORT.test(h);

// ---------------- pure parsing ----------------
const ENT: Record<string, string> = { amp: '&', quot: '"', lt: '<', gt: '>', apos: "'", nbsp: ' ' };
const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (ENT[e.toLowerCase()] ?? m)));
const text = (s: string) => decode(s.replace(/<script\b[^>]*>[\s\S]*?<\/script\b[^>]*>|<style\b[^>]*>[\s\S]*?<\/style\b[^>]*>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/[\u200e\u200f\u202a-\u202e]/g, '').replace(/\s+/g, ' ').trim();

/** "جنيه ‎35,999.00‎", "EGP 1,299", "١٢٣٤٫٥٠", "1.299,00" -> number. */
export function parsePrice(raw: string): number | null {
  let s = raw.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/٫/g, '.').replace(/٬/g, ',');
  s = s.replace(/[^\d.,]/g, '');
  if (!/\d/.test(s)) return null;
  const lastDot = s.lastIndexOf('.'); const lastCom = s.lastIndexOf(',');
  if (lastCom > lastDot && /^\d{1,2}$/.test(s.slice(lastCom + 1))) s = s.replace(/\./g, '').replace(',', '.'); // European decimal comma
  else s = s.replace(/,/g, '');
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** innerHTML of the <div id=…> by depth counting (cheap: no DOM). */
export function divById(html: string, id: string, max = 30000): string {
  const at = html.indexOf(`id="${id}"`);
  if (at < 0) return '';
  const start = html.lastIndexOf('<', at);
  const re = /<(\/?)div\b/g; re.lastIndex = start;
  let depth = 0; let m: RegExpExecArray | null;
  const stop = Math.min(html.length, start + max);
  while ((m = re.exec(html)) && m.index < stop) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return html.slice(start, html.indexOf('>', m.index) + 1);
  }
  return html.slice(start, stop);
}

/** Price spans inside one block: [{cls, value}] in document order. */
function pricesIn(block: string) {
  const out: { cls: string; value: number }[] = [];
  const re = /<span class="([^"]*\ba-price\b[^"]*)"[^>]*>\s*<span class="a-offscreen">((?:<span[^>]*>[^<]*<\/span>|[^<])*)<\/span>/g; let m: RegExpExecArray | null;
  while ((m = re.exec(block))) { const v = parsePrice(text(m[2]!)); if (v) out.push({ cls: m[1]!, value: v }); }
  return out;
}
const BUYBOX_BLOCKS = ['corePriceDisplay_desktop_feature_div', 'corePrice_feature_div', 'apex_desktop', 'price_inside_buybox', 'newBuyBoxPrice', 'priceblock_dealprice', 'priceblock_ourprice'];

export function parseAmazonPage(html: string, asinHint?: string): { product: Omit<AmazonProduct, 'fetchedAt' | 'url'> | null; reason?: 'noprice' | 'notproduct' } {
  const asin = html.match(/<input[^>]*id="ASIN"[^>]*value="([A-Z0-9]{10})"/)?.[1] ?? html.match(/id="ASIN"[^>]*>/)?.[0]?.match(/value="([A-Z0-9]{10})"/)?.[1] ?? asinHint ?? '';
  const pt = html.match(/<span[^>]*id="productTitle"[^>]*>([\s\S]*?)<\/span>/)?.[1];
  const titleTag = html.match(/<title[^>]*>([\s\S]*?)<\/title>/)?.[1];
  const title = pt ? text(pt) : titleTag ? text(titleTag).replace(/\s*:\s*Amazon\.eg.*$/i, '') : '';
  if (!asin || !title) return { product: null, reason: 'notproduct' };

  // 1) the featured offer (buy box): only the dedicated price blocks, never carousels / "customers also viewed" / bestsellers.
  let price: number | null = null; let listPrice: number | null = null; let priceKind: 'buybox' | 'lowest-new' = 'buybox';
  for (const id of BUYBOX_BLOCKS) {
    const ps = pricesIn(divById(html, id));
    const pay = ps.find((p) => !/a-text-price/.test(p.cls) && /priceToPay|apexPriceToPay/.test(p.cls)) ?? ps.find((p) => !/a-text-price/.test(p.cls));
    if (pay) { price = pay.value; listPrice = ps.find((p) => /a-text-price/.test(p.cls) && p.value > pay.value)?.value ?? null; break; }
  }
  // 2) no featured offer: "N new from X" is the cheapest other seller. Labelled as such.
  if (price == null) {
    const aod = html.indexOf('id="aod-ingress-link"');
    if (aod > 0) { const p = pricesIn(html.slice(aod, aod + 1500)).find((x) => !/a-text-price/.test(x.cls)); if (p) { price = p.value; priceKind = 'lowest-new'; } }
  }
  if (price == null) return { product: null, reason: 'noprice' };

  const av = text(divById(html, 'availability', 4000));
  let inStock = priceKind === 'lowest-new' ? true : /add-to-cart-button/.test(divById(html, 'desktop_buybox', 40000) + divById(html, 'buybox', 40000)) || !av;
  if (/غير متوفر|غير متاح|Currently unavailable|Out of stock/i.test(av)) inStock = false;
  else if (/متوفر|In stock|Only \d+ left|يتبقى|بقي/i.test(av)) inStock = true;

  const img = html.match(/<img[^>]*id="landingImage"[^>]*>/)?.[0] ?? '';
  let image = img.match(/data-old-hires="(https:[^"]+)"/)?.[1] ?? null;
  const dyn = img.match(/data-a-dynamic-image="([^"]+)"/)?.[1];
  if (!image && dyn) { try { const o = JSON.parse(decode(dyn)) as Record<string, [number, number]>; image = Object.entries(o).sort((a, b) => b[1][0] - a[1][0])[0]?.[0] ?? null; } catch { /* no image */ } }
  if (!image) image = img.match(/\ssrc="(https:\/\/[^"]+)"/)?.[1] ?? null;
  if (image && !/^https:\/\/([a-z0-9-]+\.)?(media-amazon|ssl-images-amazon)\.com\//i.test(image)) image = null;
  return { product: { asin, title: title.slice(0, 300), price, listPrice, currency: 'EGP', image, inStock, priceKind } };
}

export const isBotCheck = (status: number, html: string) =>
  status === 429 || status === 503 || status === 403 || /\/errors\/validateCaptcha|captchacharacters|Type the characters you see|api-services-support@amazon|Robot Check|اكتب الأحرف/i.test(html.slice(0, 200000));

/** ASIN from any amazon.eg product path. */
export const asinFromPath = (p: string) => p.match(/\/(?:dp|gp\/product|gp\/aw\/d|product)\/([A-Z0-9]{10})(?:[/?]|$)/i)?.[1]?.toUpperCase() ?? null;

// ---------------- polite fetching ----------------
const MSG = {
  robots: 'أمازون مانع قراءة الصفحة دي في robots.txt — مش هنقرأها.',
  blocked: 'أمازون ظهّر صفحة تحقق (أو رفض الطلب الآلي). وقفنا فورًا ومش هنحاول نتحايل — هنجرّب تاني بعد ساعة. تقدر تضيف المنتج بإضافة صفقة للمتصفح.',
  busy: 'بنقرأ من أمازون بمعدل مهذّب (طلب كل 3 ثواني). جرّب تاني بعد ثواني.',
  notfound: 'المنتج ده مش موجود على أمازون مصر.',
  noprice: 'المنتج ده مفيش له سعر ظاهر على أمازون دلوقتي (غير متوفر أو بدون عروض).',
  unsupported: 'الرابط ده مش رابط منتج من أمازون مصر (amazon.eg).',
  error: 'مقدرناش نقرا صفحة أمازون دلوقتي.',
} as const;
const res = (status: keyof typeof MSG): AmazonResult => ({ status, message: MSG[status] });

/** Strict robots check: 404 = no rules, any other failure = do not fetch. Cached 24 h. */
async function robotsAllows(u: URL): Promise<boolean> {
  const key = `robots-strict:${u.host}`;
  let txt = await edgeCacheGet<string>(key);
  if (txt === null) {
    const r = await fetch(`${u.origin}/robots.txt`, { headers: { 'user-agent': AMAZON_UA }, signal: AbortSignal.timeout(8_000) }).catch(() => null);
    if (!r) return false;
    if (r.status === 404 || r.status === 410) txt = '';
    else if (r.ok) txt = (await r.text()).slice(0, 60000);
    else return false;
    await edgeCachePut(key, txt, 86400);
  }
  let active = false; let best: { allow: boolean; len: number } | null = null;
  const path = u.pathname + u.search;
  for (const raw of txt.split(/\r?\n/)) {
    const m = raw.replace(/#.*/, '').trim().match(/^([a-z-]+)\s*:\s*(.*)$/i); if (!m) continue;
    const k = m[1]!.toLowerCase(); const v = m[2]!.trim();
    if (k === 'user-agent') { active = v === '*' || /safqabot/i.test(v); continue; }
    if (!active || (k !== 'allow' && k !== 'disallow') || !v || v.length > 128) continue;
    const norm = v.replace(/\*+/g, '*');
    if ((norm.match(/\*/g) || []).length > 4) continue;
    const re = new RegExp('^' + norm.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
    if (re.test(path) && (!best || v.length > best.len)) best = { allow: k === 'allow', len: v.length };
  }
  return best ? best.allow : true;
}

let lastAt = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Global gate: 1 request / 3 s (waits out a short remaining gap instead of failing) and a daily cap, shared through KV (one write per request). */
async function gate(env: Env): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const now = Date.now();
    const day = new Date(now).toISOString().slice(0, 10);
    const g = parseJ<{ t?: number; d?: string; n?: number }>(await env.KV.get('amz:gate').catch(() => null), {});
    const wait = Math.max(GAP_MS - (now - lastAt), g.t ? GAP_MS - (now - g.t) : 0);
    if (wait > 0) { if (attempt === 0 && wait <= GAP_MS) { await sleep(wait + 50); continue; } return false; }
    const n = g.d === day ? (g.n ?? 0) : 0;
    if (n >= DAILY_CAP) return false;
    lastAt = now;
    await env.KV.put('amz:gate', JSON.stringify({ t: now, d: day, n: n + 1 }), { expirationTtl: 172800 }).catch(() => undefined);
    return true;
  }
  return false;
}

/** Fetch one Amazon-hosted URL (manual redirects, same family only). Returns the final Response or a result. */
async function get(env: Env, url: string, follow = true): Promise<Response | AmazonResult> {
  let cur = url;
  for (let hop = 0; hop < 3; hop++) {
    const u = new URL(cur);
    if (!outboundOk(u) || !isAmazonHost(u.hostname)) return res('unsupported');
    if (!(await robotsAllows(u))) return res('robots');
    if (!(await gate(env))) return res('busy');
    const r = await fetch(u.toString(), { headers: { 'user-agent': AMAZON_UA, accept: 'text/html', 'accept-language': 'ar,en;q=0.8' }, redirect: 'manual', signal: AbortSignal.timeout(8_000) }).catch(() => null);
    if (!r) return res('error');
    if (follow && r.status >= 300 && r.status < 400) { const loc = r.headers.get('location'); if (!loc) return res('error'); cur = new URL(loc, cur).toString(); continue; }
    return r;
  }
  return res('error');
}
const isResult = (x: Response | AmazonResult): x is AmazonResult => !(x instanceof Response);

/** Resolve a pasted amazon.eg / amzn.eu / amzn.to link to an ASIN (short links cost one gated request, cached 24 h). */
export async function resolveAsin(env: Env, raw: string): Promise<{ asin: string } | AmazonResult> {
  let u: URL; try { u = new URL(raw); } catch { return res('unsupported'); }
  if (/(^|\.)amazon\.eg$/i.test(u.hostname)) { const a = asinFromPath(u.pathname); return a ? { asin: a } : res('unsupported'); }
  if (!SHORT.test(u.hostname)) return res('unsupported');
  const ck = `amz:s:${u.host}${u.pathname}`;
  const hit = await env.KV.get(ck).catch(() => null);
  if (hit) return { asin: hit };
  const r = await get(env, u.toString().replace(/\?.*$/, ''), false); // one request: read the Location header, do not follow
  if (isResult(r)) return r;
  void r.body?.cancel();
  const loc = r.status >= 300 && r.status < 400 ? r.headers.get('location') : null;
  let fin: URL | null = null; try { fin = loc ? new URL(loc, u) : null; } catch { /* bad Location */ }
  const a = fin && /(^|\.)amazon\.eg$/i.test(fin.hostname) ? asinFromPath(fin.pathname) : null;
  if (!a) return res('unsupported');
  await env.KV.put(ck, a, { expirationTtl: 86400 }).catch(() => undefined);
  return { asin: a };
}

export async function fetchProduct(env: Env, asin: string): Promise<AmazonResult> {
  const ck = `amz:p:${asin}`;
  const hit = await env.KV.get(ck).catch(() => null);
  if (hit) { try { const j = JSON.parse(hit) as AmazonResult; if (j.status === 'ok') return { ...j, cached: true }; return j; } catch { /* refetch */ } }
  if (await env.KV.get('amz:blocked').catch(() => null)) return res('blocked'); // circuit breaker: do not touch Amazon while open
  const r = await get(env, `https://${HOST}/dp/${asin}`);
  if (isResult(r)) return r;
  const html = (await r.text().catch(() => '')).slice(0, 3_000_000);
  if (isBotCheck(r.status, html)) { await env.KV.put('amz:blocked', new Date().toISOString(), { expirationTtl: BLOCK_S }).catch(() => undefined); return res('blocked'); }
  if (r.status === 404 || r.status === 410) { await env.KV.put(ck, JSON.stringify(res('notfound')), { expirationTtl: CACHE_S }).catch(() => undefined); return res('notfound'); }
  if (!r.ok) return res('error');
  const p = parseAmazonPage(html, asin);
  if (!p.product) { const out = res(p.reason === 'noprice' ? 'noprice' : 'error'); if (p.reason === 'noprice') await env.KV.put(ck, JSON.stringify(out), { expirationTtl: CACHE_S }).catch(() => undefined); return out; }
  const out: AmazonResult = { status: 'ok', cached: false, product: { ...p.product, asin, url: `https://${HOST}/dp/${asin}`, fetchedAt: new Date().toISOString() } };
  await env.KV.put(ck, JSON.stringify(out), { expirationTtl: CACHE_S }).catch(() => undefined);
  return out;
}
