// Real-Time Community Rules & Moderation Guard (Zero-D1, 100% KV-backed).
// Inspects EVERY community write (stories, channel messages, feed posts, comments,
// polls, chat messages, reports) in real time and applies instant same-moment
// enforcement:
//   - warn               -> immediate warning payload + KV strike counter
//   - cooldown           -> immediate HTTP 429 + retryAfterSec
//   - feature_lock       -> locks stories/polls/posting/chat immediately in KV
//   - temp_suspend       -> temporary community suspension (<= 24h max auto)
//   - ban_recommendation -> immediate 24h protective suspension + Hub approval queue
//                           (NEVER auto-executes a permanent ban!)
//
// Designed cleanly to compose with T-39's unified Sentinel Rules Engine via
// registerCommunitySentinelHook() once T-39 lands on main.
import { type Env, nowIso, parseJ, sha256, uid } from './util';

export type CommunityActionKind =
  | 'story'
  | 'channel_message'
  | 'poll'
  | 'feed_post'
  | 'comment'
  | 'chat_message'
  | 'room_create'
  | 'report';

export type GuardEnforcementAction =
  | 'allow'
  | 'warn'
  | 'cooldown'
  | 'feature_lock'
  | 'temp_suspend'
  | 'ban_recommendation';

export type LockedFeature = 'story' | 'poll' | 'feed_post' | 'channel_message' | 'chat_message' | 'room_create';

export interface GuardViolation {
  ruleId: string;
  ruleNameAr: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  reasonAr: string;
  matched?: string;
}

export interface UserRestriction {
  userId: string;
  kind: 'feature_lock' | 'temp_suspend';
  lockedFeatures: LockedFeature[];
  ruleId: string;
  reasonAr: string;
  until: string; // ISO timestamp
  createdAt: string;
  banRecommended?: boolean;
}

export interface BanRecommendation {
  id: string;
  userId: string;
  userName?: string;
  ruleId: string;
  reasonAr: string;
  actionKind: CommunityActionKind;
  excerpt: string;
  strikes: number;
  createdAt: string;
  status: 'pending_hub_approval';
}

export interface GuardEvent {
  id: string;
  userId: string;
  actionKind: CommunityActionKind;
  enforcement: GuardEnforcementAction;
  ruleId: string;
  reasonAr: string;
  at: string;
}

export interface GuardResult {
  allowed: boolean;
  enforcement: GuardEnforcementAction;
  status: number;
  retryAfterSec?: number;
  warning?: {
    ruleId: string;
    ruleNameAr: string;
    messageAr: string;
    strikeCount: number;
  };
  restriction?: UserRestriction;
  violation?: GuardViolation;
  banRecommendationId?: string;
}

export interface GuardInspectInput {
  env: Env;
  userId: string;
  userName?: string;
  isAdmin?: boolean;
  ip?: string;
  actionKind: CommunityActionKind;
  text: string;
  extraUrls?: string[];
  media?: MediaAttachmentMeta[];
  dealPrice?: number | null;
  dealWasPrice?: number | null;
}

/**
 * Composable hook for T-39 Sentinel Rules Engine.
 * When Sentinel lands on main, it can register a hook here to unify rule
 * evaluation, telemetry, and cross-surface strike escalation with zero merge conflicts.
 */
export type CommunitySentinelHook = (input: {
  env: Env;
  userId: string;
  actionKind: CommunityActionKind;
  text: string;
  guardResult: GuardResult;
}) => Promise<GuardResult | null | void>;

let sentinelHook: CommunitySentinelHook | null = null;
let clawbackHook: ((env: Env, userId: string, enforcement: Exclude<GuardEnforcementAction, 'allow'>) => Promise<void>) | null = null;
export function registerClawbackHook(fn: typeof clawbackHook) {
  clawbackHook = fn;
}
export function registerCommunitySentinelHook(hook: CommunitySentinelHook | null) {
  sentinelHook = hook;
}

const MAX_AUTO_SUSPEND_SEC = 24 * 3600; // Hard cap: automatic suspension never exceeds 24h.
const STRIKE_TTL_SEC = 7 * 24 * 3600;
const FLOOD_WINDOW_SEC = 20;
const FLOOD_MAX_EVENTS = 6;
const DUP_TTL_SEC = 180;

const KV_STRIKES = (uidKey: string) => `cg:strikes:${uidKey}`;
const KV_RESTRICT = (uidKey: string) => `cg:restrict:${uidKey}`;
const KV_COOL = (uidKey: string) => `cg:cool:${uidKey}`;
const KV_FLOOD = (uidKey: string) => `cg:flood:${uidKey}`;
const KV_DUP = (uidKey: string) => `cg:dup:${uidKey}`;
const KV_BAN_QUEUE = 'cg:hub:ban_queue';
const KV_EVENTS = 'cg:events:recent';

// ---------- Offline Rule Detectors (zero AI cost, instant) ----------

const PHISHING_SHORTENERS =
  /\b(bit\.ly|tinyurl\.com|t\.co|cutt\.ly|rb\.gy|is\.gd|shorturl\.at|ow\.ly|rebrand\.ly|tiny\.cc|clck\.ru|v\.gd|s\.id)\b/i;

const SUSPICIOUS_TLDS =
  /https?:\/\/[^\s/]+\.(xyz|top|tk|ml|ga|cf|gq|click|buzz|work|icu|monster|cam|rest|zip|mov)(\/|$)/i;

const PHISHING_PHRASES =
  /(اكسب\s*فورا|اربح\s*(?:مليون|\d+\s*الف)|كود\s*شحن\s*مجاني|ابعت\s*(?:رقم\s*الكارت|cvv|otp|كود\s*التفعيل)|حول\s*فودافون\s*كاش\s*وتكسب|free\s*crypto|seed\s*phrase|verify\s*your\s*wallet|claim\s*your\s*prize|instant\s*airdrop|double\s*your\s*money)/i;

// Keep Safqa Community 100% Safqa-native — block external WhatsApp/Telegram/social promo group links
const EXTERNAL_GROUP_PROMO =
  /(chat\.whatsapp\.com|wa\.me\/|whatsapp\.com\/channel|t\.me\/|telegram\.me\/|telegram\.dog\/|discord\.gg\/|discord\.com\/invite|instagram\.com\/|instagr\.am\/|tiktok\.com\/@|facebook\.com\/groups|fb\.com\/groups)/i;

const EXTERNAL_PROMO_PHRASES =
  /(انضم\s*(?:لجروبنا|لقناتنا)\s*(?:على|ع|في)?\s*(?:واتس|واتساب|تليجرام|تيليجرام|انستا)|تعالى\s*واتس|ابعتلي\s*واتس|تواصل\s*واتساب\s*للشراء|جروب\s*واتساب\s*عروض|قناة\s*تليجرام\s*عروض)/i;

const PROFANITY_HARASSMENT =
  /(كس\s*ام|كسم|ابن\s*(?:الوسخة|الشرموطة|الكلب|المتناكة|العرص)|شرموط|متناك|خول|عرص|منيوك|يا\s*(?:حمار|غبي|زبالة|كلب|حيوان|واطي|نصاب\s*يا)|fuck\s*you|motherfucker|bitch|asshole|retard|kill\s*yourself)/i;

const THREATS_DOXXING =
  /(هقتلك|هدبحك|هولع\s*فيك|هفضحك|هنشر\s*صورك|عنوان\s*بيتك|رقمك\s*القومي|البطاقة\s*الشخصية|i\s*will\s*kill\s*you|doxx|swat\s*you)/i;

// Egyptian national ID (14 digits starting with 2 or 3) or 16-digit card number
const SENSITIVE_PII = /(\b[23]\d{13}\b|\b(?:4\d{3}|5[1-5]\d{2})[-\s]?\d{4}[-\s]?\d{4}[-\s]?\d{4}\b)/;

const IMPERSONATION_PATTERNS =
  /(انا\s*(?:ادار[ةه]|مدير|مالك|صاحب|مؤسس|دعم)\s*صفق[ةه]|الحساب\s*الرسمي\s*لصفق[ةه]|ادمن\s*صفق[ةه]\s*الرسمي|عمر\s*مالك\s*صفق[ةه]|توثيق\s*المؤسس|شار[ةه]\s*المؤسس|official\s*safqa\s*(?:admin|support|owner|founder))/i;

const ZERO_WIDTH_OR_ZALGO = /[\u200B-\u200F\u202A-\u202E\uFEFF]{4,}|[\u0300-\u036F]{6,}/;

const REPEATED_CHAR_SPAM = /(.)\1{14,}/u;

export function normalizeForCheck(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670]/g, '') // strip Arabic diacritics
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Pure offline content scanner — deterministic, zero I/O, easily unit-tested.
 */

export interface MediaAttachmentMeta {
  url?: string | null;
  mime?: string | null;
  name?: string | null;
  sizeBytes?: number | null;
  kind?: 'image' | 'video' | 'file';
}

const DANGEROUS_URL_SCHEMES = /(?:javascript|vbscript|data|blob|file):/i;
const IP_LITERAL_URL = /https?:\/\/(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?(\/|$)/i;
const PUNYCODE_URL = /https?:\/\/[^\s/]*xn--/i;
const BLOCKED_MEDIA_EXT = /\.(svg|svgz|html?|xhtml|js|mjs|cjs|jsx|ts|apk|exe|msi|bat|cmd|sh|ps1|dll|scr|zip|rar|7z|tar|gz|php|jsp|asp)(\?|$|#)/i;
const ALLOWED_MEDIA_EXT = /\.(jpe?g|png|webp|gif|mp4|webm|mov)(\?|$|#)/i;
const ALLOWED_MIME_PREFIXES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm', 'video/quicktime'];
const INLINE_XSS_PAYLOAD = /(<script\b|onerror\s*=|onload\s*=|<iframe\b|<object\b|<embed\b|document\.cookie)/i;
const NSFW_GAMBLING_MALWARE =
  /(porn|xxx|xvideos|pornhub|onlyfans|bet365|1xbet|melbet|casino\s*online|كازينو|مراهنات|مواقع\s*اباحي[ةه]|افلام\s*اباحي[ةه]|سكس|تهكير\s*حسابات|اختراق\s*واتس|malware|keylogger|ransomware)/i;

const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

/**
 * Strict Multi-Modal Media, Video, & Link Scanner (CG-11 / CG-12).
 * Deterministic offline check — zero cost, instant enforcement.
 */
export function scanMediaAndLinks(input: {
  text?: string;
  urls?: string[];
  media?: MediaAttachmentMeta[];
}): GuardViolation | null {
  const allText = [input.text ?? '', ...(input.urls ?? []), ...(input.media ?? []).map((m) => `${m.url ?? ''} ${m.name ?? ''}`)].join(' ');
  const norm = normalizeForCheck(allText);

  // Dangerous URL schemes, IP-literal links, punycode spoofing, inline XSS
  if (DANGEROUS_URL_SCHEMES.test(allText) || INLINE_XSS_PAYLOAD.test(allText)) {
    return {
      ruleId: 'CG-11',
      ruleNameAr: 'حظر الروابط والأكواد الخبيثة والمشبوهة',
      severity: 'critical',
      reasonAr: 'تم رصد رابط أو كود خبيث غير آمن (javascript/data/script). ممنوع تماماً في مجتمع صفقة.',
    };
  }
  if (IP_LITERAL_URL.test(allText) || PUNYCODE_URL.test(allText)) {
    return {
      ruleId: 'CG-11',
      ruleNameAr: 'حظر الروابط المجهولة والنطاقات المخادعة',
      severity: 'high',
      reasonAr: 'ممنوع نشر روابط بعناوين IP مباشرة أو نطاقات مموهة (punycode). استخدم روابط المتاجر الرسمية فقط.',
    };
  }
  if (NSFW_GAMBLING_MALWARE.test(norm)) {
    return {
      ruleId: 'CG-12',
      ruleNameAr: 'حظر المحتوى الإباحي والمراهنات والبرمجيات الضارة',
      severity: 'critical',
      reasonAr: 'تم حظر المحتوى فوراً لاحتوائه على مواد إباحية أو مراهنات أو برمجيات خبيثة مخالفة لقوانين مجتمع صفقة.',
    };
  }

  // Strict media / image / video validation
  for (const m of input.media ?? []) {
    const target = `${m.url ?? ''} ${m.name ?? ''}`.trim();
    if (BLOCKED_MEDIA_EXT.test(target)) {
      return {
        ruleId: 'CG-12',
        ruleNameAr: 'حظر الملفات التنفيذية والصور/الفيديوهات المخترقة',
        severity: 'critical',
        reasonAr: 'ممنوع رفع أو ربط ملفات تنفيذية أو برمجية (SVG/HTML/APK/EXE/ZIP). يُسمح فقط بالصور والفيديوهات الآمنة (JPG/PNG/WEBP/GIF/MP4/WEBM).',
      };
    }
    if (m.mime && !ALLOWED_MIME_PREFIXES.includes(m.mime.toLowerCase())) {
      return {
        ruleId: 'CG-12',
        ruleNameAr: 'نوع ملف وسائط غير مسموح به',
        severity: 'high',
        reasonAr: `نوع الملف (${m.mime}) غير مسموح به في مجتمع صفقة.`,
      };
    }
    if (m.url && !/^https:\/\//i.test(m.url)) {
      return {
        ruleId: 'CG-12',
        ruleNameAr: 'رابط وسائط غير آمن',
        severity: 'high',
        reasonAr: 'يجب أن تكون روابط الصور والفيديوهات عبر HTTPS آمن فقط.',
      };
    }
    if (m.url && m.kind && !ALLOWED_MEDIA_EXT.test(m.url) && /\.[a-z0-9]{2,6}(\?|$)/i.test(m.url)) {
      return {
        ruleId: 'CG-12',
        ruleNameAr: 'امتداد صورة أو فيديو غير مدعوم',
        severity: 'medium',
        reasonAr: 'امتداد الصورة أو الفيديو غير مدعوم. الامتدادات المسموحة: JPG, PNG, WEBP, GIF, MP4, WEBM, MOV.',
      };
    }
    if (m.sizeBytes != null) {
      const cap = m.kind === 'video' ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
      if (m.sizeBytes > cap) {
        return {
          ruleId: 'CG-12',
          ruleNameAr: 'تجاوز الحد الأقصى لحجم الوسائط',
          severity: 'low',
          reasonAr: 'حجم الصورة أو الفيديو يتجاوز الحد المسموح به.',
        };
      }
    }
  }

  // Also check any raw URLs for disguised executable extensions
  for (const u of input.urls ?? []) {
    if (BLOCKED_MEDIA_EXT.test(u)) {
      return {
        ruleId: 'CG-12',
        ruleNameAr: 'حظر روابط الملفات التنفيذية والمخترقة',
        severity: 'critical',
        reasonAr: 'ممنوع مشاركة روابط ملفات تنفيذية أو أرشيفات (APK/EXE/SVG/HTML/ZIP) داخل المجتمع.',
      };
    }
  }

  return null;
}

export function scanCommunityContent(input: {
  text: string;
  extraUrls?: string[];
  dealPrice?: number | null;
  dealWasPrice?: number | null;
  isAdmin?: boolean;
}): GuardViolation | null {
  const raw = (input.text ?? '').trim();
  const norm = normalizeForCheck(raw);
  const combinedUrls = [raw, ...(input.extraUrls ?? [])].join(' ');

  // CG-04: Violence, threats, or doxxing / PII leak (CRITICAL)
  if (THREATS_DOXXING.test(norm) || SENSITIVE_PII.test(raw)) {
    return {
      ruleId: 'CG-04',
      ruleNameAr: 'حظر التهديد والتشهير وتسريب البيانات الشخصية',
      severity: 'critical',
      reasonAr: 'ممنوع تماماً التهديد أو التشهير أو نشر أرقام بطاقات بنكية أو رقم قومي داخل مجتمع صفقة.',
    };
  }

  // CG-01: Phishing / scam / shortened malicious links (CRITICAL)
  const shortMatch = combinedUrls.match(PHISHING_SHORTENERS);
  const tldMatch = combinedUrls.match(SUSPICIOUS_TLDS);
  if (shortMatch || tldMatch || PHISHING_PHRASES.test(norm)) {
    return {
      ruleId: 'CG-01',
      ruleNameAr: 'حظر روابط النصب والتصيد والروابط المختصرة',
      severity: 'critical',
      reasonAr: 'تم حظر المحتوى لاحتوائه على رابط مختصر أو مشبوه أو محاولة تصيد/نصب. شارك روابط صفقة أو المتاجر الرسمية فقط.',
      matched: shortMatch?.[0] ?? tldMatch?.[0],
    };
  }

  // CG-08: Impersonation of Safqa official team/owner (HIGH)
  if (!input.isAdmin && IMPERSONATION_PATTERNS.test(norm)) {
    return {
      ruleId: 'CG-08',
      ruleNameAr: 'حظر انتحال صفة إدارة أو فريق صفقة',
      severity: 'high',
      reasonAr: 'ممنوع انتحال صفة إدارة صفقة أو المالك أو الدعم الرسمي.',
    };
  }

  // CG-02: External WhatsApp/Telegram/social group promo links (HIGH)
  const extMatch = combinedUrls.match(EXTERNAL_GROUP_PROMO);
  if (extMatch || EXTERNAL_PROMO_PHRASES.test(norm)) {
    return {
      ruleId: 'CG-02',
      ruleNameAr: 'حظر الترويج لجروبات أو قنوات خارج صفقة',
      severity: 'high',
      reasonAr: 'مجتمع صفقة مخصص لصفقات صفقة فقط — ممنوع نشر روابط جروبات أو قنوات واتساب أو تليجرام أو منصات خارجية.',
      matched: extMatch?.[0],
    };
  }

  // CG-03: Profanity / harassment / abuse (HIGH)
  if (PROFANITY_HARASSMENT.test(norm)) {
    return {
      ruleId: 'CG-03',
      ruleNameAr: 'حظر الإساءة والسب والتحرش',
      severity: 'high',
      reasonAr: 'تم رفض المحتوى لمخالفة آداب الحوار واحترام أعضاء مجتمع صفقة.',
    };
  }

  // CG-07: Fake price manipulation / deceptive deal claims (MEDIUM)
  if (input.dealPrice != null) {
    if (!Number.isFinite(input.dealPrice) || input.dealPrice <= 0 || input.dealPrice > 5_000_000) {
      return {
        ruleId: 'CG-07',
        ruleNameAr: 'منع التلاعب بالأسعار والعروض الوهمية',
        severity: 'medium',
        reasonAr: 'سعر الصفقة غير منطقي أو غير صالح. برجاء إدخال السعر الحقيقي الموثق.',
      };
    }
    if (input.dealWasPrice != null && input.dealWasPrice > 0) {
      const pct = ((input.dealWasPrice - input.dealPrice) / input.dealWasPrice) * 100;
      if (pct > 95) {
        return {
          ruleId: 'CG-07',
          ruleNameAr: 'منع التلاعب بالأسعار والعروض الوهمية',
          severity: 'medium',
          reasonAr: 'نسبة الخصم المذكورة غير واقعية (أكثر من 95%). ممنوع تضليل الأعضاء بأسعار وهمية.',
        };
      }
    }
  }

  // CG-10: Mass mention abuse (MEDIUM)
  const mentions = raw.match(/@[\w\u0600-\u06FF._-]{2,}/g) ?? [];
  if (mentions.length > 5) {
    return {
      ruleId: 'CG-10',
      ruleNameAr: 'منع الإشارة الجماعية المزعجة (Mass Mentions)',
      severity: 'medium',
      reasonAr: 'ممنوع الإشارة لأكثر من 5 أعضاء في رسالة واحدة.',
    };
  }

  // CG-09: Zalgo / control char / repeated char spam (LOW)
  if (ZERO_WIDTH_OR_ZALGO.test(raw) || REPEATED_CHAR_SPAM.test(raw)) {
    return {
      ruleId: 'CG-09',
      ruleNameAr: 'منع الرسائل العشوائية وتكرار الحروف',
      severity: 'low',
      reasonAr: 'المحتوى يحتوي على تكرار مزعج للحروف أو رموز مخفية غير مسموح بها.',
    };
  }

  return null;
}

// ---------- KV State Helpers (Zero D1) ----------

export async function getUserRestriction(env: Env, userId: string): Promise<UserRestriction | null> {
  const raw = await env.KV.get(KV_RESTRICT(userId)).catch(() => null);
  if (!raw) return null;
  const r = parseJ<UserRestriction | null>(raw, null);
  if (!r) return null;
  if (Date.parse(r.until) <= Date.now()) {
    await env.KV.delete(KV_RESTRICT(userId)).catch(() => undefined);
    return null;
  }
  return r;
}

export async function clearUserRestriction(env: Env, userId: string): Promise<void> {
  await Promise.all([
    env.KV.delete(KV_RESTRICT(userId)).catch(() => undefined),
    env.KV.delete(KV_COOL(userId)).catch(() => undefined),
  ]);
}

export async function listBanRecommendations(env: Env): Promise<BanRecommendation[]> {
  const raw = await env.KV.get(KV_BAN_QUEUE).catch(() => null);
  return parseJ<BanRecommendation[]>(raw, []);
}

export async function listRecentGuardEvents(env: Env): Promise<GuardEvent[]> {
  const raw = await env.KV.get(KV_EVENTS).catch(() => null);
  return parseJ<GuardEvent[]>(raw, []);
}

async function appendGuardEvent(env: Env, ev: GuardEvent): Promise<void> {
  const cur = await listRecentGuardEvents(env);
  const next = [ev, ...cur].slice(0, 120);
  await env.KV.put(KV_EVENTS, JSON.stringify(next), { expirationTtl: 7 * 24 * 3600 }).catch(() => undefined);
}

async function enqueueBanRecommendation(env: Env, rec: BanRecommendation): Promise<void> {
  const cur = await listBanRecommendations(env);
  // Deduplicate pending recommendation for the same user
  const filtered = cur.filter((x) => !(x.userId === rec.userId && x.status === 'pending_hub_approval'));
  const next = [rec, ...filtered].slice(0, 80);
  await env.KV.put(KV_BAN_QUEUE, JSON.stringify(next), { expirationTtl: 30 * 24 * 3600 }).catch(() => undefined);
}

async function incrementStrikes(env: Env, userId: string, weight = 1): Promise<number> {
  const key = KV_STRIKES(userId);
  const cur = Number((await env.KV.get(key).catch(() => '0')) ?? '0') || 0;
  const next = cur + weight;
  await env.KV.put(key, String(next), { expirationTtl: STRIKE_TTL_SEC }).catch(() => undefined);
  return next;
}

/**
 * Main real-time guard entry point for EVERY community write.
 * Runs active restriction check -> cooldown check -> flood check -> duplicate check ->
 * content rules check -> instant enforcement -> optional Sentinel hook.
 */
export async function inspectCommunityAction(input: GuardInspectInput): Promise<GuardResult> {
  const { env, userId, actionKind, text } = input;
  const finalize = async (res: GuardResult): Promise<GuardResult> => {
    if (res.enforcement !== 'allow') {
      if (clawbackHook) await clawbackHook(env, userId, res.enforcement).catch(() => undefined);
      await appendGuardEvent(env, {
        id: uid('ge_'),
        userId,
        actionKind,
        enforcement: res.enforcement,
        ruleId: res.violation?.ruleId ?? res.restriction?.ruleId ?? 'CG-00',
        reasonAr: res.violation?.reasonAr ?? res.restriction?.reasonAr ?? res.warning?.messageAr ?? 'مخالفة قواعد المجتمع',
        at: nowIso(),
      });
    }
    if (sentinelHook) {
      const overridden = await sentinelHook({ env, userId, actionKind, text, guardResult: res }).catch(() => null);
      if (overridden) return overridden;
    }
    return res;
  };

  // 1. Check active KV restriction (temp_suspend or feature_lock)
  const active = await getUserRestriction(env, userId);
  if (active) {
    const blockedByFeature =
      active.kind === 'temp_suspend' ||
      (actionKind !== 'report' && active.lockedFeatures.includes(actionKind as LockedFeature));
    if (blockedByFeature) {
      const retryAfterSec = Math.max(1, Math.ceil((Date.parse(active.until) - Date.now()) / 1000));
      return finalize({
        allowed: false,
        enforcement: active.kind,
        status: 403,
        retryAfterSec,
        restriction: active,
        violation: {
          ruleId: active.ruleId,
          ruleNameAr: active.kind === 'temp_suspend' ? 'إيقاف مؤقت عن المجتمع' : 'تقييد ميزة مؤقتاً',
          severity: 'high',
          reasonAr: active.reasonAr,
        },
      });
    }
  }

  // 2. Check active cooldown (429)
  const coolRaw = await env.KV.get(KV_COOL(userId)).catch(() => null);
  if (coolRaw) {
    const coolUntil = Number(coolRaw);
    if (Number.isFinite(coolUntil) && coolUntil > Date.now()) {
      const retryAfterSec = Math.max(1, Math.ceil((coolUntil - Date.now()) / 1000));
      return finalize({
        allowed: false,
        enforcement: 'cooldown',
        status: 429,
        retryAfterSec,
        violation: {
          ruleId: 'CG-05',
          ruleNameAr: 'تهدئة مؤقتة لمنع الإغراق',
          severity: 'medium',
          reasonAr: `أنت في فترة تهدئة مؤقتة. حاول مرة تانية بعد ${retryAfterSec} ثانية.`,
        },
      });
    }
  }

  // 3. Flood / burst spam detector (CG-05)
  if (!input.isAdmin) {
    const floodKey = KV_FLOOD(userId);
    const now = Date.now();
    const recent = parseJ<number[]>(await env.KV.get(floodKey).catch(() => null), []).filter(
      (ts) => now - ts < FLOOD_WINDOW_SEC * 1000,
    );
    recent.push(now);
    await env.KV.put(floodKey, JSON.stringify(recent.slice(-12)), { expirationTtl: FLOOD_WINDOW_SEC + 10 }).catch(
      () => undefined,
    );
    if (recent.length > FLOOD_MAX_EVENTS) {
      const retryAfterSec = 30;
      await env.KV.put(KV_COOL(userId), String(now + retryAfterSec * 1000), { expirationTtl: retryAfterSec + 5 }).catch(
        () => undefined,
      );
      await incrementStrikes(env, userId, 1);
      return finalize({
        allowed: false,
        enforcement: 'cooldown',
        status: 429,
        retryAfterSec,
        violation: {
          ruleId: 'CG-05',
          ruleNameAr: 'منع الإغراق والسبام السريع (Flooding)',
          severity: 'medium',
          reasonAr: `إرسال سريع جداً! تم تفعيل تهدئة تلقائية لمدة ${retryAfterSec} ثانية لحماية هدوء المجتمع.`,
        },
      });
    }
  }

  // 4. Duplicate / copy-paste spam detector (CG-06)
  const norm = normalizeForCheck(text);
  if (!input.isAdmin && norm.length >= 12) {
    const hash = await sha256(`${actionKind}:${norm.toLowerCase()}`);
    const dupKey = KV_DUP(userId);
    const lastHashes = parseJ<string[]>(await env.KV.get(dupKey).catch(() => null), []);
    if (lastHashes.includes(hash)) {
      const retryAfterSec = 20;
      await env.KV.put(KV_COOL(userId), String(Date.now() + retryAfterSec * 1000), { expirationTtl: retryAfterSec + 5 }).catch(
        () => undefined,
      );
      return finalize({
        allowed: false,
        enforcement: 'cooldown',
        status: 429,
        retryAfterSec,
        violation: {
          ruleId: 'CG-06',
          ruleNameAr: 'منع تكرار نفس الرسالة (Duplicate Spam)',
          severity: 'low',
          reasonAr: 'ممنوع تكرار نفس النص في وقت قصير. اكتب محتوى جديد أو انتظر 20 ثانية.',
        },
      });
    }
    await env.KV.put(dupKey, JSON.stringify([hash, ...lastHashes].slice(0, 6)), { expirationTtl: DUP_TTL_SEC }).catch(
      () => undefined,
    );
  }

  // 5. Strict Media/Video/Link + Content rules scan (CG-01..CG-12)
  const violation = scanMediaAndLinks({ text, urls: input.extraUrls, media: input.media }) ?? scanCommunityContent({
    text,
    extraUrls: input.extraUrls,
    dealPrice: input.dealPrice,
    dealWasPrice: input.dealWasPrice,
    isAdmin: input.isAdmin,
  });

  if (!violation) {
    return finalize({ allowed: true, enforcement: 'allow', status: 200 });
  }

  // Instant same-moment enforcement based on severity + strike ladder
  const weight = violation.severity === 'critical' ? 3 : violation.severity === 'high' ? 2 : 1;
  const strikes = await incrementStrikes(env, userId, weight);

  // Critical violation OR 5+ strikes -> immediate 24h protective temp_suspend + Hub permanent ban recommendation
  // (NEVER auto-executes a permanent ban!)
  if (violation.severity === 'critical' || strikes >= 5) {
    const until = new Date(Date.now() + MAX_AUTO_SUSPEND_SEC * 1000).toISOString();
    const restriction: UserRestriction = {
      userId,
      kind: 'temp_suspend',
      lockedFeatures: ['story', 'poll', 'feed_post', 'channel_message', 'chat_message', 'room_create'],
      ruleId: violation.ruleId,
      reasonAr: `تم تطبيق إيقاف مؤقت وقائي لمدة 24 ساعة (${violation.ruleId}) ورفع توصية مراجعة للمالك في Hub.`,
      until,
      createdAt: nowIso(),
      banRecommended: true,
    };
    await env.KV.put(KV_RESTRICT(userId), JSON.stringify(restriction), { expirationTtl: MAX_AUTO_SUSPEND_SEC }).catch(
      () => undefined,
    );
    const rec: BanRecommendation = {
      id: uid('banrec_'),
      userId,
      userName: input.userName,
      ruleId: violation.ruleId,
      reasonAr: violation.reasonAr,
      actionKind,
      excerpt: text.slice(0, 180),
      strikes,
      createdAt: nowIso(),
      status: 'pending_hub_approval',
    };
    await enqueueBanRecommendation(env, rec);
    return finalize({
      allowed: false,
      enforcement: 'ban_recommendation',
      status: 403,
      retryAfterSec: MAX_AUTO_SUSPEND_SEC,
      restriction,
      violation,
      banRecommendationId: rec.id,
    });
  }

  // High severity OR 3-4 strikes -> immediate feature_lock (2 hours)
  if (violation.severity === 'high' || strikes >= 3) {
    const lockSec = 2 * 3600;
    const until = new Date(Date.now() + lockSec * 1000).toISOString();
    const locked: LockedFeature[] =
      actionKind === 'story' || actionKind === 'poll'
        ? ['story', 'poll']
        : ['story', 'poll', 'feed_post', 'channel_message', 'chat_message'];
    const restriction: UserRestriction = {
      userId,
      kind: 'feature_lock',
      lockedFeatures: locked,
      ruleId: violation.ruleId,
      reasonAr: `تم تقييد صلاحيات النشر مؤقتاً لمدة ساعتين بسبب مخالفة (${violation.ruleId}): ${violation.reasonAr}`,
      until,
      createdAt: nowIso(),
    };
    await env.KV.put(KV_RESTRICT(userId), JSON.stringify(restriction), { expirationTtl: lockSec }).catch(() => undefined);
    return finalize({
      allowed: false,
      enforcement: 'feature_lock',
      status: 403,
      retryAfterSec: lockSec,
      restriction,
      violation,
    });
  }

  // Low/Medium first-or-second offense -> immediate warning + block offending content (HTTP 422)
  return finalize({
    allowed: false,
    enforcement: 'warn',
    status: 422,
    warning: {
      ruleId: violation.ruleId,
      ruleNameAr: violation.ruleNameAr,
      messageAr: `تحذير فوري (${violation.ruleId}): ${violation.reasonAr}`,
      strikeCount: strikes,
    },
    violation,
  });
}
