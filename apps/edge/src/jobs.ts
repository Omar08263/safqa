// Hub command jobs: long owner actions (run all agents, toolkit apply/rollback, brain run, campaigns…) used to run
// inline inside the HTTP request, so the button sat frozen until the last AI call came back. With `?async=1` the
// router now checks auth, answers 202 + job id in one round trip, and runs the handler in ctx.waitUntil; the Hub
// polls GET /api/v2/hub/jobs/:id. State lives in isolate memory (live progress) + D1 kstate (final result, readable
// from any isolate; 2 tiny writes per command — owner-triggered only, nowhere near the 100k/day budget).
import { sget, sput } from './infra/state';
import { type Env, HttpError, uid } from './util';

export type Job = {
  id: string; kind: string; label: string; path: string;
  status: 'queued' | 'running' | 'done' | 'failed';
  at: number; startedAt?: number; endedAt?: number; progress?: string;
  result?: unknown; error?: { code: string; message: string; status: number };
};

const mem = new Map<string, Job>();
const JOB_DEADLINE_MS = 28_000; // waitUntil work is cut ~30 s after the response
const KEY = (id: string) => `job:${id}`;

const KINDS: [RegExp, string, string][] = [
  [/^\/api\/v2\/hub\/agents\/all\/run$/, 'agents-all', 'تشغيل كل الوكلاء'],
  [/^\/api\/v2\/hub\/agents\/([^/]+)\/run$/, 'agent', 'تشغيل وكيل'],
  [/^\/api\/v2\/hub\/brain\/run$/, 'brain', 'دورة العقل الرئيسي'],
  [/^\/api\/v2\/hub\/brain\/pending\/[^/]+$/, 'brain-fix', 'قرار على اقتراح العقل'],
  [/^\/api\/v2\/hub\/brain\/undo\/[^/]+$/, 'brain-undo', 'تراجع عن إصلاح'],
  [/^\/api\/v2\/hub\/changes\/[^/]+\/apply$/, 'toolkit-apply', 'تطبيق تغيير'],
  [/^\/api\/v2\/hub\/changes\/[^/]+\/rollback$/, 'toolkit-rollback', 'تراجع عن تغيير'],
  [/^\/api\/v2\/hub\/command$/, 'command', 'أمر للمساعد'],
  [/^\/api\/v2\/hub\/campaign$/, 'campaign', 'مسودة حملة'],
  [/^\/api\/v2\/hub\/brief$/, 'brief', 'موجز جديد'],
  [/^\/api\/v2\/hub\/deals-hunt\/feature$/, 'hunt-feature', 'تمييز صيد اليوم'],
  [/^\/api\/v2\/admin\/security\/agents\/run$/, 'sec-agent', 'وكيل أمان'],
];
export const jobKind = (path: string) => KINDS.find(([re]) => re.test(path)) ?? null;

export function errOut(e: unknown): NonNullable<Job['error']> {
  if (e instanceof HttpError) return { code: e.code, message: e.message, status: e.status };
  const m = String((e as Error)?.message ?? e);
  // Turso-only (Omar 2026-12-04): backup-DB quota wording never reaches the owner;
  // the internal code stays for failover detection, the message is neutral.
  if (/row (read|write) limit|exceeded D1's free tier/i.test(m)) return { code: 'd1_quota', message: 'حصلت مشكلة مؤقتة — جرّب تاني', status: 503 };
  return { code: 'internal', message: 'حصلت مشكلة — جرّب تاني', status: 500 };
}
export const isD1Quota = (e: unknown) => /row (read|write) limit|exceeded D1's free tier/i.test(String((e as Error)?.message ?? e));
export function d1QuotaMessage(m = '') {
  return `حصة قاعدة البيانات المجانية اليومية خلصت (${/read/i.test(m) ? 'قراءة' : 'كتابة'}) — بتتجدد الساعة 2:00 بعد منتصف الليل بتوقيت القاهرة. الأوامر هترجع تشتغل تلقائي بعدها.`;
}

async function persist(env: Env, j: Job) { await sput(env, KEY(j.id), JSON.stringify(j), 1800).catch(() => undefined); }

/** Start a job: answer immediately (caller returns 202), run `fn` in the background. */
export function startJob(env: Env, exec: ExecutionContext, kind: string, label: string, path: string, fn: (progress: (p: string) => void) => Promise<unknown>): Job {
  const id = `${Date.now().toString(36)}${uid('').slice(0, 6)}`;
  const j: Job = { id, kind, label, path, status: 'queued', at: Date.now() };
  mem.set(id, j);
  if (mem.size > 60) for (const k of [...mem.keys()].slice(0, mem.size - 40)) mem.delete(k);
  exec.waitUntil((async () => {
    j.status = 'running'; j.startedAt = Date.now();
    try {
      const out = await Promise.race([
        fn((p) => { j.progress = p; }),
        new Promise((_, rej) => setTimeout(() => rej(new HttpError(504, 'job_timeout', 'الأمر أخد أكتر من 28 ثانية واتقطع — شوف سجل العمليات وجرّب تاني')), JOB_DEADLINE_MS)),
      ]);
      j.result = out; j.status = 'done';
    } catch (e) { j.error = errOut(e); j.status = 'failed'; if (j.error.code === 'internal') console.log('job error', kind, String((e as Error)?.stack ?? e).slice(0, 400)); }
    j.endedAt = Date.now();
    await persist(env, j);
  })());
  return j;
}

export async function getJob(env: Env, id: string): Promise<Job | null> {
  const m = mem.get(id);
  if (m && (m.status === 'done' || m.status === 'failed' || m.status === 'running')) return m;
  const s = await sget(env, KEY(id)).catch(() => null);
  if (s) { try { return JSON.parse(s) as Job; } catch { /* fallthrough */ } }
  return m ?? null;
}

export async function listJobs(env: Env): Promise<Job[]> {
  const out = new Map<string, Job>();
  try {
    const rows = (await env.DB.prepare("SELECT value, exp FROM kstate WHERE key >= 'job:' AND key < 'job;' ORDER BY key DESC LIMIT 20").all<{ value: string; exp: number | null }>()).results;
    for (const r of rows) if (!r.exp || r.exp > Date.now()) { try { const j = JSON.parse(r.value) as Job; out.set(j.id, j); } catch { /* skip */ } }
  } catch { /* kstate not ready or quota: memory only */ }
  for (const j of mem.values()) out.set(j.id, j);
  return [...out.values()].sort((a, b) => b.at - a.at).slice(0, 20).map((j) => ({ ...j, result: undefined }));
}

// ---------- tiny read micro-cache (isolate memory; busted by any successful admin write) ----------
const micro = new Map<string, { at: number; v: unknown }>();
export async function microCache<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const h = micro.get(key);
  if (h && Date.now() - h.at < ttlMs) return h.v as T;
  const v = await fn();
  micro.set(key, { at: Date.now(), v });
  if (micro.size > 40) micro.clear();
  return v;
}
export const bustMicro = () => micro.clear();
