// Pure policy: badge criteria, perks per tier, the strike ladder and URL reputation. Unit-tested, no env.

export type BadgeTier = 'user' | 'store' | 'official';
export const BADGE_TIERS: Record<BadgeTier, { ar: string; color: string; desc: string }> = {
  user: { ar: 'عضو موثّق', color: 'blue', desc: 'حساب حقيقي، قديم، ومشاركاته مفيدة ومن غير مخالفات' },
  store: { ar: 'متجر موثّق', color: 'gold', desc: 'متجر أو علامة تجارية أثبتت ملكية الدومين بتاعها' },
  official: { ar: 'فريق صفقة', color: 'grey', desc: 'حساب رسمي من فريق صفقة' },
};

export interface Perks { uploadsPerDay: number; maxImageBytes: number; video: boolean; maxVideoBytes: number; priority: boolean; highlight: boolean; earlyAccess: boolean; customTheme: boolean; filesPerPost: number }
export function perksFor(tier: BadgeTier | null): Perks {
  if (tier === 'official') return { uploadsPerDay: 60, maxImageBytes: 4_000_000, video: true, maxVideoBytes: 8_000_000, priority: true, highlight: true, earlyAccess: true, customTheme: true, filesPerPost: 6 };
  if (tier === 'store') return { uploadsPerDay: 30, maxImageBytes: 3_000_000, video: true, maxVideoBytes: 8_000_000, priority: true, highlight: true, earlyAccess: true, customTheme: true, filesPerPost: 6 };
  if (tier === 'user') return { uploadsPerDay: 15, maxImageBytes: 2_500_000, video: true, maxVideoBytes: 6_000_000, priority: true, highlight: true, earlyAccess: true, customTheme: true, filesPerPost: 4 };
  return { uploadsPerDay: 3, maxImageBytes: 1_500_000, video: false, maxVideoBytes: 0, priority: false, highlight: false, earlyAccess: false, customTheme: false, filesPerPost: 2 };
}

export const PROFILE_THEMES = [
  { id: 'nile', ar: 'النيل', from: '#0ea5e9', to: '#1e3a8a' },
  { id: 'gold', ar: 'دهبي', from: '#f59e0b', to: '#92400e' },
  { id: 'emerald', ar: 'زمردي', from: '#10b981', to: '#064e3b' },
  { id: 'sunset', ar: 'غروب', from: '#f97316', to: '#be123c' },
  { id: 'night', ar: 'ليل القاهرة', from: '#6366f1', to: '#0f172a' },
  { id: 'rose', ar: 'وردي', from: '#ec4899', to: '#701a75' },
] as const;

export interface CriteriaInput { contactVerified: boolean; ageDays: number; xp: number; published: number; rejected90: number; penalties30: number; strikes90: number }
export interface Criterion { id: string; ar: string; ok: boolean; have: string; need: string }
export const MIN_AGE_DAYS = 14;
export const MIN_SCORE = 60;

/** Quality score 0..100 from activity and clean history (cheap inputs only — no table scans). */
export function qualityScore(c: CriteriaInput): number {
  const activity = Math.min(45, Math.log10(1 + Math.max(0, c.xp)) * 18);
  const contrib = Math.min(35, c.published * 7);
  const age = Math.min(20, c.ageDays / 3);
  const penalty = c.rejected90 * 12 + c.penalties30 * 15 + c.strikes90 * 15;
  return Math.max(0, Math.min(100, Math.round(activity + contrib + age - penalty)));
}
export function evaluate(c: CriteriaInput): { eligible: boolean; score: number; criteria: Criterion[] } {
  const score = qualityScore(c);
  const criteria: Criterion[] = [
    { id: 'contact', ar: 'إيميل أو موبايل متأكد منه', ok: c.contactVerified, have: c.contactVerified ? 'متأكد ✓' : 'مش متأكد', need: 'ادخل بحساب Google (الإيميل بيتأكد تلقائيًا)' },
    { id: 'age', ar: `عمر الحساب ${MIN_AGE_DAYS} يوم على الأقل`, ok: c.ageDays >= MIN_AGE_DAYS, have: `${Math.floor(c.ageDays)} يوم`, need: `${MIN_AGE_DAYS} يوم` },
    { id: 'quality', ar: 'جودة المشاركات', ok: score >= MIN_SCORE, have: `${score}/100`, need: `${MIN_SCORE}/100` },
    { id: 'clean', ar: 'من غير مخالفات آخر 30 يوم', ok: c.penalties30 === 0 && c.strikes90 === 0, have: c.penalties30 + c.strikes90 ? `${c.penalties30 + c.strikes90} مخالفة` : 'نضيف ✓', need: 'صفر' },
  ];
  return { eligible: criteria.every((x) => x.ok), score, criteria };
}

// ---------- strike ladder (rejected uploads) ----------
export type StrikeAction = 'warning' | 'cooldown' | 'mute' | 'revoke';
export interface StrikeStep { level: number; action: StrikeAction; hours: number; ar: string; proposeBan: boolean }
/** level = number of active (not appeal-accepted) strikes in the last 90 days, including this one. */
export function strikeStep(level: number): StrikeStep {
  if (level <= 1) return { level, action: 'warning', hours: 0, ar: 'إنذار رسمي', proposeBan: false };
  if (level === 2) return { level, action: 'cooldown', hours: 72, ar: 'إيقاف الرفع 3 أيام', proposeBan: false };
  if (level === 3) return { level, action: 'mute', hours: 24, ar: 'كتم 24 ساعة', proposeBan: false };
  return { level, action: 'revoke', hours: 0, ar: 'سحب شارة التوثيق ووقف الرفع 30 يوم', proposeBan: level >= 5 };
}
/** Severe violations (sexual content, scam/phishing, illegal goods) jump straight to the mute step. */
export function strikeLevelFor(active: number, severe: boolean): number {
  return severe ? Math.max(active + 1, 3) : active + 1;
}

// ---------- URL reputation (offline, no paid API) ----------
export const KNOWN_STORES = [
  'amazon.eg', 'noon.com', 'jumia.com.eg', 'btech.com', '2b.com.eg', 'elarabygroup.com', 'raneen.com', 'carrefouregypt.com', 'cairosales.com',
  'dubaiphone.net', 'select.eg', 'sharafdg.com', 'tradeline-stores.com', 'compumarts.com', 'sigma-computer.com', 'elbadrgroupeg.store', 'kimostore.net',
  'hyperone.com.eg', 'spinneys-egypt.com', 'gourmetegypt.com', 'seoudisupermarket.com', 'talabat.com', 'breadfast.com', 'ikea.com', 'homecentre.com',
  'defacto.com.eg', 'lcwaikiki.eg', 'shein.com', 'nike.com', 'adidas.com.eg', 'apple.com', 'samsung.com', 'xiaomi.com', 'oppo.com', 'mi.com', 'vodafone.com.eg',
  'orange.eg', 'etisalat.eg', 'we.com.eg', 'el-dawlia.com', 'fresh.com.eg', 'tornado.com.eg', 'zara.com', 'hm.com', 'centrepoint.com', 'max-fashion.com',
];
const SHORTENERS = /(^|\.)(bit\.ly|tinyurl\.com|t\.co|cutt\.ly|is\.gd|rb\.gy|shorturl\.at|ow\.ly|tiny\.cc|s\.id|rebrand\.ly|goo\.su|t\.ly|v\.gd)$/;
const BAD_TLD = /\.(zip|mov|xyz|top|click|country|kim|gq|tk|ml|cf|ga|work|rest|cam|loan|men|quest)$/;
const BRANDS = ['amazon', 'noon', 'jumia', 'btech', 'carrefour', 'instapay', 'vodafone', 'fawry', 'paymob', 'paypal', 'apple', 'samsung', 'safqa', 'cib', 'banquemisr', 'nbe'];
const PAY_WORDS = /(login|signin|verify|wallet|otp|password|account-?update|secure|bank|card|refund|gift|prize|free-?iphone)/i;

export interface UrlVerdict { url: string; host: string; verdict: 'trusted' | 'unknown' | 'suspicious' | 'malicious'; reasons: string[] }
function deleet(s: string) { return s.replace(/0/g, 'o').replace(/1/g, 'l').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't').replace(/rn/g, 'm').replace(/vv/g, 'w'); }
export function urlReputation(raw: string): UrlVerdict {
  let u: URL;
  try { u = new URL(raw.startsWith('http') ? raw : `https://${raw}`); } catch { return { url: raw, host: '', verdict: 'suspicious', reasons: ['رابط مش مفهوم'] }; }
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  const reasons: string[] = [];
  let bad = 0;
  if (KNOWN_STORES.some((d) => host === d || host.endsWith(`.${d}`))) {
    if (u.protocol !== 'https:') reasons.push('مش https');
    return { url: u.toString(), host, verdict: reasons.length ? 'unknown' : 'trusted', reasons };
  }
  if (u.protocol !== 'https:') { reasons.push('مش https'); bad += 1; }
  if (/^[\d.]+$/.test(host) || host.startsWith('[')) { reasons.push('عنوان IP بدل اسم موقع'); bad += 3; }
  if (host.includes('xn--')) { reasons.push('حروف مموّهة (punycode)'); bad += 3; }
  if (u.username || u.password || raw.includes('@')) { reasons.push('رابط فيه @ بيخبّي الوجهة'); bad += 3; }
  if (SHORTENERS.test(host)) { reasons.push('رابط مختصر بيخبّي الوجهة'); bad += 2; }
  if (BAD_TLD.test(host)) { reasons.push('امتداد دومين مشهور بالنصب'); bad += 2; }
  if (host.split('.').length > 4) { reasons.push('دومين فرعي طويل بشكل غريب'); bad += 1; }
  const flat = deleet(host.replace(/[-.]/g, ''));
  const brand = BRANDS.find((b) => flat.includes(b));
  if (brand) { reasons.push(`بيقلّد اسم «${brand}» ومش الدومين الرسمي`); bad += 3; }
  if (PAY_WORDS.test(u.pathname + u.search + host)) { reasons.push('بيطلب دخول/بيانات دفع'); bad += 2; }
  const verdict = bad >= 4 ? 'malicious' : bad >= 2 ? 'suspicious' : 'unknown';
  return { url: u.toString(), host, verdict, reasons };
}
export function extractUrls(text: string): string[] {
  return [...new Set((text.match(/\b((?:https?:\/\/|www\.)[^\s<>"'«»]+|[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|eg|io|co|xyz|top|click|ly|me|info|shop|store)(?:\/[^\s<>"'«»]*)?)/gi) ?? []).map((x) => x.replace(/[).,،!؟?]+$/, '')))].slice(0, 10);
}

// ---------- price claim (step d) ----------
export interface PriceRef { price: number | null; min90: number | null; median30: number | null }
export function priceCheck(claim: number | null, ref: PriceRef | null): { verdict: 'ok' | 'unverified' | 'suspicious' | 'fake'; note: string } {
  if (!claim || claim <= 0) return { verdict: 'unverified', note: 'مفيش سعر مكتوب نقدر نراجعه' };
  if (!ref || !ref.price) return { verdict: 'unverified', note: 'المنتج مش في بيانات المتاجر عندنا — السعر متراجعش' };
  const floor = Math.min(ref.price, ref.min90 ?? ref.price);
  const ratio = claim / floor;
  if (ratio < 0.35) return { verdict: 'fake', note: `السعر المكتوب (${Math.round(claim)}) أقل من ثلث أقل سعر شوفناه (${Math.round(floor)}) — غالبًا غلط أو نصب` };
  if (ratio < 0.7) return { verdict: 'suspicious', note: `السعر المكتوب أقل بكتير من أقل سعر شوفناه (${Math.round(floor)}) — محتاج مراجعة` };
  return { verdict: 'ok', note: `قريب من أسعار المتاجر (أقل سعر شوفناه ${Math.round(floor)})` };
}

/** Phone numbers, national IDs, card numbers in public text (rule 2.1). */
export function personalData(text: string): string[] {
  const t = text.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  const out: string[] = [];
  if (/(\+?20|0)1[0125][\s-]?\d{3,4}[\s-]?\d{4}/.test(t)) out.push('رقم موبايل');
  if (/\b[23]\d{13}\b/.test(t)) out.push('رقم قومي');
  if (/\b(?:\d[ -]?){15,16}\b/.test(t)) out.push('رقم كارت');
  return out;
}
