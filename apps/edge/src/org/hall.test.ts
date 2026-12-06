// Agents' Hall upgrade (Omar's order 2026-12-06): bot-to-bot DM threads, task team rooms with a leader,
// and the Chief coordinator agent. Storage is OrgDO storage (zero Turso cost) — these tests drive the tools
// with in-memory stores plus one OrgDO persistence round-trip.
import { describe, expect, it } from 'vitest';
import { AGENTS, agentById } from './agents';
import { OrgDO } from './do';
import { freshCfg, freshRt } from './engine';
import { mcpAllowedToolIds, mcpCanCall } from './mcp-policy';
import { MCP_DEPUTY_CUE_ID } from './mcp-roles';
import { freshUsage } from './providers';
import { freshDmState, freshTeamState, toolById, TOOLS, type OrgChatMessage, type ToolCtx } from './tools';

const taskRows = new Map<string, { id: string; status: string; result?: string }>([['ot_task1', { id: 'ot_task1', status: 'todo' }]]);
const fakeDb = {
  prepare(sql: string) {
    const stmt = {
      values: [] as unknown[],
      bind(...values: unknown[]) { this.values = values; return this; },
      async first() {
        if (sql.includes('FROM org_tasks')) return taskRows.get(String(this.values[0])) ?? null;
        return null;
      },
      async run() {
        if (sql.includes('UPDATE org_tasks')) {
          const t = taskRows.get(String(this.values[2]));
          if (t && ['todo', 'doing', 'queued'].includes(t.status)) { t.status = 'done'; t.result = String(this.values[0]); }
        }
        return { success: true, meta: { rows_written: 1 } };
      },
      async all() { return { success: true, results: [], meta: { rows_read: 0 } }; },
    };
    return stmt;
  },
  async batch(stmts: { run: () => Promise<unknown> }[]) { return Promise.all(stmts.map((x) => x.run())); },
};

const mkCtx = (actorId: string, shared?: { dm: ReturnType<typeof freshDmState>; teams: ReturnType<typeof freshTeamState>; chat: OrgChatMessage[] }): ToolCtx => ({
  env: { DB: fakeDb } as never,
  agent: actorId,
  actorId,
  use: freshUsage('today'),
  chat: shared?.chat ?? [],
  dm: shared?.dm ?? freshDmState(),
  teams: shared?.teams ?? freshTeamState(),
});
const dm = toolById('team.dm')!;
const room = toolById('team.room')!;

describe('team.dm — bot-to-bot private threads', () => {
  it('opens one thread per pair, exchanges messages, and lists only my threads', async () => {
    const shared = { dm: freshDmState(), teams: freshTeamState(), chat: [] as OrgChatMessage[] };
    const hunter = mkCtx('hunter', shared);
    const auditor = mkCtx('auditor', shared);
    const opened = await dm.run!(hunter, { action: 'open', to: 'auditor' });
    expect(opened.ok).toBe(true);
    const threadId = (opened.data as { threadId: string }).threadId;
    const reopened = await dm.run!(auditor, { action: 'open', to: 'hunter' });
    expect((reopened.data as { threadId: string }).threadId).toBe(threadId); // same pair ⇒ same thread
    expect(shared.dm.index).toHaveLength(1);

    expect((await dm.run!(hunter, { action: 'send', threadId, message: 'شفت خصم مشبوه؟' })).ok).toBe(true);
    expect((await dm.run!(auditor, { action: 'send', to: 'hunter', message: 'أيوه، بتحقق منه' })).ok).toBe(true);
    const read = await dm.run!(hunter, { action: 'read', threadId });
    const msgs = (read.data as { messages: OrgChatMessage[] }).messages;
    expect(msgs.map((m) => m.author)).toEqual(['hunter', 'auditor']);
    expect(msgs[1]?.text).toContain('بتحقق');

    const list = await dm.run!(auditor, { action: 'list' });
    expect((list.data as unknown[]).length).toBe(1);
    const outsider = mkCtx('seo', shared);
    expect(((await dm.run!(outsider, { action: 'list' })).data as unknown[]).length).toBe(0);
  });

  it('keeps threads private: non-parties cannot read or send; owner/deputy may read for oversight', async () => {
    const shared = { dm: freshDmState(), teams: freshTeamState(), chat: [] as OrgChatMessage[] };
    const hunter = mkCtx('hunter', shared);
    const opened = await dm.run!(hunter, { action: 'open', to: 'auditor' });
    const threadId = (opened.data as { threadId: string }).threadId;
    await dm.run!(hunter, { action: 'send', threadId, message: 'سر بينا' });

    const seo = mkCtx('seo', shared);
    expect((await dm.run!(seo, { action: 'read', threadId })).ok).toBe(false);
    expect((await dm.run!(seo, { action: 'send', threadId, message: 'أنا داخل' })).ok).toBe(false);

    const deputy = mkCtx('deputy', shared);
    expect((await dm.run!(deputy, { action: 'read', threadId })).ok).toBe(true);
    expect((await dm.run!(deputy, { action: 'send', threadId, message: 'مش طرف' })).ok).toBe(false);
  });

  it('rejects unknown peers, self-DMs, and empty messages', async () => {
    const c = mkCtx('hunter');
    expect((await dm.run!(c, { action: 'open', to: 'nobody' })).ok).toBe(false);
    expect((await dm.run!(c, { action: 'open', to: 'hunter' })).ok).toBe(false);
    const opened = await dm.run!(c, { action: 'open', to: 'chief' });
    expect(opened.ok).toBe(true);
    expect((await dm.run!(c, { action: 'send', threadId: (opened.data as { threadId: string }).threadId, message: '   ' })).ok).toBe(false);
  });
});

describe('team.room — task teams with a leader', () => {
  it('creates a team, members post, leader closes with a summary in the main room + linked task closed', async () => {
    taskRows.set('ot_task1', { id: 'ot_task1', status: 'todo' });
    const shared = { dm: freshDmState(), teams: freshTeamState(), chat: [] as OrgChatMessage[] };
    const chief = mkCtx('chief', shared);
    const created = await room.run!(chief, { action: 'create', title: 'فحص خصومات الجمعة', leader: 'chief', members: ['hunter', 'auditor'], taskId: 'ot_task1' });
    expect(created.ok).toBe(true);
    const teamId = (created.data as { id: string }).id;
    expect((created.data as { members: string[] }).members).toEqual(['chief', 'hunter', 'auditor']);

    const hunter = mkCtx('hunter', shared);
    expect((await room.run!(hunter, { action: 'post', teamId, message: 'بدأت الفحص' })).ok).toBe(true);
    const seo = mkCtx('seo', shared);
    expect((await room.run!(seo, { action: 'post', teamId, message: 'أنا مش عضو' })).ok).toBe(false);
    expect((await room.run!(seo, { action: 'read', teamId })).ok).toBe(false);

    // Only the leader closes.
    expect((await room.run!(hunter, { action: 'close', teamId, summary: 'خلصنا' })).ok).toBe(false);
    const closed = await room.run!(chief, { action: 'close', teamId, summary: 'لقينا 3 خصومات وهمية واتأكدنا من 12 عرض حقيقي.' });
    expect(closed.ok).toBe(true);
    expect((closed.data as { taskClosed: boolean }).taskClosed).toBe(true);
    expect(taskRows.get('ot_task1')?.status).toBe('done');
    // Summary landed in the main room, authored by the leader.
    expect(shared.chat).toHaveLength(1);
    expect(shared.chat[0]?.author).toBe('chief');
    expect(shared.chat[0]?.text).toContain('فحص خصومات الجمعة');
    expect(shared.chat[0]?.text).toContain('3 خصومات وهمية');
    // Closed team refuses new posts.
    expect((await room.run!(hunter, { action: 'post', teamId, message: 'لسه في حاجة' })).ok).toBe(false);
  });

  it('validates leader, members, and the linked board task', async () => {
    const c = mkCtx('chief');
    expect((await room.run!(c, { action: 'create', title: 'x', leader: 'nobody', members: ['hunter'] })).ok).toBe(false);
    expect((await room.run!(c, { action: 'create', title: 'x', leader: 'chief', members: [] })).ok).toBe(false);
    expect((await room.run!(c, { action: 'create', title: 'x', leader: 'chief', members: ['hunter'], taskId: 'ot_missing' })).ok).toBe(false);
    expect((await room.run!(c, { action: 'create', title: '', leader: 'chief', members: ['hunter'] })).ok).toBe(false);
  });

  it('lists only teams I belong to (oversight sees all)', async () => {
    const shared = { dm: freshDmState(), teams: freshTeamState(), chat: [] as OrgChatMessage[] };
    const chief = mkCtx('chief', shared);
    await room.run!(chief, { action: 'create', title: 'فريق أ', leader: 'chief', members: ['hunter'] });
    await room.run!(chief, { action: 'create', title: 'فريق ب', leader: 'mudir', members: ['seo'] });
    const hunter = mkCtx('hunter', shared);
    expect(((await room.run!(hunter, { action: 'list' })).data as unknown[]).length).toBe(1);
    const deputy = mkCtx('deputy', shared);
    expect(((await room.run!(deputy, { action: 'list' })).data as unknown[]).length).toBe(2);
  });
});

describe('chief coordinator + MCP policy', () => {
  it('registers chief as a lead agent reporting to mudir with real coordination tools', () => {
    const chief = agentById('chief');
    expect(chief).toBeTruthy();
    expect(chief!.team).toBe('lead');
    expect(chief!.reportsTo).toBe('mudir');
    expect(chief!.every).toBeGreaterThan(0);
    for (const t of ['team.dm', 'team.room', 'board.task', 'agents.run', 'board.read']) expect(chief!.tools).toContain(t);
    expect(chief!.context.some((c) => c.tool === 'team.room')).toBe(true);
    // The owner-reporting invariant stays intact.
    expect(AGENTS.filter((a) => a.reportsTo === 'owner').map((a) => a.id)).toEqual(['mudir', 'deputy']);
  });

  it('gives every working agent team.dm and only coordinators team.room', () => {
    for (const a of AGENTS.filter((x) => x.tools.length > 0)) expect(a.tools).toContain('team.dm');
    expect(agentById('mudir')!.tools).toContain('team.room');
    expect(agentById('deputy')!.tools).toContain('team.room');
    expect(agentById('hunter')!.tools).not.toContain('team.room');
  });

  it('scopes room-tool writes to control tokens; reads/lists work with read scope', () => {
    const cfg = freshCfg();
    const depIds = mcpAllowedToolIds({ agentId: 'deputy', scopes: ['read', 'auto', 'control'] }, cfg);
    expect(depIds).toContain('team.dm');
    expect(depIds).toContain('team.room');
    expect(mcpCanCall('team.dm', { action: 'read' }, ['read'], depIds, 'deputy')).toBe(true);
    expect(mcpCanCall('team.dm', { action: 'list' }, ['read'], depIds, 'deputy')).toBe(true);
    expect(mcpCanCall('team.dm', { action: 'send', message: 'hi' }, ['read'], depIds, 'deputy')).toBe(false);
    expect(mcpCanCall('team.dm', { action: 'send', message: 'hi' }, ['read', 'control'], depIds, 'deputy')).toBe(true);
    expect(mcpCanCall('team.room', { action: 'create' }, ['read', 'auto'], depIds, 'deputy')).toBe(false);
    expect(mcpCanCall('team.room', { action: 'create' }, ['read', 'control'], depIds, 'deputy')).toBe(true);
    // Cue's frozen profile was deliberately expanded with the two new tools.
    const cueIds = mcpAllowedToolIds({ agentId: MCP_DEPUTY_CUE_ID, scopes: ['read', 'auto', 'control'] }, cfg);
    expect(cueIds).toContain('team.dm');
    expect(cueIds).toContain('team.room');
    expect(cueIds.sort()).toEqual(TOOLS.map((t) => t.id).sort());
  });
});

describe('OrgDO persistence for DM threads', () => {
  it('persists dm:index + dm:<id> on mcp-call and reloads them in a fresh DO instance', async () => {
    const cfg = freshCfg();
    cfg.mcp = [{ id: 'dep-client', name: 'Muse', scopes: ['read', 'auto', 'control'], agentId: 'deputy', hash: 'h', createdAt: '', calls: 0, lastUsed: null, revoked: false }];
    const values = new Map<string, unknown>([['cfg', cfg], ['rt', { ...freshRt(), chat: [] }]]);
    const storage = {
      async get<T>(key: string) { return values.get(key) as T | undefined; },
      async put(items: Record<string, unknown>) { for (const [k, v] of Object.entries(items)) values.set(k, v); },
      async getAlarm() { return null; },
      async setAlarm() {},
    };
    const mk = () => new OrgDO({ storage, waitUntil: () => undefined } as never, { DB: fakeDb, DB_PRIMARY: 'd1' } as never);
    const call = (org: OrgDO, tool: string, args: Record<string, unknown>) => org.fetch(new Request('https://org/mcp-call', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client: 'dep-client', tool, args }),
    }));
    const org1 = mk();
    const opened = await (await call(org1, 'team.dm', { action: 'open', to: 'chief' })).json() as { ok: boolean; data: { threadId: string } };
    expect(opened.ok).toBe(true);
    const sent = await (await call(org1, 'team.dm', { action: 'send', threadId: opened.data.threadId, message: 'أهلًا يا شيف' })).json() as { ok: boolean };
    expect(sent.ok).toBe(true);
    expect(values.has('dm:index')).toBe(true);
    expect(values.has(`dm:${opened.data.threadId}`)).toBe(true);

    const org2 = mk();
    const read = await (await call(org2, 'team.dm', { action: 'read', threadId: opened.data.threadId })).json() as { ok: boolean; data: { messages: OrgChatMessage[] } };
    expect(read.ok).toBe(true);
    expect(read.data.messages).toHaveLength(1);
    expect(read.data.messages[0]?.author).toBe('deputy');
    expect(read.data.messages[0]?.text).toContain('أهلًا يا شيف');
  });
});
