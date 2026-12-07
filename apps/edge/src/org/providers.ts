// Provider registry + budget-aware fallback chain for the AI organisation. ONLY open-weight models, each provider used
// inside its own published free limits with ONE account/key per provider (no key pools, no multi-account quota stacking,
// no limit evasion). Order: the owner's own self-hosted server (no quota) → Cloudflare Workers AI (free daily neurons) →
// optional keyed providers the owner adds in the Hub (Groq / Gemini API (Gemma) / OpenRouter :free / SambaNova / NVIDIA NIM / HF),
// rotated by quota left today, with a per-provider circuit breaker. Sources + limits: docs/free-llm-providers.md.
// When everything is spent for the day, chat() returns null and the engine queues the work for later instead of failing.
// Keys are sealed with FIELD_KEYS (AES-GCM) and are never returned to the Hub (write-only, shown as «محفوظ»).
import { open, seal } from '../security/crypto';
import { activeFor, callConn, type Conn, providerById, workersAiAllowed } from '../connections';
import type { Env } from '../util';

export type Kind = 'selfhost' | 'workers-ai' | 'groq' | 'gemini' | 'openrouter' | 'nvidia' | 'hf' | 'sambanova' | 'github';
export type Tier = 'smart' | 'fast' | 'cheap';
export type Msg = { role: 'system' | 'user' | 'assistant'; content: string };

/** Verified live on Dec 1 2026 (Workers AI model catalog + test calls on this account's Free plan). */
export const WORKERS_AI: Record<Tier, string[]> = {
  smart: ['@cf/qwen/qwen3.8-27b', '@cf/openai/gpt-oss-120b', '@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/zai-org/glm-4.7-flash'],
  fast: ['@cf/google/gemma-4-26b-a4b-it', '@cf/meta/llama-4-scout-17b-16e-instruct', '@cf/mistralai/mistral-small-3.1-24b-instruct', '@cf/openai/gpt-oss-20b', '@cf/meta/llama-3.1-70b-instruct'],
  cheap: ['@cf/openai/gpt-oss-20b', '@cf/meta/llama-3.1-8b-instruct-fp8-fast', '@cf/meta/llama-3.2-3b-instruct', '@cf/ibm-granite/granite-4.0-h-micro'],
};
export const IMAGE_MODEL = '@cf/black-forest-labs/flux-1-schnell';

export interface Preset { kind: Kind; ar: string; base: string; keyNeeded: boolean; models: string[]; dailyCap: number; rpm: number; note: string; signup?: string }
/** Free limits from each provider's own docs (Dec 2026). Our caps sit a little UNDER them. */
export const PRESETS: Record<Exclude<Kind, 'workers-ai'>, Preset> = {
  selfhost: { kind: 'selfhost', ar: 'سيرفرك الخاص (Ollama / vLLM / llama.cpp / LM Studio)', base: '', keyNeeded: false, models: ['qwen3:8b'], dailyCap: 0, rpm: 30, note: 'من غير حصة: بيشتغل على جهازك أو سيرفرك. لازم رابط https (مثلًا Cloudflare Tunnel).' },
  groq: { kind: 'groq', ar: 'Groq (مجاني)', base: 'https://api.groq.com/openai/v1', keyNeeded: true, models: ['qwen/qwen3.8-27b', 'openai/gpt-oss-120b', 'openai/gpt-oss-20b'], dailyCap: 900, rpm: 25, note: 'الخطة المجانية: حوالي 1000 طلب/يوم و30 طلب/دقيقة لكل موديل.', signup: 'https://console.groq.com/keys' },
  gemini: { kind: 'gemini', ar: 'Google AI Studio (موديلات Gemma المفتوحة)', base: 'https://generativelanguage.googleapis.com/v1beta/openai', keyNeeded: true, models: [], dailyCap: 400, rpm: 10, note: 'مجاني من غير كارت. تنبيه: جوجل بتستخدم بيانات الخطة المجانية لتحسين منتجاتها — متبعتش بيانات شخصية. دوس «اختبار» عشان يجيب أسماء موديلات Gemma.', signup: 'https://aistudio.google.com/apikey' },
  openrouter: { kind: 'openrouter', ar: 'OpenRouter (موديلات :free بس)', base: 'https://openrouter.ai/api/v1', keyNeeded: true, models: ['google/gemma-4-31b-it:free', 'google/gemma-4-26b-a4b-it:free', 'nvidia/nemotron-3-ultra-550b-a55b:free'], dailyCap: 45, rpm: 15, note: 'الموديلات المجانية: 50 طلب/يوم و20/دقيقة. بنستخدم بس اللي آخرها :free.', signup: 'https://openrouter.ai/keys' },
  nvidia: { kind: 'nvidia', ar: 'NVIDIA NIM (تجربة مجانية)', base: 'https://integrate.api.nvidia.com/v1', keyNeeded: true, models: [], dailyCap: 300, rpm: 30, note: 'مجاني للتجربة والنماذج الأولية (حوالي 40 طلب/دقيقة). مش للإنتاج حسب شروطهم — احتياطي بس.', signup: 'https://build.nvidia.com' },
  sambanova: { kind: 'sambanova', ar: 'SambaNova Cloud (مجاني من غير كارت)', base: 'https://api.sambanova.ai/v1', keyNeeded: true, models: ['gpt-oss-120b', 'gemma-4-31B-it'], dailyCap: 36, rpm: 15, note: 'الخطة المجانية (من غير كارت): 20 طلب/دقيقة و20 طلب/يوم و200 ألف توكن/يوم لكل موديل. موديلاتهم «Preview» للتجربة — احتياطي أخير بس.', signup: 'https://cloud.sambanova.ai/apis' },
  hf: { kind: 'hf', ar: 'Hugging Face Inference', base: 'https://router.huggingface.co/v1', keyNeeded: true, models: ['Qwen/Qwen3.8-27B', 'deepseek-ai/DeepSeek-V4.1-Flash', 'google/gemma-4-31B-it'], dailyCap: 50, rpm: 10, note: 'الحساب المجاني دلوقتي من غير رصيد شهري (PRO بس $2/شهر). يشتغل بس لو عندك رصيد — متدفعش حاجة عشانه.', signup: 'https://huggingface.co/settings/tokens' },
  github: { kind: 'github', ar: 'GitHub Models (مجاني بتوكن GitHub)', base: 'https://models.github.ai/inference', keyNeeded: true, models: ['deepseek/DeepSeek-R1', 'meta/Llama-3.3-70B-Instruct', 'microsoft/Phi-4'], dailyCap: 120, rpm: 15, note: 'مجاني باستخدام GitHub Personal Access Token (صلاحية models:read). ممتاز للمهام البرمجية والتحليل بدون بطاقة ائتمان.', signup: 'https://github.com/settings/tokens' },
};

export interface ProviderCfg {
  id: string; kind: Exclude<Kind, 'workers-ai'>; label: string; baseUrl: string; key?: string | null; models: string[];
  dailyCap: number; rpm: number; enabled: boolean; addedAt: string; lastTest?: { at: string; ok: boolean; ms: number; note: string };
}
export interface ProvUse { req: number; ok: number; fail: number; neurons: number; tokens: number; last?: string; err?: string; exhausted?: boolean; streak?: number; openUntil?: number; trips?: number }
export interface Usage { day: string; prov: Record<string, ProvUse>; tools: Record<string, number>; neurons: number; queuedNoQuota: number; reads?: number }

export const freshUsage = (day: string): Usage => ({ day, prov: {}, tools: {}, neurons: 0, queuedNoQuota: 0, reads: 0 });

/** Open-weight model names only (the org never routes to closed models even if a connection points at one). */
export const OPEN_MODEL = /qwen|qwq|deepseek|llama|gemma|mistral|mixtral|gpt-oss|nemotron|phi-?\d|glm|granite|olmo|smollm/i;
/**
 * The owner's 🔌 «الربط والمفاتيح» connections (T-11 manager) that are enabled for «الوكلاء», purpose ai, OpenAI-style
 * and serving an open-weight model. They keep their OWN caps, rate limits, kill switch, SSRF guard and counters.
 */
export async function hubConnections(env: Env): Promise<{ conns: Conn[]; wai: boolean }> {
  try {
    const [list, wai] = await Promise.all([activeFor(env, 'ai', ['agents']), workersAiAllowed(env)]);
    return { conns: list.filter((c) => providerById(c.provider)?.aiKind === 'openai' && OPEN_MODEL.test(c.model)), wai };
  } catch { return { conns: [], wai: true }; }
}

const pu = (u: Usage, id: string) => (u.prov[id] ??= { req: 0, ok: 0, fail: 0, neurons: 0, tokens: 0 });
export const neuronBudget = (env: Env) => Math.max(500, Number((env as unknown as { ORG_NEURON_BUDGET?: string }).ORG_NEURON_BUDGET ?? 3500));

// ---------------------------------------------------------------- SSRF guard for owner-supplied base URLs
const OWN = /(^|\.)(safqa-api\.safqaeg\.workers\.dev|safqaeg\.pages\.dev|safqa-admin\.pages\.dev)$/i;
/** https only (any port), real hostnames only. http is allowed ONLY for hosts listed in ORG_SELFHOST_ALLOW (comma list). */
export function baseUrlOk(env: Env, raw: string): { ok: true; url: string } | { ok: false; why: string } {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return { ok: false, why: 'الرابط مش صحيح' }; }
  const h = u.hostname.toLowerCase().replace(/\.$/, '');
  const allow = String((env as unknown as { ORG_SELFHOST_ALLOW?: string }).ORG_SELFHOST_ALLOW ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (u.username || u.password) return { ok: false, why: 'متحطش اسم مستخدم أو باسورد في الرابط — حط المفتاح في خانة المفتاح' };
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && allow.includes(h))) return { ok: false, why: 'لازم https (أو ضيف الهوست في ORG_SELFHOST_ALLOW)' };
  if (!h.includes('.') || h.startsWith('[') || /^[\d.]+$/.test(h) || /^0x/i.test(h)) return { ok: false, why: 'ممنوع عناوين IP مباشرة — استخدم اسم دومين (مثلًا Cloudflare Tunnel)' };
  if (/(^|\.)(localhost|local|internal|lan|intranet|home|corp|arpa)$/.test(h)) return { ok: false, why: 'ممنوع عناوين الشبكة الداخلية' };
  if (OWN.test(h)) return { ok: false, why: 'ده عنوان صفقة نفسها' };
  if (u.search || u.hash) return { ok: false, why: 'من غير ? أو # في الرابط' };
  const path = u.pathname.replace(/\/+$/, '');
  return { ok: true, url: `${u.origin}${path || '/v1'}` };
}

export function maskProvider(p: ProviderCfg, use?: ProvUse) {
  const { key, ...rest } = p;
  return { ...rest, hasKey: Boolean(key), use: use ?? null, preset: PRESETS[p.kind] ? { ar: PRESETS[p.kind].ar, note: PRESETS[p.kind].note, signup: PRESETS[p.kind].signup ?? null } : null };
}

export async function buildProvider(env: Env, input: Record<string, unknown>, prev?: ProviderCfg): Promise<ProviderCfg> {
  const kind = String(input.kind ?? prev?.kind ?? '') as ProviderCfg['kind'];
  const pre = PRESETS[kind];
  if (!pre) throw new Error('نوع مزوّد مش معروف');
  const rawBase = String(input.baseUrl ?? prev?.baseUrl ?? pre.base).trim();
  if (!rawBase) throw new Error('حط رابط السيرفر (Base URL)');
  const chk = baseUrlOk(env, rawBase);
  if (!chk.ok) throw new Error(chk.why);
  if (kind !== 'selfhost' && chk.url !== pre.base) throw new Error('الرابط ده لازم يفضل الرابط الرسمي للمزوّد');
  const newKey = typeof input.key === 'string' && input.key.trim() ? input.key.trim().slice(0, 400) : null;
  if (newKey && !env.FIELD_KEYS) throw new Error('مفيش FIELD_KEYS — مش هنحفظ مفتاح من غير تشفير');
  const key = newKey ? await seal(env.FIELD_KEYS, 'org-provider', newKey) : input.clearKey ? null : prev?.key ?? null;
  if (pre.keyNeeded && !key) throw new Error('المزوّد ده محتاج مفتاح API');
  const models = Array.isArray(input.models) ? (input.models as unknown[]).map((m) => String(m).trim().slice(0, 120)).filter(Boolean).slice(0, 8) : prev?.models ?? pre.models;
  if (kind === 'openrouter' && models.some((m) => !m.endsWith(':free'))) throw new Error('في OpenRouter بنستخدم الموديلات اللي آخرها :free بس');
  const cap = Number(input.dailyCap ?? prev?.dailyCap ?? pre.dailyCap);
  return {
    id: prev?.id ?? `${kind}-${crypto.randomUUID().slice(0, 6)}`, kind, label: String(input.label ?? prev?.label ?? pre.ar).slice(0, 60), baseUrl: chk.url, key, models,
    // Never above the provider's own free cap (selfhost: 0 = no quota).
    dailyCap: kind === 'selfhost' ? Math.max(0, cap) : Math.max(1, Math.min(pre.dailyCap, cap)),
    rpm: Math.max(1, Math.min(pre.rpm, Number(input.rpm ?? prev?.rpm ?? pre.rpm))), enabled: input.enabled === undefined ? prev?.enabled ?? true : Boolean(input.enabled), addedAt: prev?.addedAt ?? new Date().toISOString(), lastTest: prev?.lastTest,
  };
}

// ---------------------------------------------------------------- circuit breaker + rotation
/** 3 failures in a row open the circuit: 2 min, then 4, 8 … up to 60 min (reset on the first success). A 429 with a
 *  short Retry-After opens it for exactly that long. Open circuits are skipped by chain(), so one dead provider costs
 *  at most 3 wasted calls instead of one per agent run. */
export const circuitOpen = (u: ProvUse | undefined, now = Date.now()) => Boolean(u?.openUntil && u.openUntil > now);
export function noteFail(u: ProvUse, retryAfterS?: number) {
  u.streak = (u.streak ?? 0) + 1;
  if (retryAfterS && retryAfterS > 0 && retryAfterS <= 3600) { u.openUntil = Date.now() + retryAfterS * 1000; return; }
  if (u.streak >= 3) { u.trips = (u.trips ?? 0) + 1; u.openUntil = Date.now() + Math.min(60, 2 ** u.trips) * 60_000; u.streak = 0; }
}
export function noteOk(u: ProvUse) { u.streak = 0; u.openUntil = undefined; u.trips = 0; }
/** Models are listed strongest → lightest: reasoning work takes the first, quick/cheap work the lightest. */
export const modelFor = (p: { models: string[] }, tier: Tier) => (tier === 'smart' ? p.models[0] : tier === 'cheap' ? p.models[p.models.length - 1] : p.models[Math.min(1, p.models.length - 1)])!;
/** Remaining share of today's free cap (selfhost / uncapped = 1). Used to rotate keyed providers fairly. */
export const remaining = (p: ProviderCfg, u?: ProvUse) => (p.dailyCap ? Math.max(0, 1 - (u?.req ?? 0) / p.dailyCap) : 1);

// ---------------------------------------------------------------- calls
const minute = new Map<string, number[]>(); // per-provider request timestamps (DO instance memory)
function rpmOk(id: string, rpm: number) {
  const now = Date.now();
  const a = (minute.get(id) ?? []).filter((t) => now - t < 60_000);
  minute.set(id, a);
  if (a.length >= rpm) return false;
  a.push(now);
  return true;
}
const clean = (t: string) => t.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/^\s*<think>[\s\S]*$/i, '').trim();
function contentOf(out: unknown): { text: string; neurons?: number; tokens?: number } {
  const o = out as { response?: unknown; choices?: { message?: { content?: unknown } }[]; usage?: { neurons?: number; total_tokens?: number } };
  const c = o?.response ?? o?.choices?.[0]?.message?.content ?? '';
  const text = typeof c === 'string' ? c : c && typeof c === 'object' ? JSON.stringify(c) : '';
  return { text: clean(text), neurons: o?.usage?.neurons, tokens: o?.usage?.total_tokens };
}

async function openaiCompat(env: Env, p: ProviderCfg, model: string, msgs: Msg[], maxTokens: number, temperature: number) {
  const chk = baseUrlOk(env, p.baseUrl);
  if (!chk.ok) throw new Error(chk.why);
  const key = p.key ? await open(env.FIELD_KEYS, 'org-provider', p.key) : null;
  const headers: Record<string, string> = { 'content-type': 'application/json', 'user-agent': 'SafqaOrg/1.0 (+https://safqaeg.pages.dev)' };
  if (key) headers.authorization = `Bearer ${key}`;
  if (p.kind === 'openrouter') { headers['HTTP-Referer'] = 'https://safqaeg.pages.dev'; headers['X-Title'] = 'Safqa'; }
  const r = await fetch(`${chk.url}/chat/completions`, { method: 'POST', headers, redirect: 'manual', body: JSON.stringify({ model, messages: msgs, max_tokens: maxTokens, temperature, stream: false }), signal: AbortSignal.timeout(p.kind === 'selfhost' ? 90_000 : 45_000) });
  if (r.status === 429) throw Object.assign(new Error('429 limit'), { limit: true, retryAfter: Number(r.headers.get('retry-after') ?? 0) || undefined });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return contentOf(await r.json());
}

export interface ChatReq { tier: Tier; pin?: string | null; messages: Msg[]; maxTokens?: number; temperature?: number }
export interface ChatOut { text: string; provider: string; model: string; neurons: number }

/** Plans the fallback chain: [providerId, model] pairs in order. pin = "providerId|model" chosen in the Hub. */
export function chain(env: Env, list: ProviderCfg[], use: Usage, req: ChatReq, hub: { conns: Conn[]; wai: boolean } = { conns: [], wai: true }): [string, string][] {
  const out: [string, string][] = [];
  const live = list.filter((p) => p.enabled && (!p.dailyCap || (use.prov[p.id]?.req ?? 0) < p.dailyCap) && !use.prov[p.id]?.exhausted && !circuitOpen(use.prov[p.id]) && p.models.length);
  for (const p of live.filter((x) => x.kind === 'selfhost')) out.push([p.id, modelFor(p, req.tier)]);
  // Hub connections with the owner's own URL (self-hosted) right after our self-hosted ones; key-only ones after Workers AI.
  for (const c of hub.conns.filter((x) => x.mode === 'key_url')) out.push([`conn:${c.id}`, c.model]);
  const budget = neuronBudget(env);
  const waOk = hub.wai && use.neurons < budget && !use.prov['workers-ai']?.exhausted && !circuitOpen(use.prov['workers-ai']);
  // Budget-aware: past 60% of the day's neurons, «smart» work steps down to the cheaper MoE models.
  const tier: Tier = req.tier === 'smart' && use.neurons > budget * 0.6 ? 'fast' : req.tier;
  const waModel = (m: string) => !circuitOpen(use.prov[`wa:${m}`]) && !use.prov[`wa:${m}`]?.exhausted;
  if (waOk) for (const m of WORKERS_AI[tier].filter(waModel)) out.push(['workers-ai', m]);
  // Keyed free tiers: the one with the most quota left today goes first (ties: the order below = speed/quality).
  const pref = ['groq', 'gemini', 'openrouter', 'sambanova', 'nvidia', 'hf'];
  const keyed = live.filter((x) => x.kind !== 'selfhost').sort((a, b) => remaining(b, use.prov[b.id]) - remaining(a, use.prov[a.id]) || pref.indexOf(a.kind) - pref.indexOf(b.kind));
  for (const p of keyed) out.push([p.id, modelFor(p, req.tier)]);
  for (const c of hub.conns.filter((x) => x.mode !== 'key_url')) out.push([`conn:${c.id}`, c.model]);
  if (waOk && tier !== 'cheap') for (const m of WORKERS_AI.cheap.filter(waModel)) if (!out.some((x) => x[1] === m)) out.push(['workers-ai', m]);
  if (req.pin) {
    const [pid, pm] = req.pin.split('|');
    const ok = pid === 'workers-ai' ? waOk && Object.values(WORKERS_AI).some((ms) => ms.includes(pm ?? '')) : pid?.startsWith('conn:') ? out.some((x) => x[0] === pid) : live.some((p) => p.id === pid && p.models.includes(pm ?? ''));
    if (ok && pid && pm) return [[pid, pm], ...out.filter((x) => !(x[0] === pid && x[1] === pm))];
  }
  return out;
}

export async function chat(env: Env, list: ProviderCfg[], use: Usage, req: ChatReq, hub?: { conns: Conn[]; wai: boolean }): Promise<ChatOut | null> {
  const maxTokens = req.maxTokens ?? 900;
  const temperature = req.temperature ?? 0.4;
  for (const [pid, model] of chain(env, list, use, req, hub).slice(0, 8)) {
    const u = pu(use, pid);
    const cb = pid === 'workers-ai' ? pu(use, `wa:${model}`) : u; // Workers AI: one breaker per model (one bad model ≠ all of Workers AI)
    if (circuitOpen(cb)) continue;
    const p = list.find((x) => x.id === pid);
    if (p && !rpmOk(pid, p.rpm)) continue;
    u.req++; u.last = new Date().toISOString();
    try {
      let r: { text: string; neurons?: number; tokens?: number };
      if (pid === 'workers-ai') {
        // Qwen3 thinks by default: on long agent prompts it spent the whole budget thinking and answered empty, at ~5× the
        // neurons. Measured Dec 1: same prompt 143 → 29 neurons with thinking off. The critic/plan steps still get JSON.
        const noThink = /qwen3/i.test(model) ? { chat_template_kwargs: { enable_thinking: false } } : {};
        const out = await env.AI.run(model as keyof AiModels, { messages: req.messages, max_tokens: maxTokens, temperature, ...noThink } as never);
        r = contentOf(out);
        const n = Number(r.neurons ?? Math.ceil(((r.tokens ?? maxTokens) * 60) / 1000)); // usage.neurons is reported by Workers AI; estimate otherwise
        u.neurons += n; use.neurons += n;
      } else if (pid.startsWith('conn:')) {
        const c = hub?.conns.find((x) => `conn:${x.id}` === pid);
        if (!c) continue;
        const res = await callConn(env, c, { path: '/chat/completions', json: { model, messages: req.messages, max_tokens: maxTokens, temperature } });
        if (!res.ok) throw Object.assign(new Error(res.error ?? `HTTP ${res.status}`), { limit: res.blocked === 'cap' || res.status === 429 });
        r = contentOf(res.json);
      } else r = await openaiCompat(env, p!, model, req.messages, maxTokens, temperature);
      u.tokens += r.tokens ?? 0;
      if (!r.text) { u.fail++; u.err = 'رد فاضي'; noteFail(cb); continue; }
      u.ok++; u.err = undefined; noteOk(cb);
      return { text: r.text, provider: pid, model, neurons: pid === 'workers-ai' ? Number(r.neurons ?? 0) : 0 };
    } catch (e) {
      u.fail++;
      const msg = String((e as Error).message ?? e).slice(0, 140);
      u.err = msg;
      noteFail(cb, (e as { retryAfter?: number }).retryAfter);
      if (pid === 'workers-ai' && /deprecated|not allowed|5018|410/i.test(msg)) cb.exhausted = true; // retired / not on our plan
      // Daily free allocation used up (Workers AI 4006 / provider 429 on a daily cap): stop using it until tomorrow.
      if (/4006|daily free allocation|neurons|quota/i.test(msg) || (e as { limit?: boolean }).limit && p && p.dailyCap && u.req >= p.dailyCap * 0.9) u.exhausted = true;
      console.log('org provider error', pid, model, msg);
    }
  }
  return null;
}

/** Hub «اختبار»: one tiny call + model discovery from GET /models (no invented model names). */
export async function testProvider(env: Env, p: ProviderCfg): Promise<{ ok: boolean; ms: number; note: string; models?: string[] }> {
  const t0 = Date.now();
  try {
    const chk = baseUrlOk(env, p.baseUrl);
    if (!chk.ok) return { ok: false, ms: 0, note: chk.why };
    const key = p.key ? await open(env.FIELD_KEYS, 'org-provider', p.key) : null;
    const r = await fetch(`${chk.url}/models`, { headers: key ? { authorization: `Bearer ${key}` } : {}, redirect: 'manual', signal: AbortSignal.timeout(20_000) });
    let models: string[] | undefined;
    if (r.ok) {
      const j = (await r.json().catch(() => ({}))) as { data?: { id: string }[]; models?: { name: string }[] };
      const ids = (j.data?.map((x) => x.id) ?? j.models?.map((x) => x.name) ?? []).map((x) => x.replace(/^models\//, ''));
      const open_ = ids.filter((x) => /qwen|deepseek|llama|gemma|mistral|gpt-oss|nemotron|phi|glm/i.test(x));
      models = (p.kind === 'openrouter' ? open_.filter((x) => x.endsWith(':free')) : open_).slice(0, 40);
    }
    const model = p.models[0] ?? models?.[0];
    if (!model) return { ok: r.ok, ms: Date.now() - t0, note: r.ok ? 'اتوصلنا — اختار موديل من القايمة' : `HTTP ${r.status}`, models };
    const out = await openaiCompat(env, p, model, [{ role: 'user', content: 'Reply with the single word: OK' }], 30, 0);
    return { ok: Boolean(out.text), ms: Date.now() - t0, note: out.text ? `شغال ✓ (${model})` : 'رد فاضي', models };
  } catch (e) {
    console.log('testProvider', p.kind, String((e as Error).message ?? e).slice(0, 120));
    return { ok: false, ms: Date.now() - t0, note: 'تعذّر الاتصال بالمزوّد' };
  }
}
