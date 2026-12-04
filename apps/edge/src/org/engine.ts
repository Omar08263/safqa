// One agent run = goal → plan → execute → review:
//   1. sense: the agent's read tools run deterministically (no model cost) to build its context;
//   2. plan: one model call picks ≤3 actions from ONLY the tools it is permitted to use;
//   3. critique: actions marked critic (publishing, notifying, PRs) go to «الناقد» first — veto ⇒ owner proposal;
//   4. execute: read/auto tools run (rate-limited, server-side re-verified); approval tools become Hub proposals;
//   5. review: board tasks are closed with the result; everything is logged to org_actions in ONE batch.
// No quota left anywhere ⇒ the run is parked («مستني حصة») and retried later: agents never crash.
import { extractJson } from '../ai';
import * as Budget from '../infra/budget';
import { isTursoPrimary } from '../infra/tursodb';
import { type Env, nowIso, uid } from '../util';
import { AGENTS, agentById, DEFAULT_GOAL, type OrgAgent } from './agents';
import { chat, hubConnections, type ProviderCfg, type Usage } from './providers';
import { readBudget } from './reads';
import { type Tool, type ToolCtx, toolById, TOOLS } from './tools';

export interface AgentCfg { enabled?: boolean; pin?: string | null; perms?: Record<string, boolean> }
export interface McpClient { id: string; name: string; scopes: string[]; hash: string; createdAt: string; calls: number; lastUsed: string | null; revoked: boolean }
export interface Cfg { kill: boolean; goal: string; agents: Record<string, AgentCfg>; github?: { key: string | null; repo: string } | null; mcp?: McpClient[] }
export interface AgentRt { status: 'idle' | 'queued' | 'running' | 'waiting' | 'error' | 'off'; lastRun?: string; nextRun?: number; note?: string; runs: number; fails: number; model?: string; runsToday: number; day: string; startedAt?: number; lastActions?: string[] }
export interface Rt { agents: Record<string, AgentRt>; plan?: { at: string; summary: string; model: string }; queue: { agent: string; by: string; at: number; topic?: string }[]; lastTick?: string; pauseUntil?: number; pauseWhy?: string; council?: import('./council').Council | null }
export interface Session { cfg: Cfg; rt: Rt; use: Usage; providers: ProviderCfg[]; hub?: Awaited<ReturnType<typeof hubConnections>> }

export const freshCfg = (): Cfg => ({ kill: false, goal: DEFAULT_GOAL, agents: {}, github: null });
export const freshRt = (): Rt => ({ agents: {}, queue: [] });
export const cairoDay = () => new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 10);
export function art(s: Session, id: string): AgentRt {
  const d = cairoDay();
  const r = (s.rt.agents[id] ??= { status: 'idle', runs: 0, fails: 0, runsToday: 0, day: d });
  if (r.day !== d) { r.day = d; r.runsToday = 0; }
  return r;
}
export const enabled = (s: Session, a: OrgAgent) => s.cfg.agents[a.id]?.enabled !== false;
/** Tools this agent may use right now (owner toggles can only REMOVE tools; approval tools always stay proposals). */
export const allowedTools = (s: Session, a: OrgAgent): Tool[] => a.tools.map(toolById).filter((t): t is Tool => Boolean(t) && s.cfg.agents[a.id]?.perms?.[t!.id] !== false);

type Row = { agent: string; tool: string; tier: string; input: string; result: string; ok: number; ms: number; model: string | null };
const clip = (v: unknown, n: number) => { const t = typeof v === 'string' ? v : JSON.stringify(v ?? null); return t.length > n ? `${t.slice(0, n)}…` : t; };

async function callTool(s: Session, env: Env, a: OrgAgent, t: Tool, args: Record<string, any>, rows: Row[], model: string | null) {
  const t0 = Date.now();
  if (s.cfg.kill) { rows.push({ agent: a.id, tool: t.id, tier: t.tier, input: clip(args, 400), result: 'زر الإيقاف الكامل شغال', ok: 0, ms: 0, model }); return { ok: false, note: 'kill' }; }
  if ((s.use.tools[t.id] ?? 0) >= t.perDay) { rows.push({ agent: a.id, tool: t.id, tier: t.tier, input: clip(args, 400), result: 'وصل للحد اليومي للأداة', ok: 0, ms: 0, model }); return { ok: false, note: 'الحد اليومي' }; }
  s.use.tools[t.id] = (s.use.tools[t.id] ?? 0) + 1;
  const ctx: ToolCtx = { env, agent: a.id, use: s.use, github: s.cfg.github };
  let out: { ok: boolean; note: string; data?: unknown };
  try { out = await t.run!(ctx, args ?? {}); } catch (e) { out = { ok: false, note: String((e as Error).message ?? e).slice(0, 200) }; }
  rows.push({ agent: a.id, tool: t.id, tier: t.tier, input: clip(args, 400), result: clip(out.data ? `${out.note} · ${clip(out.data, 600)}` : out.note, 900), ok: out.ok ? 1 : 0, ms: Date.now() - t0, model });
  return out;
}

async function propose(env: Env, a: OrgAgent, t: Tool, args: Record<string, any>, why: string, critic: string | null, rows: Row[], model: string | null) {
  const id = uid('op_');
  const title = `${a.emoji} ${a.ar}: ${t.ar}${args.title ? ` — ${String(args.title).slice(0, 80)}` : args.ar ? ` — ${String(args.ar).slice(0, 80)}` : ''}`;
  await env.DB.prepare('INSERT INTO org_proposals (id,at,agent,tool,title,input,why,critic,status) VALUES (?,?,?,?,?,?,?,?,?)').bind(id, nowIso(), a.id, t.id, title.slice(0, 200), clip(args, 4000), why.slice(0, 600), critic?.slice(0, 400) ?? null, 'pending').run();
  rows.push({ agent: a.id, tool: t.id, tier: t.tier, input: clip(args, 400), result: `اقتراح مستني موافقتك (${id})${critic ? ` · الناقد: ${critic}` : ''}`, ok: 1, ms: 0, model });
  return id;
}

async function critique(env: Env, s: Session, a: OrgAgent, t: Tool, args: Record<string, any>, why: string): Promise<{ ok: boolean; reason: string } | null> {
  const n = agentById('naqid')!;
  if (!enabled(s, n)) return { ok: true, reason: 'الناقد متوقف' };
  const out = await chat(env, s.providers, s.use, { tier: 'smart', pin: s.cfg.agents.naqid?.pin, maxTokens: 700, temperature: 0.1, messages: [
    { role: 'system', content: `انت «${n.ar}» في فريق صفقة. ${n.persona}\nرد JSON بس: {"verdict":"ok"|"veto","reason":"جملة قصيرة بالمصري"}. ارفض أي حاجة فيها أرقام مش مؤكدة أو مبالغة أو إزعاج للمشتركين أو مخالفة لهدف الفريق.` },
    { role: 'user', content: `الهدف: ${s.cfg.goal}\nالوكيل: ${a.ar}\nالأداة: ${t.id} (${t.ar})\nالمدخلات: ${clip(args, 1500)}\nالسبب: ${why}` },
  ] }, s.hub);
  if (!out) return null;
  art(s, 'naqid').runs++; art(s, 'naqid').runsToday++; art(s, 'naqid').lastRun = nowIso(); art(s, 'naqid').model = `${out.provider}|${out.model}`;
  const j = extractJson<{ verdict?: string; reason?: string }>(out.text);
  return { ok: j?.verdict === 'ok', reason: String(j?.reason ?? 'رد مش واضح — اتحول لك').slice(0, 200) };
}

export async function runAgent(env: Env, s: Session, id: string, by: string): Promise<string> {
  const a = agentById(id);
  if (!a || a.every === 0) return 'وكيل مش قابل للتشغيل';
  const r = art(s, a.id);
  if (s.cfg.kill) { r.status = 'off'; return (r.note = 'زر الإيقاف الكامل شغال'); }
  if (!enabled(s, a)) { r.status = 'off'; return (r.note = 'الوكيل متوقف'); }
  if (r.runsToday >= a.dailyRuns * (by === 'schedule' ? 1 : 2)) { r.status = 'idle'; r.nextRun = Date.now() + 3600_000; return (r.note = 'وصل لحد التشغيل اليومي'); }
  // Turso-only (2026-12-04): the D1-quota pause binds only when D1 serves (d1/dual).
  // In turso mode a stale D1 pause is cleared — Turso serving means the org/MCP work.
  if (isTursoPrimary(env) && s.rt.pauseUntil) { s.rt.pauseUntil = undefined; s.rt.pauseWhy = undefined; if (r.status === 'waiting') r.status = 'idle'; }
  if ((s.rt.pauseUntil ?? 0) > Date.now()) { r.status = 'waiting'; r.nextRun = s.rt.pauseUntil; return (r.note = s.rt.pauseWhy ?? 'الفريق واقف مؤقتًا'); }
  if ((s.use.reads ?? 0) >= readBudget(env)) { r.status = 'waiting'; r.nextRun = Date.now() + 2 * 3600_000; return (r.note = 'الفريق استهلك نصيبه من قراءات قاعدة البيانات النهارده — راجع بكرة'); }
  if (!(await Budget.allow(env, 40, Budget.BG_CAP))) { r.status = 'waiting'; r.nextRun = Date.now() + 3600_000; return (r.note = 'حد الكتابة اليومي في قاعدة البيانات قرب يخلص — مستني'); }
  r.status = 'running'; r.startedAt = Date.now();
  s.hub = await hubConnections(env);
  const rows: Row[] = [];
  const tools = allowedTools(s, a);
  try {
    // 1) sense
    const sensed: Record<string, unknown> = {};
    for (const c of a.context) { const t = tools.find((x) => x.id === c.tool); if (t) sensed[t.id] = (await callTool(s, env, a, t, c.args ?? {}, rows, null)).data ?? null; }
    const tasks = (await env.DB.prepare("SELECT id, title, detail FROM org_tasks WHERE agent=? AND status IN ('todo','queued') ORDER BY at LIMIT 3").bind(a.id).all<{ id: string; title: string; detail: string | null }>()).results;
    // 2) plan
    const menu = tools.map((t) => `- ${t.id} [${t.tier === 'read' ? 'قراءة' : t.tier === 'auto' ? 'تنفيذ' : 'اقتراح للمالك'}]: ${t.desc} args=${t.args}`).join('\n');
    const team = a.id === 'mudir' ? `\nالفريق: ${AGENTS.filter((x) => x.every > 0 && x.id !== 'mudir').map((x) => `${x.id} (${x.ar}: ${x.title})`).join('، ')}` : '';
    const out = await chat(env, s.providers, s.use, { tier: a.tier, pin: s.cfg.agents[a.id]?.pin, maxTokens: 1200, temperature: 0.35, messages: [
      { role: 'system', content: `انت «${a.ar}» (${a.title}) في فريق الذكاء الاصطناعي لموقع «صفقة» لمقارنة أسعار الإلكترونيات في مصر. بتشتغل تحت «المدير»، والمالك عمر هو مجلس الإدارة.
${a.persona}
هدف الفريق: ${s.cfg.goal}${team}
القواعد: استخدم بس الأرقام اللي في البيانات تحت، ممنوع تخترع أسعار أو عروض. ممنوع أي حاجة فيها فلوس أو حظر أو مسح بيانات من غير ما تبقى «اقتراح للمالك». الكتابة للناس بالعامية المصرية.
الأدوات المسموحة ليك:
${menu}
رد JSON بس بالشكل ده: {"summary":"جملة أو اتنين بالمصري عن اللي هتعمله ولماذا","actions":[{"tool":"<id>","args":{},"why":"السبب"}]} — بحد أقصى 3 أفعال، وممكن [] لو مفيش حاجة تستاهل.` },
      { role: 'user', content: `المهام اللي عليك من اللوحة: ${tasks.length ? tasks.map((t) => `«${t.title}» ${t.detail ?? ''}`).join(' | ') : 'مفيش'}\n\nالبيانات (حقيقية من صفقة):\n${clip(sensed, 3800)}` },
    ] }, s.hub);
    if (!out) {
      s.use.queuedNoQuota++;
      if (tasks.length) await env.DB.prepare(`UPDATE org_tasks SET status='queued', updated_at=? WHERE id IN (${tasks.map(() => '?').join(',')})`).bind(nowIso(), ...tasks.map((t) => t.id)).run();
      r.status = 'waiting'; r.nextRun = Date.now() + 45 * 60_000;
      return (r.note = 'كل الحصص المجانية خلصت دلوقتي — الشغل اتأجل وهيكمل لوحده');
    }
    const model = `${out.provider}|${out.model}`;
    r.model = model;
    const plan = extractJson<{ summary?: string; actions?: { tool?: string; args?: Record<string, any>; why?: string }[] }>(out.text);
    const summary = String(plan?.summary ?? out.text).slice(0, 400);
    const did: string[] = [];
    // 3+4) critique + execute
    for (const act of (Array.isArray(plan?.actions) ? plan!.actions : []).slice(0, 3)) {
      const t = tools.find((x) => x.id === act?.tool);
      const args = act?.args && typeof act.args === 'object' ? act.args : {};
      const why = String(act?.why ?? '').slice(0, 300);
      if (!t) { rows.push({ agent: a.id, tool: String(act?.tool ?? '?').slice(0, 40), tier: 'denied', input: clip(args, 300), result: 'أداة مش مسموحة للوكيل ده — اترفضت', ok: 0, ms: 0, model }); continue; }
      if (t.tier === 'approval') { await propose(env, a, t, args, why, null, rows, model); did.push(`📝 ${t.ar}`); continue; }
      if (t.critic) {
        const c = await critique(env, s, a, t, args, why);
        if (!c || !c.ok) { await propose(env, a, t, args, why, c ? `رفض: ${c.reason}` : 'الناقد مش متاح دلوقتي — اتحول لك', rows, model); did.push(`🦉 ${t.ar} → للمالك`); continue; }
      }
      const res = await callTool(s, env, a, t, args, rows, model);
      did.push(`${res.ok ? '✅' : '⚠️'} ${t.ar}: ${res.note}`.slice(0, 160));
    }
    // 5) review
    if (tasks.length) await env.DB.prepare(`UPDATE org_tasks SET status='done', result=?, updated_at=? WHERE id IN (${tasks.map(() => '?').join(',')})`).bind(summary.slice(0, 500), nowIso(), ...tasks.map((t) => t.id)).run();
    if (a.id === 'mudir') s.rt.plan = { at: nowIso(), summary, model };
    r.status = 'idle'; r.runs++; r.runsToday++; r.lastRun = nowIso(); r.lastActions = did.slice(0, 3);
    r.note = summary.slice(0, 220);
    return r.note;
  } catch (e) {
    // Turso-only (2026-12-04): a D1 quota error pauses the org only when D1 serves.
    // In turso mode D1 is the silent backup — its quota must never stop Turso-served work (incl. MCP).
    if (d1Quota(e) && !isTursoPrimary(env)) { pauseForD1(s); r.status = 'waiting'; r.nextRun = s.rt.pauseUntil; return (r.note = s.rt.pauseWhy!); }
    r.status = 'error'; r.fails++; r.lastRun = nowIso();
    console.log('org agent error', a.id, String((e as Error).stack ?? e).slice(0, 400));
    return (r.note = `حصلت مشكلة: ${String((e as Error).message ?? e).slice(0, 120)}`);
  } finally {
    if (r.status !== 'waiting') r.nextRun = Date.now() + a.every * 60_000;
    r.startedAt = undefined;
    if (rows.length) await env.DB.batch(rows.map((x) => env.DB.prepare('INSERT INTO org_actions (at,agent,tool,tier,input,result,ok,ms,model) VALUES (?,?,?,?,?,?,?,?,?)').bind(nowIso(), x.agent, x.tool, x.tier, x.input, x.result, x.ok, x.ms, x.model))).catch((e) => console.log('org log', String(e).slice(0, 120)));
    await Budget.flush(env).catch(() => undefined);
  }
}

/** D1's account-wide free quota (5M reads / 100k writes per day) is spent: the whole org waits for the 00:00 UTC reset. */
export const d1Quota = (e: unknown) => /free tier daily row (read|write) limit|row write limit|d1_quota|exceeded D1/i.test(String((e as Error)?.message ?? e));
export function pauseForD1(s: Session) {
  const reset = new Date(); reset.setUTCHours(24, 2, 0, 0);
  s.rt.pauseUntil = reset.getTime();
  s.rt.pauseWhy = 'حصة قاعدة البيانات المجانية للموقع كله خلصت النهارده — الفريق واقف لوحده لحد 2 الفجر بتوقيت القاهرة وبيكمل بعدها';
  for (const q of s.rt.queue.splice(0)) { const x = s.rt.agents[q.agent]; if (x) { x.status = 'waiting'; x.nextRun = s.rt.pauseUntil; } }
}
const logRows = (env: Env, rows: Row[]) => rows.length ? env.DB.batch(rows.map((x) => env.DB.prepare('INSERT INTO org_actions (at,agent,tool,tier,input,result,ok,ms,model) VALUES (?,?,?,?,?,?,?,?,?)').bind(nowIso(), x.agent, x.tool, x.tier, x.input, x.result, x.ok, x.ms, x.model))).then(() => undefined).catch((e) => console.log('org log', String(e).slice(0, 120))) : Promise.resolve();
/** Same guarded tool call as an agent run (kill switch, per-day caps, logging) — used by the council. */
export async function callToolPublic(env: Env, s: Session, a: OrgAgent, t: Tool, args: Record<string, any>, model: string | null) {
  const rows: Row[] = [];
  const out = await callTool(s, env, a, t, args, rows, model);
  await logRows(env, rows);
  return out;
}
export async function proposePublic(env: Env, a: OrgAgent, t: Tool, args: Record<string, any>, why: string, critic: string | null) {
  const rows: Row[] = [];
  const id = await propose(env, a, t, args, why, critic, rows, null);
  await logRows(env, rows);
  return id;
}

export const toolCatalog = () => TOOLS.map(({ run, apply, ...t }) => t);
