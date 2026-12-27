// Hub API for «🤖 فريق الذكاء الاصطناعي». Owner-only (Google allow-list + 2FA via needAdmin); key/permission changes also
// refuse the automation secret. Every owner change is written to the ops audit log. Keys are write-only.
import * as AP from '../autopilot';
import { type Env, fail, nowIso, parseJ } from '../util';
import { AGENTS, TEAMS } from './agents';
import { toolCatalog } from './engine';
import { handleMcp } from './mcp';
import { agentCard, handleA2a } from './a2a';
import { MCP_ROLE_PROFILES } from './mcp-roles';
import { hubConnections, neuronBudget, PRESETS, WORKERS_AI } from './providers';
import { readBudget } from './reads';
import { roomSignal, toolById } from './tools';

type Ctx = { req: Request; env: Env; url: URL; p: string[]; exec: ExecutionContext };
type On = (m: string, path: string, h: (c: Ctx) => unknown) => void;
type Deps = { needAdmin: (c: Ctx) => Promise<string>; body: (c: Ctx) => Promise<Record<string, any>> };

export const orgStub = (env: Env) => {
  const ns = (env as unknown as { ORG_DO?: DurableObjectNamespace }).ORG_DO;
  if (!ns) fail(503, 'no_org', 'فريق الذكاء الاصطناعي لسه متركّبش');
  return ns!.get(ns!.idFromName('org'));
};
export async function orgCall(env: Env, path: string, body?: unknown) {
  const r = await orgStub(env).fetch(`https://org${path}`, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) });
  const j = (await r.json()) as Record<string, any>;
  if (!r.ok) fail(r.status, 'org', String(j.error ?? 'خطأ'));
  return j;
}
/** Called from the 10-minute cron every 30 min (no extra cron trigger needed); the DO also self-schedules. */
export const orgTick = (env: Env) => orgCall(env, '/tick', {}).catch((e) => console.log('org tick', String(e).slice(0, 120)));

export function registerOrg(on: On, d: Deps) {
  const owner = async (c: Ctx) => { const who = await d.needAdmin(c); if (who === 'ops-secret') fail(403, 'owner_only', 'للمالك بس'); return who; };

  on('GET', '/api/v2/hub/org', async (c) => {
    await d.needAdmin(c);
    const [st, props, acts, board, decided, councils, conns] = await Promise.all([
      orgCall(c.env, '/state'),
      c.env.DB.prepare("SELECT * FROM org_proposals WHERE status='pending' ORDER BY at DESC LIMIT 30").all().then((r) => r.results).catch(() => []),
      c.env.DB.prepare('SELECT id, at, agent, tool, tier, input, result, ok, ms, model FROM org_actions ORDER BY id DESC LIMIT 60').all().then((r) => r.results).catch(() => []),
      c.env.DB.prepare("SELECT id, at, by_agent, agent, title, status, result, updated_at FROM org_tasks ORDER BY rowid DESC LIMIT 25").all().then((r) => r.results).catch(() => []),
      c.env.DB.prepare("SELECT id, at, agent, tool, title, status, decided_by, decided_at, result FROM org_proposals WHERE status<>'pending' ORDER BY rowid DESC LIMIT 10").all().then((r) => r.results).catch(() => []),
      c.env.DB.prepare('SELECT id, at, topic, status, decision FROM org_council ORDER BY at DESC LIMIT 6').all().then((r) => r.results).catch(() => []),
      hubConnections(c.env).then((h) => ({ wai: h.wai, items: h.conns.map((x) => ({ id: x.id, name: x.name, provider: x.provider, model: x.model, mode: x.mode, dailyCap: x.dailyCap })) })).catch(() => ({ wai: true, items: [] })),
    ]);
    return {
      ...st, councils, hubConnections: conns, teams: TEAMS, agents: AGENTS.map(({ persona, context, ...a }) => a), mcpRoles: MCP_ROLE_PROFILES.map(({ tools: _tools, ...role }) => role), tools: toolCatalog(), proposals: props, decided, actions: acts, board,
      models: { workersAi: WORKERS_AI, presets: Object.fromEntries(Object.entries(PRESETS).map(([k, v]) => [k, { ar: v.ar, base: v.base, keyNeeded: v.keyNeeded, models: v.models, dailyCap: v.dailyCap, rpm: v.rpm, note: v.note, signup: v.signup ?? null }])) },
      neuronBudget: neuronBudget(c.env), readBudget: readBudget(c.env), now: nowIso(),
    };
  });
  on('POST', '/api/v2/hub/org/run', async (c) => {
    const who = await d.needAdmin(c);
    const b = await d.body(c);
    const out = await orgCall(c.env, '/run', { agent: String(b.agent ?? ''), by: who });
    await AP.opsLog(c.env, who, 'org_run', `🤖 تشغيل ${b.agent === 'all' ? 'الفريق كله' : b.agent} دلوقتي`, out, 'info').catch(() => undefined);
    return new Response(JSON.stringify(out), { status: 202, headers: { 'content-type': 'application/json' } });
  });
  on('GET', '/api/v2/hub/org/room', async (c) => {
    await owner(c);
    const [room, state, board] = await Promise.all([
      orgCall(c.env, '/room', { action: 'read' }),
      orgCall(c.env, '/state'),
      c.env.DB.prepare('SELECT id, at, by_agent, agent, title, detail, status, result, updated_at FROM org_tasks ORDER BY rowid DESC LIMIT 12').all().then((r) => r.results).catch(() => []),
    ]);
    return { messages: room.messages ?? [], state: state.rt, cfg: state.cfg, agents: AGENTS.map(({ persona, context, ...a }) => a), board };
  });
  on('POST', '/api/v2/hub/org/room', async (c) => {
    const who = await owner(c);
    const b = await d.body(c);
    const out = await orgCall(c.env, '/room', { action: 'send', author: who, text: b.text });
    // OrgDO emits the ID-only event after persisting each non-Cue room message.
    await AP.opsLog(c.env, who, 'org_chat', '💬 رسالة في رِواق الوكلاء', { chars: String(b.text ?? '').length }, 'info').catch(() => undefined);
    return out;
  });
  // Instant-presence signal for the agents' room: last message id/time + count ONLY (no text, no author).
  // Public by design — reveals nothing but activity timing; Muse's local hook polls it every few seconds
  // so room replies land in seconds instead of waiting for the 1-minute cron.
  on('GET', '/api/v6/room-signal', async (c) => {
    const headers = { 'content-type': 'application/json', 'cache-control': 'no-store' };
    const stub = orgStub(c.env);
    const direct = await stub.fetch('https://org/room-signal');
    if (direct.ok) return new Response(JSON.stringify(await direct.json()), { headers });
    // A long-lived DO instance may still run pre-signal code until it restarts; compute the same
    // content-free signal from the room read instead (message text never leaves the Worker).
    const room = await stub.fetch('https://org/room', { method: 'POST', body: JSON.stringify({ action: 'read' }) });
    if (!room.ok) fail(502, 'org', 'signal unavailable');
    const j = (await room.json()) as { messages?: { id: string; at: string; author: string; role: 'owner' | 'agent'; text: string }[] };
    return new Response(JSON.stringify(roomSignal(j.messages ?? [])), { headers });
  });
  on('POST', '/api/v2/hub/org/dispatch', async (c) => {
    const who = await owner(c);
    const b = await d.body(c);
    const out = await orgCall(c.env, '/dispatch', { agent: String(b.agent ?? ''), title: b.title, detail: b.detail, by: who });
    await AP.opsLog(c.env, who, 'org_dispatch', `📋 مهمة لـ${String(b.agent ?? '').slice(0, 40)}: ${String(b.title ?? '').slice(0, 100)}`, { taskId: out.taskId }, 'info').catch(() => undefined);
    return new Response(JSON.stringify(out), { status: 202, headers: { 'content-type': 'application/json' } });
  });
  on('POST', '/api/v2/hub/org/dev-request', async (c) => {
    const who = await owner(c);
    const b = await d.body(c);
    const title = String(b.title ?? '').trim().slice(0, 120);
    const detail = String(b.detail ?? '').trim().slice(0, 550);
    if (!title || !detail) fail(400, 'invalid_request', 'اكتب عنوان الطلب وتفاصيله');
    const id = `dr_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
    const at = nowIso();
    // Status `request` is deliberately excluded from agent run queues; the owner must triage it first.
    await c.env.DB.prepare('INSERT INTO org_tasks (id,at,by_agent,agent,title,detail,status,updated_at) VALUES (?,?,?,?,?,?,?,?)')
      .bind(id, at, who.slice(0, 40), 'mudir', `[طلب تطوير] ${title}`, detail, 'request', at).run();
    await AP.opsLog(c.env, who, 'org_dev_request', `📥 طلب تطوير للفرز: ${title.slice(0, 90)}`, { requestId: id }, 'info').catch(() => undefined);
    return { ok: true, requestId: id, note: 'اتسجل طلب التطوير للفرز فقط؛ لم يُضف لطابور تشغيل الوكلاء.' };
  });
  on('POST', '/api/v2/hub/org/council', async (c) => {
    const who = await d.needAdmin(c);
    const b = await d.body(c);
    const out = await orgCall(c.env, '/council', { topic: b.topic, agents: b.agents, by: who });
    await AP.opsLog(c.env, who, 'org_council', `🏛️ مجلس الوكلاء: ${String(b.topic ?? '').slice(0, 120)}`, { participants: out.council?.participants }, 'info').catch(() => undefined);
    return new Response(JSON.stringify(out), { status: 202, headers: { 'content-type': 'application/json' } });
  });
  on('POST', '/api/v2/hub/org/mcp', async (c) => {
    const who = await owner(c);
    const b = await d.body(c);
    const out = await orgCall(c.env, '/mcp-clients', { op: b.op, name: b.name, agentId: b.agentId, auto: Boolean(b.auto), control: Boolean(b.control), id: b.id });
    await AP.opsLog(c.env, who, 'org_mcp', b.op === 'create' ? `🔌 عميل MCP جديد: ${String(b.name ?? '').slice(0, 40)} (${String(b.agentId ?? 'بدون دور').slice(0, 20)}${b.auto ? ' + تنفيذ' : ''}${b.control ? ' + تحكم' : ''})` : `🔌 إلغاء عميل MCP ${b.id}`, { op: b.op, agentId: b.agentId, auto: Boolean(b.auto), control: Boolean(b.control) }, 'info').catch(() => undefined);
    return out;
  });
  on('POST', '/api/v2/hub/org/offline-run', async (c) => {
    const who = await owner(c); // owner session only (never the ops secret): this executes tools
    const b = await d.body(c);
    const r = await orgCall(c.env, '/hub-call', { id: b.id, tool: b.tool, args: typeof b.args === 'object' && b.args ? b.args : {}, queuedAt: Number(b.queuedAt) || 0 });
    if (!r.dup) await AP.opsLog(c.env, who, 'org_offline', `🧠 أمر من المساعد أوفلاين: ${String(b.tool).slice(0, 40)} — ${String(r.note ?? '').slice(0, 80)}`, { tool: b.tool }, 'info').catch(() => undefined);
    return r;
  });
  on('POST', '/mcp', (c) => handleMcp(c.req, c.env));
  on('GET', '/mcp', (c) => handleMcp(c.req, c.env));
  on('GET', '/.well-known/agent.json', (c) => new Response(JSON.stringify(agentCard(c.url.origin)), { headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=300' } }));
  on('GET', '/.well-known/agent-card.json', (c) => new Response(JSON.stringify(agentCard(c.url.origin)), { headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=300' } }));
  on('POST', '/a2a', (c) => handleA2a(c.req, c.env));
  on('GET', '/a2a', (c) => handleA2a(c.req, c.env));
  on('OPTIONS', '/a2a', (c) => handleA2a(c.req, c.env));
  on('POST', '/api/v2/hub/org/external', async (c) => {
    const who = await owner(c);
    const b = await d.body(c);
    const out = await orgCall(c.env, '/external', b);
    if (b.op !== 'discover') await AP.opsLog(c.env, who, 'org_external', `🌐 وكيل خارجي (${String(b.op ?? '')}): ${String(b.name ?? b.id ?? '').slice(0, 60)}`, { op: b.op, kind: b.kind, id: b.id }, 'info').catch(() => undefined);
    return out;
  });
  on('POST', '/api/v2/hub/org/settings', async (c) => {
    const who = await owner(c);
    const b = await d.body(c);
    const patch: Record<string, unknown> = {};
    if (typeof b.kill === 'boolean') patch.kill = b.kill;
    if (typeof b.goal === 'string') patch.goal = b.goal;
    if (b.github !== undefined) patch.github = b.github === null ? null : { repo: b.github.repo, key: b.github.key };
    const out = await orgCall(c.env, '/cfg', patch);
    await AP.opsLog(c.env, who, 'org_settings', patch.kill === true ? '🛑 إيقاف كامل لفريق الذكاء الاصطناعي' : patch.kill === false ? '▶️ تشغيل فريق الذكاء الاصطناعي' : b.github !== undefined ? '🐙 توكن GitHub للفريق اتغيّر' : '🎯 هدف الفريق اتغيّر', { kill: patch.kill, goal: patch.goal, github: b.github === undefined ? undefined : b.github === null ? 'removed' : 'set' }, patch.kill === true ? 'warn' : 'info').catch(() => undefined);
    return out;
  });
  on('POST', '/api/v2/hub/org/agent/:id', async (c) => {
    const who = await owner(c);
    const b = await d.body(c);
    if (!AGENTS.some((a) => a.id === c.p[0])) fail(404, 'not_found', 'وكيل مش موجود');
    const out = await orgCall(c.env, '/cfg', { agent: c.p[0], enabled: b.enabled, pin: b.pin, perms: b.perms });
    await AP.opsLog(c.env, who, 'org_agent', `🤖 إعدادات الوكيل ${c.p[0]} اتغيّرت`, { enabled: b.enabled, pin: b.pin, perms: b.perms }, 'info').catch(() => undefined);
    return out;
  });
  on('POST', '/api/v2/hub/org/providers', async (c) => {
    const who = await owner(c);
    const b = await d.body(c);
    const out = await orgCall(c.env, '/providers', b);
    if (b.op !== 'test') await AP.opsLog(c.env, who, 'org_provider', `🔌 مزوّد ذكاء اصطناعي: ${b.op} ${b.kind ?? b.id ?? ''}`, { op: b.op, kind: b.kind, id: b.id, baseUrl: b.baseUrl, key: b.key ? 'set' : undefined }, 'info').catch(() => undefined);
    return out;
  });
  on('POST', '/api/v2/hub/org/proposals/:id', async (c) => {
    const who = await owner(c);
    const b = await d.body(c);
    const p = await c.env.DB.prepare('SELECT * FROM org_proposals WHERE id=?').bind(c.p[0]).first<{ id: string; tool: string; input: string; status: string; title: string; agent: string }>();
    if (!p) fail(404, 'not_found', 'الاقتراح مش موجود');
    if (p!.status !== 'pending') return { ok: true, already: p!.status };
    if (b.decision !== 'approve') {
      await c.env.DB.prepare("UPDATE org_proposals SET status='rejected', decided_by=?, decided_at=? WHERE id=?").bind(who, nowIso(), p!.id).run();
      await AP.opsLog(c.env, who, 'org_reject', `❌ رفض: ${p!.title}`, { id: p!.id }, 'info').catch(() => undefined);
      return { ok: true, status: 'rejected' };
    }
    const t = toolById(p!.tool);
    const args = parseJ<Record<string, any>>(p!.input, {});
    let res: { ok: boolean; note: string; data?: unknown };
    try {
      if (t?.apply) res = await t.apply(c.env, who, args, await githubCfg(c.env));
      else if (t?.run) {
        // An auto tool the critic vetoed: the owner overrides. Runs once as the owner.
        res = await t.run({ env: c.env, agent: p!.agent, use: { day: '', prov: {}, tools: {}, neurons: 0, queuedNoQuota: 0 }, github: await githubCfg(c.env) }, args);
      } else res = { ok: false, note: 'الأداة مش معروفة' };
    } catch (e) { res = { ok: false, note: String((e as Error).message ?? e).slice(0, 200) }; }
    await c.env.DB.prepare('UPDATE org_proposals SET status=?, decided_by=?, decided_at=?, result=? WHERE id=?').bind(res.ok ? 'applied' : 'failed', who, nowIso(), res.note.slice(0, 500), p!.id).run();
    await c.env.DB.prepare('INSERT INTO org_actions (at,agent,tool,tier,input,result,ok,ms,model) VALUES (?,?,?,?,?,?,?,?,?)').bind(nowIso(), p!.agent, p!.tool, 'owner', p!.input.slice(0, 400), `موافقة المالك: ${res.note}`.slice(0, 900), res.ok ? 1 : 0, 0, null).run();
    await AP.opsLog(c.env, who, 'org_approve', `✅ موافقة: ${p!.title} — ${res.note}`, { id: p!.id }, res.ok ? 'ok' : 'warn').catch(() => undefined);
    return { ok: res.ok, status: res.ok ? 'applied' : 'failed', note: res.note };
  });
  // Banner images drafted by «الرسّام» (public: they are marketing drafts with no user data).
  on('GET', '/api/v2/org/img/:id', async (c) => {
    if (!/^img_[a-f0-9]{24}$/.test(c.p[0] ?? '')) fail(404, 'not_found', 'مش موجودة');
    const b64 = await c.env.KV.get(`org:img:${c.p[0]}`).catch(() => null);
    if (!b64) fail(404, 'not_found', 'مش موجودة');
    let bytes: Uint8Array;
    try { bytes = Uint8Array.from(atob(b64!), (ch) => ch.charCodeAt(0)); }
    catch { fail(404, 'not_found', 'مش موجودة'); }
    return new Response(bytes, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=86400' } });
  });
}

/** GitHub config with the sealed key (DO-internal; never leaves the Worker). */
async function githubCfg(env: Env) {
  const r = await orgStub(env).fetch('https://org/github-internal');
  return r.ok ? ((await r.json()) as { key: string | null; repo: string } | null) : null;
}
