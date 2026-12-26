// 🔌 الربط والمفاتيح — owner-managed API connections (Hub → «الربط والمفاتيح»).
//
// A connection is an API key ALONE (known provider, its official endpoint is built in) or an API key
// PLUS a real base URL (any OpenAI-compatible / REST / webhook / feed endpoint).
//  • Keys (and custom header values) are sealed with the AES-256-GCM field keyring (FIELD_KEYS), bound
//    to the connection id. Listings only ever return "••••last4"; the single exception is the owner-only
//    reveal endpoint (POST /api/v2/hub/connections/:id/reveal — needAdmin, no-store, audited).
//  • Every outbound URL passes the SSRF guard (https only, port 443, no IP literals / internal / our own
//    hosts / wildcard-DNS names) and redirects are NEVER followed (they would carry the key elsewhere).
//  • Per-connection controls: enabled, where used, purpose, priority (= fallback order), daily cap,
//    per-minute limit, timeout, allowed paths, plus a global kill switch.
//  • Storage = ONE small JSON row in kstate (config, written only when the owner changes something) and
//    one counters row flushed at most every 2 minutes and only when something changed (D1 write budget).
import { cairoDay, type Env, fail, nowIso, parseJ, uid } from './util';
import { isSealed, open, seal } from './security/crypto';
import { outboundOk } from './security/outbound';
import { ensureState } from './infra/state';

// ---------------------------------------------------------------- vocabulary
export type Use = 'site' | 'app' | 'hub' | 'brain' | 'agents';
export type Purpose = 'ai' | 'prices' | 'notify' | 'email' | 'translate';
export type AuthStyle = 'bearer' | 'header' | 'query' | 'path' | 'none';
export const USES: { id: Use; ar: string }[] = [{ id: 'site', ar: 'الموقع' }, { id: 'app', ar: 'التطبيق' }, { id: 'hub', ar: 'الـ Hub' }, { id: 'brain', ar: 'العقل الرئيسي' }, { id: 'agents', ar: 'الوكلاء' }];
export const PURPOSES: { id: Purpose; ar: string }[] = [{ id: 'ai', ar: 'ذكاء اصطناعي (ردود وتلخيص)' }, { id: 'prices', ar: 'بيانات أسعار' }, { id: 'notify', ar: 'إشعارات' }, { id: 'email', ar: 'إيميل' }, { id: 'translate', ar: 'ترجمة' }];

export interface ProviderDef {
  id: string; emoji: string; nameAr: string;
  /** true → the official endpoint is built in, so the API key alone is enough. */
  keyOnly: boolean;
  base?: string; auth: AuthStyle; authName?: string; model?: string;
  purposes: Purpose[];
  aiKind?: 'openai' | 'gemini';
  keyRequired: boolean;
  targetLabel?: string; fromLabel?: string;
  hint: string;
}
const AI: Purpose[] = ['ai', 'translate'];
export const PROVIDERS: ProviderDef[] = [
  { id: 'openai', emoji: '🧠', nameAr: 'OpenAI', keyOnly: true, base: 'https://api.openai.com/v1', auth: 'bearer', model: 'gpt-4o-mini', purposes: AI, aiKind: 'openai', keyRequired: true, hint: 'مفتاح من platform.openai.com' },
  { id: 'gemini', emoji: '✨', nameAr: 'Google Gemini', keyOnly: true, base: 'https://generativelanguage.googleapis.com/v1beta', auth: 'header', authName: 'x-goog-api-key', model: 'gemini-2.5-flash', purposes: AI, aiKind: 'gemini', keyRequired: true, hint: 'مفتاح من Google AI Studio (فيه باقة مجانية)' },
  { id: 'groq', emoji: '⚡', nameAr: 'Groq', keyOnly: true, base: 'https://api.groq.com/openai/v1', auth: 'bearer', model: 'llama-3.3-70b-versatile', purposes: AI, aiKind: 'openai', keyRequired: true, hint: 'مفتاح من console.groq.com (باقة مجانية)' },
  { id: 'openrouter', emoji: '🛣️', nameAr: 'OpenRouter', keyOnly: true, base: 'https://openrouter.ai/api/v1', auth: 'bearer', model: 'meta-llama/llama-3.3-70b-instruct:free', purposes: AI, aiKind: 'openai', keyRequired: true, hint: 'مفتاح من openrouter.ai (فيه موديلات مجانية)' },
  { id: 'huggingface', emoji: '🤗', nameAr: 'Hugging Face', keyOnly: true, base: 'https://router.huggingface.co/v1', auth: 'bearer', model: 'meta-llama/Llama-3.3-70B-Instruct', purposes: AI, aiKind: 'openai', keyRequired: true, hint: 'توكن Hugging Face (Inference Providers)' },
  { id: 'deepseek', emoji: '🐋', nameAr: 'DeepSeek', keyOnly: true, base: 'https://api.deepseek.com', auth: 'bearer', model: 'deepseek-chat', purposes: AI, aiKind: 'openai', keyRequired: true, hint: 'مفتاح من platform.deepseek.com (OpenAI-compatible)' },
  { id: 'telegram', emoji: '✈️', nameAr: 'بوت تيليجرام', keyOnly: true, base: 'https://api.telegram.org', auth: 'path', purposes: ['notify'], keyRequired: true, targetLabel: 'Chat ID اللي هتوصله الإشعارات', hint: 'توكن البوت من @BotFather + رقم الشات' },
  { id: 'ntfy', emoji: '🔔', nameAr: 'ntfy (إشعار موبايل)', keyOnly: true, base: 'https://ntfy.sh', auth: 'bearer', purposes: ['notify'], keyRequired: false, targetLabel: 'اسم القناة (topic)', hint: 'القناة بس كفاية؛ التوكن اختياري للقنوات المحمية' },
  { id: 'resend', emoji: '📧', nameAr: 'Resend (إيميل)', keyOnly: true, base: 'https://api.resend.com', auth: 'bearer', purposes: ['email'], keyRequired: true, targetLabel: 'إيميل المستلم الافتراضي', fromLabel: 'المُرسل (From)', hint: 'مفتاح من resend.com' },
  { id: 'openai_compat', emoji: '🧩', nameAr: 'متوافق مع OpenAI (رابط مخصص)', keyOnly: false, auth: 'bearer', model: '', purposes: AI, aiKind: 'openai', keyRequired: true, hint: 'أي سيرفر بيدعم /chat/completions — اكتب الرابط لحد /v1' },
  { id: 'rest', emoji: '🌐', nameAr: 'REST API مخصص', keyOnly: false, auth: 'bearer', purposes: ['prices', 'notify', 'email', 'translate'], keyRequired: false, hint: 'أي API بالرابط والمفتاح' },
  { id: 'feed', emoji: '🛒', nameAr: 'فيد متجر / أفلييت / بيانات أسعار', keyOnly: false, auth: 'query', authName: 'key', purposes: ['prices'], keyRequired: false, hint: 'رابط الفيد الرسمي اللي المتجر اداهولك' },
  { id: 'webhook', emoji: '🪝', nameAr: 'Webhook', keyOnly: false, auth: 'header', authName: 'x-webhook-secret', purposes: ['notify', 'email'], keyRequired: false, hint: 'رابط بيستقبل POST JSON (Zapier / Make / n8n / سيرفرك)' },
];
export const providerById = (id: string) => PROVIDERS.find((p) => p.id === id);

export interface Conn {
  id: string; name: string; provider: string; mode: 'key' | 'key_url';
  baseUrl: string; model: string; authStyle: AuthStyle; authName: string;
  keySealed: string | null; keyLast4: string | null;
  headersSealed: string | null; headerNames: string[];
  target: string; from: string;
  enabled: boolean; uses: Use[]; purposes: Purpose[];
  priority: number; dailyCap: number; rpm: number; timeoutMs: number; allowedPaths: string[];
  note: string; createdAt: string; updatedAt: string;
}
export interface Doc { v: 1; kill: boolean; wai: boolean; items: Conn[] }
const emptyDoc = (): Doc => ({ v: 1, kill: false, wai: true, items: [] });

// ---------------------------------------------------------------- pure helpers (unit-tested)
/** "••••abcd" — never more than 4 chars of a key, and nothing at all for short keys. */
export const maskKey = (key: string | null | undefined, last4?: string | null): string => {
  if (last4) return `••••${last4}`;
  if (!key) return '';
  return key.length >= 12 ? `••••${key.slice(-4)}` : '••••';
};
export const last4Of = (key: string): string | null => (key.length >= 12 ? key.slice(-4) : null);

const WILDCARD_DNS = /(^|\.)(nip\.io|sslip\.io|xip\.io|localtest\.me|lvh\.me|traefik\.me|lacolhost\.com|vcap\.me)$/i;
/** Normalised base URL (https, port 443, no credentials/query/hash, no trailing slash) or null when unsafe. */
export function connUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 300) return null;
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash) return null;
  if (u.port && u.port !== '443') return null;
  if (!outboundOk(u)) return null;
  const h = u.hostname.toLowerCase();
  if (WILDCARD_DNS.test(h) || /^metadata(\.|$)/.test(h) || /[^a-z0-9.-]/.test(h) || h.length > 200) return null;
  return `https://${h}${u.pathname.replace(/\/+$/, '')}`;
}

const BAD_HEADERS = /^(host|content-length|connection|transfer-encoding|upgrade|te|trailer|proxy-.*|cookie|set-cookie|cf-.*|x-forwarded-.*|x-real-ip|forwarded|expect|authorization)$/i;
export function cleanHeaders(h: unknown, keep: Record<string, string> = {}): Record<string, string> {
  const out: Record<string, string> = {};
  if (!h || typeof h !== 'object') return out;
  for (const [k, v] of Object.entries(h as Record<string, unknown>).slice(0, 8)) {
    if (!/^[A-Za-z0-9-]{1,40}$/.test(k) || BAD_HEADERS.test(k)) fail(400, 'bad_header', `اسم الهيدر «${k.slice(0, 40)}» مش مسموح`);
    let val = typeof v === 'string' ? v : '';
    if (/^•+/.test(val)) val = keep[k.toLowerCase()] ?? ''; // masked placeholder → keep what is stored
    if (!val) continue;
    if (val.length > 500 || /[\r\n\0]/.test(val)) fail(400, 'bad_header', `قيمة الهيدر «${k}» مش صالحة`);
    out[k.toLowerCase()] = val;
  }
  return out;
}
export function cleanPaths(p: unknown): string[] {
  if (!Array.isArray(p)) return [];
  const out: string[] = [];
  for (const x of p.slice(0, 20)) {
    const s = typeof x === 'string' ? x.trim() : '';
    if (!s) continue;
    if (!/^\/[A-Za-z0-9._~\-/:@%]{0,99}$/.test(s) || s.includes('..') || s.includes('//')) fail(400, 'bad_path', `المسار «${s.slice(0, 40)}» لازم يبدأ بـ / ومن غير رموز غريبة`);
    out.push(s);
  }
  return [...new Set(out)];
}
export const pathAllowed = (allowed: string[], path: string) => !allowed.length || allowed.some((a) => path === a || path.startsWith(a.endsWith('/') ? a : `${a}/`));
const PATH_OK = /^\/[A-Za-z0-9._~!$&'()*+,;=:@%/-]*$/;

/** Sliding-window per-minute limiter (per isolate; Workers can't share memory, so this is a safety net, not a quota). */
const hits = new Map<string, number[]>();
export function rpmAllow(id: string, rpm: number, now = Date.now()): boolean {
  if (!rpm) return true;
  const arr = (hits.get(id) ?? []).filter((t) => now - t < 60_000);
  if (arr.length >= rpm) { hits.set(id, arr); return false; }
  arr.push(now); hits.set(id, arr);
  return true;
}
export const capReached = (cap: number, usedToday: number) => cap > 0 && usedToday >= cap;
export const _resetConnState = () => { hits.clear(); cache = null; U.day = ''; U.base = {}; U.delta = {}; U.inflight = {}; U.loadedAt = 0; U.flushedAt = 0; };

// ---------------------------------------------------------------- storage (config row + counters row)
const CFG_KEY = 'conn:v1';
const USE_KEY = 'conn:use';
let cache: { at: number; doc: Doc } | null = null;
const TTL = 30_000;

/**
 * Config reader. Runtime callers (AI/notify/call paths) are tolerant: on a D1 read failure they keep serving the
 * last good copy (kill switch and limits stay effective) and only fall back to "no connections" when never loaded.
 * Management callers pass strict=true: a failed read must NEVER look like an empty config (a write would wipe it).
 */
export async function readDoc(env: Env, fresh = false, strict = false): Promise<Doc> {
  if (!fresh && cache && Date.now() - cache.at < TTL) return cache.doc;
  try {
    await ensureState(env).catch(() => undefined);
    const r = await env.DB.prepare('SELECT value FROM kstate WHERE key=?').bind(CFG_KEY).first<{ value: string }>();
    let doc = emptyDoc();
    if (r?.value) { const p = parseJ<Doc | null>(r.value, null); if (p && Array.isArray(p.items)) doc = { v: 1, kill: Boolean(p.kill), wai: p.wai !== false, items: p.items }; }
    cache = { at: Date.now(), doc };
    return doc;
  } catch (e) {
    if (strict) fail(503, 'read_cap', /limit|exceeded/i.test(String(e)) ? 'قاعدة البيانات وصلت حد القراءة اليومي المجاني — هترجع الساعة 2 بالليل بتوقيت القاهرة' : 'مقدرتش أقرا الإعدادات دلوقتي — جرّب تاني');
    if (cache) { cache = { at: Date.now() - TTL + 10_000, doc: cache.doc }; return cache.doc; } // stale-if-error, retry in 10 s
    return emptyDoc();
  }
}
/** Throws when D1 refuses the write (free daily write cap) — the API turns that into a clear 503. */
export async function writeDoc(env: Env, doc: Doc) {
  await ensureState(env);
  await env.DB.prepare('INSERT INTO kstate (key,value,exp) VALUES (?,?,NULL) ON CONFLICT(key) DO UPDATE SET value=excluded.value, exp=NULL').bind(CFG_KEY, JSON.stringify(doc)).run();
  cache = { at: Date.now(), doc };
}

interface Rec { calls: number; errors: number; lastAt: number | null; lastMs: number | null; lastStatus: number | null; lastErr: string | null }
const blank = (): Rec => ({ calls: 0, errors: 0, lastAt: null, lastMs: null, lastStatus: null, lastErr: null });
const U = { day: '', base: {} as Record<string, Rec>, delta: {} as Record<string, Rec>, inflight: {} as Record<string, Rec>, loadedAt: 0, flushedAt: 0 };
const merge = (a: Rec | undefined, b: Rec | undefined): Rec => {
  const x = a ?? blank(), y = b ?? blank();
  const newer = (y.lastAt ?? 0) >= (x.lastAt ?? 0) && y.lastAt != null ? y : x;
  return { calls: x.calls + y.calls, errors: x.errors + y.errors, lastAt: newer.lastAt, lastMs: newer.lastMs, lastStatus: newer.lastStatus, lastErr: newer.lastErr };
};
async function readUse(env: Env, strict = false): Promise<Record<string, Rec>> {
  try {
    const r = await env.DB.prepare('SELECT value FROM kstate WHERE key=?').bind(USE_KEY).first<{ value: string }>();
    const p = r?.value ? parseJ<{ day: string; c: Record<string, Rec> } | null>(r.value, null) : null;
    return p && p.day === cairoDay() ? p.c : {};
  } catch (e) { if (strict) throw e; return {}; }
}
async function loadUsage(env: Env) {
  const day = cairoDay();
  if (U.day !== day) { U.day = day; U.base = {}; U.delta = {}; U.loadedAt = 0; }
  if (Date.now() - U.loadedAt > TTL) { U.base = await readUse(env); U.loadedAt = Date.now(); }
}
export const usageOf = (id: string): Rec => merge(merge(U.base[id], U.inflight[id]), U.delta[id]);
export async function usageFor(env: Env, id: string): Promise<Rec> { await loadUsage(env); return usageOf(id); }
function note(id: string, ok: boolean, ms: number, status: number | null, err: string | null) {
  const d = (U.delta[id] ??= blank());
  d.calls++; if (!ok) d.errors++;
  d.lastAt = Date.now(); d.lastMs = ms; d.lastStatus = status; d.lastErr = ok ? null : err;
}
/** Write counters only when something changed and at most every 2 minutes (or when forced). */
export async function flushUsage(env: Env, force = false) {
  if (!Object.keys(U.delta).length) return;
  if (!force && Date.now() - U.flushedAt < 120_000) return;
  U.flushedAt = Date.now();
  const d = U.delta; U.delta = {}; U.inflight = d;
  try {
    await ensureState(env);
    const cur = await readUse(env, true); // a failed read must not overwrite today's totals
    const out: Record<string, Rec> = { ...cur };
    for (const [id, r] of Object.entries(d)) out[id] = merge(cur[id], r);
    await env.DB.prepare('INSERT INTO kstate (key,value,exp) VALUES (?,?,NULL) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(USE_KEY, JSON.stringify({ day: cairoDay(), c: out })).run();
    U.base = out; U.loadedAt = Date.now();
  } catch {
    for (const [id, r] of Object.entries(d)) U.delta[id] = merge(U.delta[id], r); // keep in memory, retry later
  } finally { U.inflight = {}; }
}

// ---------------------------------------------------------------- public shape (never contains the key)
export function publicConn(c: Conn) {
  const { keySealed, headersSealed, ...rest } = c;
  return { ...rest, hasKey: Boolean(keySealed), keyMask: keySealed ? maskKey(null, c.keyLast4) || '••••' : '', hasHeaders: Boolean(headersSealed), usage: usageOf(c.id) };
}

// ---------------------------------------------------------------- create / update
export interface ConnInput {
  name?: unknown; provider?: unknown; mode?: unknown; baseUrl?: unknown; apiKey?: unknown; clearKey?: unknown; model?: unknown;
  authStyle?: unknown; authName?: unknown; headers?: unknown; target?: unknown; from?: unknown; enabled?: unknown;
  uses?: unknown; purposes?: unknown; priority?: unknown; dailyCap?: unknown; rpm?: unknown; timeoutMs?: unknown; allowedPaths?: unknown; note?: unknown;
}
const txt = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const num = (v: unknown, d: number, lo: number, hi: number) => { const n = Number(v); return Number.isFinite(n) && v !== '' && v != null ? Math.min(hi, Math.max(lo, Math.round(n))) : d; };
const pick = <T extends string>(v: unknown, all: readonly T[], d: T[]): T[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is T => typeof x === 'string' && (all as readonly string[]).includes(x)))] : d);

export const sanitizeKey = (v: unknown): string => {
  const k = typeof v === 'string' ? v.trim() : '';
  if (!k) return '';
  if (k.length < 4 || k.length > 500 || !/^[\x21-\x7e]+$/.test(k)) fail(400, 'bad_key', 'المفتاح لازم يكون حروف وأرقام ورموز إنجليزي من غير مسافات (4–500 حرف)');
  return k;
};

export async function buildConn(env: Env, old: Conn | null, input: ConnInput): Promise<Conn> {
  if (!env.FIELD_KEYS) fail(503, 'no_field_keys', 'التشفير مش متفعّل على السيرفر (FIELD_KEYS) — مش هحفظ مفتاح من غير تشفير');
  const id = old?.id ?? `cn_${uid().replace(/[^A-Za-z0-9]/g, '').slice(0, 10)}`;
  const provider = providerById(old?.provider ?? txt(input.provider, 30));
  if (!provider) fail(400, 'bad_provider', 'نوع الربط مش معروف');
  const p = provider!;
  const mode = (input.mode === 'key' || input.mode === 'key_url' ? input.mode : old?.mode) ?? (p.keyOnly ? 'key' : 'key_url');
  let baseUrl = old?.baseUrl ?? p.base ?? '';
  if (mode === 'key') {
    if (!p.keyOnly) fail(400, 'needs_url', 'النوع ده محتاج رابط حقيقي مع المفتاح');
    baseUrl = p.base!;
  } else if (input.baseUrl !== undefined || !old) {
    const raw = txt(input.baseUrl, 300);
    if (!raw) { if (!p.base) fail(400, 'needs_url', 'اكتب الرابط الحقيقي (https://…)'); baseUrl = p.base!; }
    else { const u = connUrl(raw); if (!u) fail(400, 'bad_url', 'الرابط مش مقبول: لازم https على بورت 443 ودومين حقيقي (مش IP ولا عنوان داخلي ولا خدماتنا)، من غير باسورد أو ?query'); baseUrl = u!; }
  }
  if (!baseUrl) fail(400, 'needs_url', 'الرابط ناقص');

  let keySealed = old?.keySealed ?? null, keyLast4 = old?.keyLast4 ?? null;
  const key = sanitizeKey(input.apiKey);
  if (key) { keySealed = await seal(env.FIELD_KEYS, `conn:${id}`, key); keyLast4 = last4Of(key); }
  else if (input.clearKey === true) { keySealed = null; keyLast4 = null; }
  if (!keySealed && p.keyRequired) fail(400, 'needs_key', 'المفتاح (API key) مطلوب للنوع ده');

  let headersSealed = old?.headersSealed ?? null, headerNames = old?.headerNames ?? [];
  if (input.headers !== undefined) {
    const keep = old?.headersSealed ? parseJ<Record<string, string>>(await open(env.FIELD_KEYS, `connh:${id}`, old.headersSealed).catch(() => '{}'), {}) : {};
    const h = cleanHeaders(input.headers, keep);
    headerNames = Object.keys(h);
    headersSealed = headerNames.length ? await seal(env.FIELD_KEYS, `connh:${id}`, JSON.stringify(h)) : null;
  }

  const purposes = pick(input.purposes ?? old?.purposes, PURPOSES.map((x) => x.id), old?.purposes ?? [p.purposes[0]!]).filter((x) => p.purposes.includes(x));
  if (!purposes.length) fail(400, 'bad_purpose', `الغرض مش مناسب لـ ${p.nameAr}`);
  const authStyle = (['bearer', 'header', 'query', 'path', 'none'] as const).find((s) => s === input.authStyle) ?? old?.authStyle ?? p.auth;
  if (authStyle === 'path' && p.id !== 'telegram') fail(400, 'bad_auth', 'طريقة المصادقة دي لتيليجرام بس');
  const authName = txt(input.authName, 40) || old?.authName || p.authName || (authStyle === 'query' ? 'key' : authStyle === 'header' ? 'x-api-key' : '');
  if (authName && !/^[A-Za-z0-9_-]{1,40}$/.test(authName)) fail(400, 'bad_auth', 'اسم الهيدر/البارامتر مش صالح');
  const model = input.model !== undefined ? txt(input.model, 80) : old?.model ?? p.model ?? '';
  if (model && !/^[A-Za-z0-9._:/@-]{1,80}$/.test(model)) fail(400, 'bad_model', 'اسم الموديل مش صالح');
  const target = input.target !== undefined ? txt(input.target, 200) : old?.target ?? '';
  if (p.id === 'telegram' && !/^-?\d{3,20}$|^@[A-Za-z0-9_]{4,40}$/.test(target)) fail(400, 'needs_target', 'اكتب Chat ID لتيليجرام (رقم أو @channel)');
  if (p.id === 'ntfy' && !/^[A-Za-z0-9_-]{4,64}$/.test(target)) fail(400, 'needs_target', 'اسم قناة ntfy: 4–64 حرف إنجليزي/أرقام/_/-');
  const now = nowIso();
  return {
    id, name: txt(input.name, 60) || old?.name || p.nameAr, provider: p.id, mode, baseUrl, model, authStyle, authName,
    keySealed, keyLast4, headersSealed, headerNames, target, from: input.from !== undefined ? txt(input.from, 120) : old?.from ?? '',
    enabled: input.enabled !== undefined ? input.enabled === true : old?.enabled ?? false,
    uses: pick(input.uses ?? old?.uses, USES.map((x) => x.id), old?.uses ?? ['site', 'app', 'agents', 'brain']),
    purposes, priority: num(input.priority, old?.priority ?? 50, 1, 99), dailyCap: num(input.dailyCap, old?.dailyCap ?? 200, 0, 1_000_000),
    rpm: num(input.rpm, old?.rpm ?? 20, 0, 600), timeoutMs: num(input.timeoutMs, old?.timeoutMs ?? 15_000, 1000, 60_000),
    allowedPaths: input.allowedPaths !== undefined ? cleanPaths(input.allowedPaths) : old?.allowedPaths ?? [],
    note: input.note !== undefined ? txt(input.note, 300) : old?.note ?? '', createdAt: old?.createdAt ?? now, updatedAt: now,
  };
}

// ---------------------------------------------------------------- calling a connection
export interface CallOpts { path: string; method?: string; json?: unknown; body?: string; query?: Record<string, string>; headers?: Record<string, string>; test?: boolean }
export interface CallResult { ok: boolean; status: number; ms: number; text: string; json?: unknown; error?: string; blocked?: 'disabled' | 'kill' | 'cap' | 'rate' | 'path' | 'url' | 'nokey' }
const UA = 'SafqaBot/6 (+https://safqaeg.pages.dev)';
const MAX_BODY = 262_144;

async function readCapped(r: Response): Promise<string> {
  if (!r.body) return '';
  const rd = r.body.getReader(); const td = new TextDecoder(); let out = ''; let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; n += value.length; out += td.decode(value, { stream: true }); if (n > MAX_BODY) { await rd.cancel().catch(() => undefined); break; } }
  return out.slice(0, MAX_BODY);
}
const redact = (s: string, secrets: string[]) => secrets.filter((x) => x && x.length >= 4).reduce((t, k) => t.split(k).join('••••'), s);

export async function callConn(env: Env, conn: Conn, o: CallOpts): Promise<CallResult> {
  const blocked = (b: NonNullable<CallResult['blocked']>, error: string): CallResult => ({ ok: false, status: 0, ms: 0, text: '', error, blocked: b });
  const doc = await readDoc(env);
  if (doc.kill) return blocked('kill', 'مفتاح الإيقاف الشامل شغّال');
  if (!conn.enabled && !o.test) return blocked('disabled', 'الربط متوقف');
  const path = o.path === '' ? '' : o.path.startsWith('/') ? o.path : `/${o.path}`;
  if ((path && !PATH_OK.test(path)) || path.includes('..') || path.includes('//')) return blocked('path', 'مسار غير مسموح');
  if (!o.test && path && !pathAllowed(conn.allowedPaths, path)) return blocked('path', 'المسار ده مش في المسارات المسموحة');
  if (!o.test) {
    await loadUsage(env);
    if (capReached(conn.dailyCap, usageOf(conn.id).calls)) return blocked('cap', 'وصل الحد اليومي');
    if (!rpmAllow(conn.id, conn.rpm)) return blocked('rate', 'وصل حد الطلبات في الدقيقة');
  }
  let key = '';
  let custom: Record<string, string> = {};
  try {
    if (conn.keySealed) key = await open(env.FIELD_KEYS, `conn:${conn.id}`, conn.keySealed);
    if (conn.headersSealed) custom = JSON.parse(await open(env.FIELD_KEYS, `connh:${conn.id}`, conn.headersSealed)) as Record<string, string>;
  } catch { return blocked('nokey', 'مش قادر أفك تشفير المفتاح (مفاتيح التشفير اتغيّرت؟)'); }

  // Re-validate on every call: the stored URL must still pass the guard and the final URL must stay on it.
  const base = connUrl(conn.baseUrl);
  if (!base) return blocked('url', 'الرابط مش آمن');
  const bu = new URL(base);
  const segs = conn.authStyle === 'path' ? `${bu.pathname.replace(/\/$/, '')}/bot${key}${path}` : `${bu.pathname.replace(/\/$/, '')}${path}`;
  const url = new URL(`https://${bu.hostname}${segs}`);
  if (url.hostname !== bu.hostname || !outboundOk(url)) return blocked('url', 'الرابط النهائي خرج عن الدومين');
  for (const [k, v] of Object.entries(o.query ?? {})) url.searchParams.set(k, v);
  const headers: Record<string, string> = { 'user-agent': UA, accept: 'application/json, text/plain;q=0.8', ...(o.headers ?? {}), ...custom };
  if (o.json !== undefined) headers['content-type'] = 'application/json';
  if (key) {
    if (conn.authStyle === 'bearer') headers.authorization = `Bearer ${key}`;
    else if (conn.authStyle === 'header') headers[conn.authName || 'x-api-key'] = key;
    else if (conn.authStyle === 'query') url.searchParams.set(conn.authName || 'key', key);
  }
  const method = (o.method ?? (o.json !== undefined || o.body !== undefined ? 'POST' : 'GET')).toUpperCase();
  const t0 = Date.now();
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), conn.timeoutMs);
  try {
    const r = await fetch(url.toString(), { method, headers, body: o.json !== undefined ? JSON.stringify(o.json) : o.body, redirect: 'manual', signal: ac.signal });
    const ms = Date.now() - t0;
    const text = redact(await readCapped(r), [key, ...Object.values(custom)]);
    const redirected = r.status >= 300 && r.status < 400;
    const ok = r.ok && !redirected;
    let json: unknown;
    if (ok) { try { json = JSON.parse(text); } catch { /* not JSON */ } }
    const error = ok ? undefined : redirected ? 'الرابط بيحوّل لمكان تاني (مش بنتبع التحويلات لحماية المفتاح)' : `HTTP ${r.status}`;
    note(conn.id, ok, ms, r.status, error ?? null);
    return { ok, status: r.status, ms, text, json, error };
  } catch (e) {
    const ms = Date.now() - t0;
    const msg = ac.signal.aborted ? `انتهت المهلة (${Math.round(conn.timeoutMs / 1000)}ث)` : redact(String(e).slice(0, 120), [key, ...Object.values(custom)]);
    note(conn.id, false, ms, null, msg);
    return { ok: false, status: 0, ms, text: '', error: msg };
  } finally {
    clearTimeout(timer);
    flushUsage(env).catch(() => undefined);
  }
}

/** Provider-appropriate harmless request for «جرّب الاتصال». */
export async function testConn(env: Env, conn: Conn) {
  const t: Record<string, CallOpts> = {
    openai: { path: '/models', test: true }, groq: { path: '/models', test: true }, openrouter: { path: '/models', test: true }, huggingface: { path: '/models', test: true }, deepseek: { path: '/models', test: true }, openai_compat: { path: '/models', test: true },
    gemini: { path: '/models', query: { pageSize: '1' }, test: true }, telegram: { path: '/getMe', test: true }, ntfy: { path: '/v1/health', test: true }, resend: { path: '/domains', test: true },
  };
  const r = await callConn(env, conn, t[conn.provider] ?? { path: '/', test: true });
  // Custom REST / feed / webhook endpoints often answer GET with 404/405: reachable + not a server error = the link works.
  const soft = !r.ok && r.status >= 400 && r.status < 500 && r.status !== 401 && r.status !== 403 && ['rest', 'feed', 'webhook', 'ntfy'].includes(conn.provider);
  const auth = r.status === 401 || r.status === 403;
  const message = r.ok ? 'الاتصال شغّال' : soft ? `الرابط بيرد (HTTP ${r.status}) — الاتصال سليم` : auth ? 'السيرفر رفض المفتاح (غير صالح أو من غير صلاحية)' : r.error ?? 'فشل الاتصال';
  return { ok: r.ok || soft, status: r.status, ms: r.ms, message, blocked: r.blocked ?? null };
}

// ---------------------------------------------------------------- server-side helpers used by the rest of the Worker
export async function activeFor(env: Env, purpose: Purpose, uses?: Use[]): Promise<Conn[]> {
  const doc = await readDoc(env);
  if (doc.kill) return [];
  return doc.items.filter((c) => c.enabled && c.purposes.includes(purpose) && (!uses || !c.uses.length || c.uses.some((u) => uses.includes(u)))).sort((a, b) => a.priority - b.priority || a.createdAt.localeCompare(b.createdAt));
}
export interface Resolved { conn: ReturnType<typeof publicConn>; call: (o: CallOpts) => Promise<CallResult>; secret: () => Promise<string> }
/** The best enabled connection for a purpose (lowest priority number), or null. The key never leaves the server. */
export async function getConnection(env: Env, purpose: Purpose, use?: Use): Promise<Resolved | null> {
  const [c] = await activeFor(env, purpose, use ? [use] : undefined);
  if (!c) return null;
  return { conn: publicConn(c), call: (o) => callConn(env, c, o), secret: async () => (c.keySealed ? open(env.FIELD_KEYS, `conn:${c.id}`, c.keySealed) : '') };
}
export async function workersAiAllowed(env: Env): Promise<boolean> { return (await readDoc(env)).wai; }

const USES_OF_KIND: Record<string, Use[]> = { ops: ['hub', 'brain'], agent: ['agents', 'site', 'app'], moderation: ['site', 'agents'], appeal: ['site', 'agents'], digest: ['site', 'app'], headline: ['site', 'app'] };
type Msg = { role: 'system' | 'user' | 'assistant'; content: string };

/** A connection Omar labelled or typed as DeepSeek (official provider, name, or api.deepseek.com). Never returns the key. */
export function isDeepseekConn(c: Pick<Conn, 'provider' | 'name' | 'baseUrl'>): boolean {
  let host = '';
  try { host = new URL(c.baseUrl).hostname.toLowerCase(); } catch { /* ignore */ }
  return c.provider === 'deepseek' || /deepseek/i.test(c.name) || /(^|\.)deepseek\.com$/.test(host);
}
export function connHost(c: Pick<Conn, 'baseUrl'>): string {
  try { return new URL(c.baseUrl).hostname.toLowerCase(); } catch { return ''; }
}
export function isNumesFreeDeepseekConn(c: Pick<Conn, 'provider' | 'name' | 'baseUrl' | 'model' | 'uses' | 'purposes'>): boolean {
  return connHost(c) === 'api.numes.ai' && c.model.trim().endsWith(':free') && c.uses.includes('agents') && c.purposes.includes('ai') && isDeepseekConn(c);
}
export async function findDeepseekConn(env: Env): Promise<Conn | null> {
  const doc = await readDoc(env);
  if (doc.kill) return null;
  const items = doc.items.filter((c) => c.enabled && c.keySealed && isNumesFreeDeepseekConn(c));
  items.sort((a, b) => Number(b.provider === 'deepseek') - Number(a.provider === 'deepseek') || a.priority - b.priority);
  return items[0] ?? null;
}
export function completionText(json: unknown, raw = ''): string {
  const take = (j: unknown): string => {
    if (typeof j === 'string') return j.trim();
    if (!j || typeof j !== 'object') return '';
    const o = j as Record<string, unknown>;
    const inner = o.data && typeof o.data === 'object' && !('choices' in o) ? o.data as Record<string, unknown> : o;
    const choices = inner.choices;
    const c0 = Array.isArray(choices) ? choices[0] as Record<string, unknown> | undefined : undefined;
    const msg = (c0?.message && typeof c0.message === 'object' ? c0.message : c0?.delta) as Record<string, unknown> | undefined;
    const content = msg?.content ?? msg?.reasoning_content ?? c0?.text ?? c0?.content;
    if (typeof content === 'string' && content.trim()) return content.trim();
    if (Array.isArray(content)) {
      const joined = content.map((p) => (typeof p === 'string' ? p : (p && typeof p === 'object' ? String((p as { text?: string; content?: string }).text ?? (p as { content?: string }).content ?? '') : ''))).join('').trim();
      if (joined) return joined;
    }
    const harvest = (obj: Record<string, unknown> | undefined) => {
      if (!obj) return '';
      for (const [k, v] of Object.entries(obj)) {
        if (k === 'role' || k === 'name' || k === 'finish_reason' || k === 'index') continue;
        if (typeof v === 'string' && v.trim()) return v.trim();
      }
      return '';
    };
    const harvested = harvest(msg) || harvest(c0);
    if (harvested) return harvested;
    for (const k of ['output_text', 'output', 'response', 'text', 'content', 'answer', 'result']) {
      if (typeof inner[k] === 'string' && (inner[k] as string).trim()) return (inner[k] as string).trim();
    }
    return '';
  };
  return take(json) || (() => { try { return take(JSON.parse(raw)); } catch { return ''; } })();
}

export async function chatViaConn(env: Env, conn: Conn, messages: Msg[], maxTokens: number, temperature: number, extra?: Record<string, unknown>): Promise<{ text: string; model: string } | null> {
  const def = providerById(conn.provider);
  const model = conn.model || def?.model || 'deepseek-chat';
  if (def?.aiKind === 'gemini') return null;
  const json = { model, messages, max_tokens: maxTokens, temperature, ...(extra ?? {}), ...(isNumesFreeDeepseekConn(conn) ? { provider: { max_price: { prompt: 0, completion: 0 } } } : {}) };
  const r = await callConn(env, conn, { path: '/chat/completions', json });
  if (!r.ok) return null;
  const text = completionText(r.json, r.text);
  if (!text) {
    const redact = (v: unknown): unknown => typeof v === 'string' ? `str:${v.length}` : Array.isArray(v) ? v.map(redact) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v as object).map(([k, x]) => [k, redact(x)])) : v;
    const j = r.json as { choices?: unknown[] } | undefined;
    console.log('conn chat empty', conn.provider, r.status, redact(j?.choices?.[0] ?? j));
  }
  return text ? { text, model: `${conn.provider}:${model}` } : null;
}


/** Chat completion through the owner's enabled AI connections, in priority order. null → use Workers AI. */
export async function chatViaConnections(env: Env, kind: string, messages: Msg[], maxTokens: number, temperature: number): Promise<{ text: string; model: string } | null> {
  let list: Conn[];
  try { list = await activeFor(env, 'ai', USES_OF_KIND[kind]); } catch { return null; }
  for (const c of list) {
    const def = providerById(c.provider);
    if (!def?.aiKind || !c.model) continue;
    let r: CallResult;
    if (def.aiKind === 'gemini') {
      const sys = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
      r = await callConn(env, c, { path: `/models/${c.model}:generateContent`, json: { ...(sys ? { systemInstruction: { parts: [{ text: sys }] } } : {}), contents: messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })), generationConfig: { maxOutputTokens: maxTokens, temperature } } });
    } else {
      r = await callConn(env, c, { path: '/chat/completions', json: { model: c.model, messages, max_tokens: maxTokens, temperature } });
    }
    if (!r.ok) continue;
    const j = r.json as { choices?: { message?: { content?: string } }[]; candidates?: { content?: { parts?: { text?: string }[] } }[] } | undefined;
    const text = (j?.choices?.[0]?.message?.content ?? j?.candidates?.[0]?.content?.parts?.map((x) => x.text ?? '').join('') ?? '').trim();
    if (text) return { text, model: `${c.provider}:${c.model}` };
  }
  return null;
}

export async function hasNotifyConnections(env: Env): Promise<boolean> {
  try { return (await activeFor(env, 'notify')).length > 0; } catch { return false; }
}
const plain = (h: string) => {
  let s = h;
  let prev: string;
  do {
    prev = s;
    s = s.replace(/<[^>]*>/g, '');
  } while (s !== prev);
  return s.replace(/[<>]/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
};
/** Sends an owner notification (Telegram-HTML text) through every enabled «إشعارات» connection. Returns how many accepted it. */
export async function notifyViaConnections(env: Env, html: string): Promise<number> {
  let list: Conn[];
  try { list = await activeFor(env, 'notify'); } catch { return 0; }
  let ok = 0;
  const text = plain(html);
  const [title, ...rest] = text.split('\n');
  for (const c of list) {
    let r: CallResult | null = null;
    if (c.provider === 'telegram') r = await callConn(env, c, { path: '/sendMessage', json: { chat_id: c.target, text: html.slice(0, 3900), parse_mode: 'HTML', disable_web_page_preview: true } });
    else if (c.provider === 'ntfy') r = await callConn(env, c, { path: '/', json: { topic: c.target, title: (title || 'صفقة').slice(0, 120), message: (rest.join('\n').trim() || text).slice(0, 900), priority: 4, tags: ['rotating_light'], click: 'https://safqa-admin.pages.dev' } });
    else if (c.provider === 'webhook' || c.provider === 'rest') r = await callConn(env, c, { path: '', json: { source: 'safqa', title, text, html, at: nowIso() } });
    if (r?.ok) ok++;
  }
  return ok;
}
export const _isSealed = isSealed;
