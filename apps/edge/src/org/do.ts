// OrgDO — the AI organisation's scheduler and memory (one global instance, SQLite-backed Durable Object, free plan).
// Runtime state lives in DO storage (zero D1 writes): config, kill switch, per-agent permissions/model pins, sealed provider
// keys, live status, the run queue, and per-provider/per-tool daily counters. "Run now" returns at once (queued) and the
// alarm does the work in the background (no 30 s waitUntil limit, no frozen Hub). Max 2 agents per alarm invocation so a
// run stays well inside the free plan's per-invocation limits; the alarm re-arms itself for the rest.
import * as Budget from '../infra/budget';
import { isTursoPrimary, routedDb } from '../infra/tursodb';
import { seal } from '../security/crypto';
import { readMetered } from './reads';
import type { Env } from '../util';
import { AGENTS, agentById, type OrgAgent } from './agents';
import { appendChatMessage, freshDmState, freshTeamState, isRoomTool, roomSignal, toolById, type DmThreadMeta, type OrgChatMessage, type TeamRoomMeta } from './tools';
import { sendRiwaqRoomEvent } from './owner-notify';
import { DEPUTY_ID, isControlRole, mcpAllowedToolIds, mcpCanCall } from './mcp-policy';
import { mcpRoleById } from './mcp-roles';
import { callGuardedTool, callMcpTool } from './engine';
import { art, type Cfg, freshCfg, freshRt, runAgent, type Session, cairoDay } from './engine';
import { type Council, pickParticipants, runCouncil } from './council';
import { buildProvider, baseUrlOk, freshUsage, maskProvider, type ProviderCfg, testProvider } from './providers';
import { discoverExternalAgent, type ExternalAgentCfg, maskExternalAgent } from './a2a';

const PER_ALARM = 2;
const sha = async (t: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((x) => x.toString(16).padStart(2, '0')).join('');
const j = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });

export class OrgDO {
  private s: Session | null = null;
  private busy = false;
  private mcpHits = new Map<string, number[]>();
  constructor(private state: DurableObjectState, private rawEnv: Env) {}
  private roomMessageIds(): Set<string> { return new Set((this.s?.rt.chat ?? []).map((message) => message.id)); }
  private scheduleRoomMessage(message: OrgChatMessage) {
    this.state.waitUntil(sendRiwaqRoomEvent(this.rawEnv, message).catch(() => false));
  }
  private scheduleNewRoomMessages(previousIds: ReadonlySet<string>) {
    for (const message of this.s?.rt.chat ?? []) if (!previousIds.has(message.id)) this.scheduleRoomMessage(message);
  }
  // Turso-only (2026-12-04): route through the Turso router like the fetch handler.
  private get env(): Env { return { ...this.rawEnv, DB: readMetered(Budget.metered(routedDb(this.rawEnv)), (n) => { if (this.s) this.s.use.reads = (this.s.use.reads ?? 0) + n; }) }; }

  private async load(): Promise<Session> {
    if (this.s && this.s.use.day === cairoDay()) return this.s;
    if (this.s) await this.save(); // flush yesterday's counters before rolling over
    const [cfg, rt, providers, use, dmIndex, teamsIndex] = await Promise.all([
      this.state.storage.get<Cfg>('cfg'), this.state.storage.get<Session['rt']>('rt'), this.state.storage.get<ProviderCfg[]>('providers'), this.state.storage.get<Session['use']>(`use:${cairoDay()}`),
      this.state.storage.get<DmThreadMeta[]>('dm:index'), this.state.storage.get<TeamRoomMeta[]>('teams:index'),
    ]);
    const dm = freshDmState(); dm.index = dmIndex ?? [];
    const teams = freshTeamState(); teams.index = teamsIndex ?? [];
    await Promise.all([
      ...dm.index.map(async (m) => { dm.msgs[m.id] = (await this.state.storage.get<OrgChatMessage[]>(`dm:${m.id}`)) ?? []; }),
      ...teams.index.map(async (m) => { teams.msgs[m.id] = (await this.state.storage.get<OrgChatMessage[]>(`team:${m.id}`)) ?? []; }),
    ]);
    this.s = { cfg: { ...freshCfg(), ...(cfg ?? {}) }, rt: { ...freshRt(), ...(rt ?? {}) }, providers: providers ?? [], use: { ...freshUsage(cairoDay()), ...(use ?? {}) }, dm, teams };
    // Turso-only (2026-12-04): a D1-quota pause persisted from d1/dual days must not
    // block Turso-served work (org ticks, MCP calls, hub commands) — clear it on load.
    if (isTursoPrimary(this.rawEnv) && this.s.rt.pauseUntil) {
      this.s.rt.pauseUntil = undefined; this.s.rt.pauseWhy = undefined;
      for (const a of Object.values(this.s.rt.agents)) if (a.status === 'waiting') { a.status = 'idle'; a.nextRun = Date.now(); }
      await this.save();
    }
    return this.s;
  }
  private async save() {
    const s = this.s!;
    const extra: Record<string, unknown> = {};
    if (s.dm) { extra['dm:index'] = s.dm.index; for (const id of s.dm.dirty) extra[`dm:${id}`] = s.dm.msgs[id] ?? []; }
    if (s.teams) { extra['teams:index'] = s.teams.index; for (const id of s.teams.dirty) extra[`team:${id}`] = s.teams.msgs[id] ?? []; }
    await this.state.storage.put({ cfg: s.cfg, rt: s.rt, providers: s.providers, [`use:${s.use.day}`]: s.use, ...extra });
    s.dm?.dirty.clear(); s.teams?.dirty.clear();
  }
  private view() {
    const s = this.s!;
    for (const a of AGENTS) art(s, a.id);
    return { cfg: { ...s.cfg, mcp: (s.cfg.mcp ?? []).map(({ hash, ...x }) => x), external: (s.cfg.external ?? []).map(maskExternalAgent), github: s.cfg.github ? { repo: s.cfg.github.repo, hasKey: Boolean(s.cfg.github.key) } : null }, rt: s.rt, dm: s.dm?.index ?? [], teams: s.teams?.index ?? [], use: s.use, providers: s.providers.map((p) => maskProvider(p, s.use.prov[p.id])), busy: this.busy };
  }
  private enqueue(agent: string, by: string) {
    if (agent === '__council') return false;
    const s = this.s!;
    if (s.rt.queue.some((q) => q.agent === agent)) return false;
    s.rt.queue.push({ agent, by, at: Date.now() });
    art(s, agent).status = 'queued';
    return true;
  }
  private due() {
    const s = this.s!;
    if (s.cfg.kill || (s.rt.pauseUntil ?? 0) > Date.now()) return;
    for (const a of AGENTS) {
      if (a.every === 0 || s.cfg.agents[a.id]?.enabled === false) continue;
      const r = art(s, a.id);
      if ((r.nextRun ?? 0) <= Date.now() && r.runsToday < a.dailyRuns && r.status !== 'running') this.enqueue(a.id, 'schedule');
    }
  }
  private async arm(at = Date.now() + 50) {
    const cur = await this.state.storage.getAlarm();
    if (!cur || cur > at) await this.state.storage.setAlarm(at);
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const s = await this.load();
    const b = req.method === 'POST' ? ((await req.json().catch(() => ({}))) as Record<string, any>) : {};
    try {
      switch (url.pathname) {
        case '/state': return j(this.view());
        case '/github-internal': return j(s.cfg.github ?? null); // sealed value only; callable only from this Worker (DO stubs are not public)
        case '/run': {
          const ids = b.agent === 'all' ? AGENTS.filter((a) => a.every > 0 && s.cfg.agents[a.id]?.enabled !== false).map((a) => a.id) : [String(b.agent)];
          if (ids.some((id) => !agentById(id) || agentById(id)!.every === 0)) return j({ error: 'وكيل مش معروف' }, 400);
          if (s.cfg.kill) return j({ error: 'زر الإيقاف الكامل شغال — اقفله الأول' }, 409);
          if ((s.rt.pauseUntil ?? 0) > Date.now()) return j({ error: s.rt.pauseWhy ?? 'الفريق واقف مؤقتًا' }, 409);
          const added = ids.filter((id) => this.enqueue(id, String(b.by ?? 'owner')));
          await this.save(); await this.arm();
          return j({ ok: true, queued: added, position: s.rt.queue.length });
        }
        case '/dispatch': {
          const id = String(b.agent ?? '');
          const target = agentById(id);
          const title = String(b.title ?? '').trim().slice(0, 160);
          const detail = String(b.detail ?? '').trim().slice(0, 600);
          if (!target || target.every === 0) return j({ error: 'وكيل مش قابل للتشغيل' }, 400);
          if (!title || !detail) return j({ error: 'اكتب المهمة وتفاصيلها' }, 400);
          if (s.cfg.kill) return j({ error: 'زر الإيقاف الكامل شغال — اقفله الأول' }, 409);
          if ((s.rt.pauseUntil ?? 0) > Date.now()) return j({ error: s.rt.pauseWhy ?? 'الفريق واقف مؤقتًا' }, 409);
          if (s.cfg.agents[id]?.enabled === false) return j({ error: 'الوكيل متوقف — شغّله الأول' }, 409);
          const r = art(s, id);
          if (r.status === 'running' || s.rt.queue.some((q) => q.agent === id)) return j({ error: 'الوكيل شغال أو في الطابور بالفعل' }, 409);
          if (r.runsToday >= target.dailyRuns * 2) return j({ error: 'الوكيل وصل لحد التشغيل اليدوي اليومي' }, 429);
          const taskId = `ot_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
          const by = String(b.by ?? 'owner').slice(0, 40);
          const at = new Date().toISOString();
          if (!this.enqueue(id, by)) return j({ error: 'الوكيل دخل الطابور بالفعل' }, 409);
          try {
            await this.env.DB.prepare('INSERT INTO org_tasks (id,at,by_agent,agent,title,detail,status,updated_at) VALUES (?,?,?,?,?,?,?,?)').bind(taskId, at, by, id, title, detail, 'queued', at).run();
          } catch (e) {
            s.rt.queue = s.rt.queue.filter((q) => q.agent !== id);
            r.status = 'idle';
            throw e;
          }
          await this.save(); await this.arm();
          return j({ ok: true, taskId, queued: id, position: s.rt.queue.length });
        }
        case '/room': {
          s.rt.chat ??= [];
          if (b.action === 'read') return j({ messages: s.rt.chat.slice(-80) });
          const item = appendChatMessage(s.rt.chat, String(b.author ?? 'المالك'), 'owner', b.text);
          if (!item) return j({ error: 'اكتب رسالة' }, 400);
          await this.save();
          this.scheduleRoomMessage(item);
          return j({ ok: true, message: item, messages: s.rt.chat.slice(-80) });
        }
        case '/room-signal': return j(roomSignal(s.rt.chat ?? [])); // instant-presence poll: id/time/count only, no content
        case '/council': {
          const topic = String(b.topic ?? '').trim().slice(0, 300);
          if (topic.length < 4) return j({ error: 'اكتب موضوع للمجلس' }, 400);
          if (s.cfg.kill) return j({ error: 'زر الإيقاف الكامل شغال' }, 409);
          if (s.rt.council?.status === 'running' || s.rt.queue.some((q) => q.agent === '__council')) return j({ error: 'في مجلس شغال دلوقتي — استنى يخلص' }, 409);
          if ((s.use.tools.council ?? 0) >= 6) return j({ error: 'كفاية 6 مجالس في اليوم (عشان الحصة المجانية)' }, 429);
          const participants = Array.isArray(b.agents) && b.agents.length ? b.agents.map(String).filter((id: string) => agentById(id) && agentById(id)!.every > 0).slice(0, 4) : pickParticipants(s, topic);
          if (participants.length < 2) return j({ error: 'محتاج وكيلين شغالين على الأقل' }, 400);
          s.use.tools.council = (s.use.tools.council ?? 0) + 1;
          s.rt.council = { id: `cn_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`, topic, by: String(b.by ?? 'owner'), status: 'running', at: new Date().toISOString(), participants, evidence: {}, messages: [] } satisfies Council;
          s.rt.queue.unshift({ agent: '__council', by: String(b.by ?? 'owner'), at: Date.now(), topic });
          await this.save(); await this.arm();
          return j({ ok: true, council: s.rt.council });
        }
        case '/mcp-auth': {
          const h = await sha(String(b.token ?? ''));
          const c = (s.cfg.mcp ?? []).find((x) => x.hash === h && !x.revoked);
          return j({ client: c ? { id: c.id, name: c.name, scopes: c.scopes, agentId: c.agentId, tools: mcpAllowedToolIds(c, s.cfg) } : null });
        }
        case '/mcp-clients': {
          s.cfg.mcp ??= [];
          if (b.op === 'create') {
            if (s.cfg.mcp.filter((x) => !x.revoked).length >= 10) return j({ error: 'كفاية 10 عملاء' }, 409);
            const agentId = String(b.agentId ?? '');
            const agent = agentById(agentId);
            const role = mcpRoleById(agentId);
            if ((!agent || (agent.every === 0 && agent.id !== DEPUTY_ID)) && !role) return j({ error: 'اختار دور وكيل صالح لربط التوكن' }, 400);
            if (b.control && !isControlRole(agentId) && !role?.control) return j({ error: 'صلاحية التحكم غير متاحة للدور ده' }, 400);
            const raw = `sfq_mcp_${[...crypto.getRandomValues(new Uint8Array(24))].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
            const scopes = ['read', ...(b.auto ? ['auto'] : []), ...(b.control ? ['control'] : [])];
            const c = { id: `mc_${crypto.randomUUID().slice(0, 8)}`, name: String(b.name ?? 'client').replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 40) || 'client', scopes, agentId, hash: await sha(raw), createdAt: new Date().toISOString(), calls: 0, lastUsed: null as string | null, revoked: false };
            s.cfg.mcp.push(c); await this.save();
            return j({ ok: true, token: raw, client: { ...c, hash: undefined } }); // the ONLY time the token is shown
          }
          if (b.op === 'revoke') { const c = s.cfg.mcp.find((x) => x.id === b.id); if (c) c.revoked = true; await this.save(); }
          return j({ ok: true, state: this.view() });
        }
        case '/mcp-call': {
          const c = (s.cfg.mcp ?? []).find((x) => x.id === b.client && !x.revoked);
          if (!c) return j({ ok: false, note: 'عميل مش معروف' }, 403);
          const toolName = String(b.tool);
          const t = toolById(toolName);
          if (!t) return j({ ok: false, note: 'unknown tool' });
          const args = b.args && typeof b.args === 'object' && !Array.isArray(b.args) ? b.args as Record<string, unknown> : {};
          if (!mcpCanCall(toolName, args, c.scopes, mcpAllowedToolIds(c, s.cfg), c.agentId)) return j({ ok: false, note: 'الأداة مش ضمن صلاحيات التوكن أو الدور المحدد' }, 403);
          const safeWhileStopped = t.tier === 'read' || (isRoomTool(toolName) && (args.action === 'read' || args.action === 'list'));
          if (!safeWhileStopped && s.cfg.kill) return j({ ok: false, note: 'زر الإيقاف الكامل شغال' });
          if (!safeWhileStopped && (s.rt.pauseUntil ?? 0) > Date.now()) return j({ ok: false, note: s.rt.pauseWhy });
          const now = Date.now(); const w = (this.mcpHits.get(c.id) ?? []).filter((t) => now - t < 60_000);
          if (w.length >= 20) return j({ ok: false, note: 'rate limit: 20 calls/min per client' });
          w.push(now); this.mcpHits.set(c.id, w);
          const pseudo: OrgAgent = { id: `mcp:${c.name}`.slice(0, 40), ar: `MCP ${c.name}`, emoji: '🔌', title: 'عميل MCP', team: 'site', reportsTo: 'owner', every: 0, tier: 'fast', tools: [t.id], context: [], persona: '', dailyRuns: 0, actorId: c.agentId ?? `mcp:${c.name}` };
          const previousRoomMessages = this.roomMessageIds();
          c.calls++; c.lastUsed = new Date().toISOString();
          const r = await callMcpTool(this.env, s, pseudo, t, args, c.name);
          await this.save(); this.scheduleNewRoomMessages(previousRoomMessages); if (s.rt.queue.length) await this.arm();
          return j(r);
        }
        case '/hub-call': { // «المساعد أوفلاين»: commands drafted by the in-browser model, queued offline, run here once the owner is back online
          if (s.cfg.kill) return j({ ok: false, note: 'زر الإيقاف الكامل شغال' });
          if ((s.rt.pauseUntil ?? 0) > Date.now()) return j({ ok: false, note: s.rt.pauseWhy });
          const id = String(b.id ?? '').slice(0, 60);
          const seen = ((s.rt as { hubIds?: string[] }).hubIds ??= []);
          if (!id || seen.includes(id)) return j({ ok: true, dup: true, note: 'الأمر ده اتنفّذ قبل كده (متكررش)' });
          if (Date.now() - Number(b.queuedAt ?? 0) > 24 * 3600_000) return j({ ok: false, note: 'الأمر قديم (أكتر من 24 ساعة) — اتجاهل' });
          const now = Date.now(); const w = (this.mcpHits.get('hub-ai') ?? []).filter((t) => now - t < 60_000);
          if (w.length >= 20) return j({ ok: false, note: 'rate limit: 20 calls/min' });
          w.push(now); this.mcpHits.set('hub-ai', w);
          const t = toolById(String(b.tool));
          if (!t) return j({ ok: false, note: 'أداة مش معروفة' });
          seen.push(id); if (seen.length > 100) seen.shift();
          const pseudo: OrgAgent = { id: 'hub-ai', ar: 'المساعد أوفلاين', emoji: '🧠', title: 'مساعد المتصفح', team: 'site', reportsTo: 'owner', every: 0, tier: 'fast', tools: [t.id], context: [], persona: '', dailyRuns: 0, actorId: 'owner' };
          const previousRoomMessages = this.roomMessageIds();
          const r = await callGuardedTool(this.env, s, pseudo, t, b.args ?? {}, 'المساعد أوفلاين', 'hub-ai');
          await this.save();
          this.scheduleNewRoomMessages(previousRoomMessages);
          return j(r);
        }
        case '/tick': { // cron safety net: queue whatever is due
          s.rt.lastTick = new Date().toISOString();
          this.due();
          await this.save(); if (s.rt.queue.length) await this.arm();
          return j({ ok: true, queue: s.rt.queue.length });
        }
        case '/cfg': {
          if (typeof b.kill === 'boolean') { s.cfg.kill = b.kill; if (b.kill) { for (const q of s.rt.queue) art(s, q.agent).status = 'off'; s.rt.queue = []; } }
          if (typeof b.goal === 'string' && b.goal.trim()) s.cfg.goal = b.goal.trim().slice(0, 400);
          if (b.agent && agentById(b.agent)) {
            const c = (s.cfg.agents[b.agent] ??= {});
            if (typeof b.enabled === 'boolean') { c.enabled = b.enabled; art(s, b.agent).status = b.enabled ? 'idle' : 'off'; }
            if (b.pin !== undefined) c.pin = b.pin ? String(b.pin).slice(0, 160) : null;
            if (b.perms && typeof b.perms === 'object' && !Array.isArray(b.perms)) c.perms = { ...(c.perms ?? {}), ...Object.fromEntries(Object.entries(b.perms).filter(([k, v]) => agentById(b.agent)!.tools.includes(k) && typeof v === 'boolean')) };
          }
          if (b.github !== undefined) {
            if (b.github === null) s.cfg.github = null;
            else {
              const repo = String(b.github.repo ?? s.cfg.github?.repo ?? 'Omar08263/safqa');
              if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return j({ error: 'اسم الريبو غلط' }, 400);
              const key = b.github.key ? await seal(this.rawEnv.FIELD_KEYS, 'org-github', String(b.github.key).trim().slice(0, 300)) : s.cfg.github?.key ?? null;
              s.cfg.github = { repo, key };
            }
          }
          await this.save();
          return j({ ok: true, state: this.view() });
        }
        case '/external': {
          const list = (s.cfg.external ??= []);
          const op = String(b.op ?? '');
          if (op === 'discover') {
            const d = await discoverExternalAgent(this.rawEnv, String(b.url ?? ''));
            return j(d, d.ok ? 200 : 400);
          }
          if (op === 'remove') {
            s.cfg.external = list.filter((x) => x.id !== b.id);
          } else if (op === 'toggle') {
            const item = list.find((x) => x.id === b.id);
            if (!item) return j({ error: 'مش موجود' }, 404);
            item.enabled = typeof b.enabled === 'boolean' ? b.enabled : !item.enabled;
          } else if (op === 'add') {
            if (list.length >= 20) return j({ error: 'كفاية 20 وكيل خارجي' }, 409);
            const kind = b.kind === 'mcp' || b.kind === 'webhook' ? b.kind : 'a2a';
            const chk = baseUrlOk(this.rawEnv, String(b.url ?? ''));
            if (!chk.ok) return j({ error: chk.why }, 400);
            const name = String(b.name ?? '').trim().slice(0, 60);
            if (!name) return j({ error: 'اكتب اسم الوكيل الخارجي' }, 400);
            const rawTok = typeof b.token === 'string' && b.token.trim() ? b.token.trim().slice(0, 400) : null;
            if (rawTok && !this.rawEnv.FIELD_KEYS) return j({ error: 'مفيش FIELD_KEYS — مش هنحفظ توكن من غير تشفير' }, 400);
            const token = rawTok ? await seal(this.rawEnv.FIELD_KEYS, 'org-external', rawTok) : null;
            const skills = Array.isArray(b.skills) ? b.skills.map((x: unknown) => String(x).trim().slice(0, 60)).filter(Boolean).slice(0, 12) : [];
            const entry: ExternalAgentCfg = {
              id: `ext_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`,
              kind,
              name,
              url: chk.url,
              description: String(b.description ?? '').trim().slice(0, 240),
              skills,
              token,
              enabled: true,
              addedAt: new Date().toISOString(),
            };
            list.push(entry);
          } else {
            return j({ error: 'op?' }, 400);
          }
          await this.save();
          return j({ ok: true, state: this.view() });
        }
        case '/providers': {
          const op = String(b.op);
          if (op === 'remove') s.providers = s.providers.filter((p) => p.id !== b.id);
          else if (op === 'add' || op === 'update') {
            const prev = op === 'update' ? s.providers.find((p) => p.id === b.id) : undefined;
            if (op === 'update' && !prev) return j({ error: 'مش موجود' }, 404);
            if (op === 'add' && s.providers.filter((p) => p.kind === b.kind && p.kind !== 'selfhost').length) return j({ error: 'مسموح حساب/مفتاح واحد بس لكل مزوّد (من غير تجميع حصص)' }, 409);
            if (op === 'add' && s.providers.length >= 8) return j({ error: 'كفاية 8 مزوّدين' }, 409);
            let p: ProviderCfg;
            try {
              p = await buildProvider(this.rawEnv, b, prev);
            } catch (e) {
              console.log('orgdo provider', String((e as Error).message ?? e).slice(0, 200));
              return j({ error: 'بيانات المزوّد غير صالحة' }, 400);
            }
            s.providers = prev ? s.providers.map((x) => (x.id === p.id ? p : x)) : [...s.providers, p];
          } else if (op === 'test') {
            const p = s.providers.find((x) => x.id === b.id);
            if (!p) return j({ error: 'مش موجود' }, 404);
            const t = await testProvider(this.rawEnv, p);
            p.lastTest = { at: new Date().toISOString(), ok: t.ok, ms: t.ms, note: t.note };
            if (t.ok && t.models?.length && !p.models.length) p.models = t.models.slice(0, 3);
            await this.save();
            return j({ ok: true, test: t, state: this.view() });
          } else return j({ error: 'op?' }, 400);
          await this.save();
          return j({ ok: true, state: this.view() });
        }
      }
      return j({ error: 'not found' }, 404);
    } catch (e) {
      console.log('orgdo', String((e as Error).stack ?? e).slice(0, 300));
      return j({ error: 'حصلت مشكلة' }, 500);
    }
  }

  async alarm() {
    if (this.busy) return;
    this.busy = true;
    const s = await this.load();
    try {
      Budget.setJob('org');
      this.due();
      for (let i = 0; i < PER_ALARM && s.rt.queue.length && !s.cfg.kill; i++) {
        const q = s.rt.queue.shift()!;
        await this.save();
        if (q.agent === '__council') {
          if (s.rt.council?.status === 'running') await runCouncil(this.env, s, s.rt.council, () => this.save()).catch((e) => { if (s.rt.council) { s.rt.council.status = 'failed'; s.rt.council.decision = { text: `حصلت مشكلة: ${String((e as Error).message ?? e).slice(0, 120)}`, executed: [] }; } });
          await this.save();
          break; // a council is a full invocation's worth of work
        }
        const previousRoomMessages = this.roomMessageIds();
        await runAgent(this.env, s, q.agent, q.by);
        await this.save();
        this.scheduleNewRoomMessages(previousRoomMessages);
      }
    } finally {
      this.busy = false;
      await this.save();
      if (s.rt.queue.length && !s.cfg.kill) await this.state.storage.setAlarm(Date.now() + 1000);
      else if (!s.cfg.kill) {
        // Self-scheduling heartbeat: wake for the next due agent (≥5 min), the 10-min cron is only a safety net.
        if ((s.rt.pauseUntil ?? 0) > Date.now()) { await this.state.storage.setAlarm(s.rt.pauseUntil!); return; }
        const next = Math.min(...AGENTS.filter((a) => a.every > 0 && s.cfg.agents[a.id]?.enabled !== false).map((a) => s.rt.agents[a.id]?.nextRun ?? Date.now() + 3600_000));
        await this.state.storage.setAlarm(Math.max(Date.now() + 5 * 60_000, Number.isFinite(next) ? next : Date.now() + 3600_000));
      }
    }
  }
}
