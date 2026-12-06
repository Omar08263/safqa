import { describe, expect, it } from 'vitest';
import { baseUrlOk, chain, freshUsage, type ProviderCfg } from './providers';
import { AGENTS } from './agents';
import { appendChatMessage, roomSignal, TOOLS } from './tools';
import { sendRiwaqRoomEvent } from './owner-notify';
import { mcpAllowedToolIds, mcpCanCall } from './mcp-policy';
import { MCP_DEPUTY_CUE_ID, MCP_ROLE_PROFILES } from './mcp-roles';

const env = { ORG_NEURON_BUDGET: '3500', ORG_SELFHOST_ALLOW: 'ollama.example.org' } as never;
const p = (o: Partial<ProviderCfg>): ProviderCfg => ({ id: 'x', kind: 'groq', label: 'x', baseUrl: 'https://api.groq.com/openai/v1', key: 'k', models: ['qwen/qwen3.8-27b'], dailyCap: 900, rpm: 25, enabled: true, addedAt: '', ...o });

describe('org providers', () => {
  it('SSRF guard: https hostnames only, http only for allow-listed hosts', () => {
    expect(baseUrlOk(env, 'https://qwen.my-tunnel.com').ok).toBe(true);
    expect(baseUrlOk(env, 'https://qwen.my-tunnel.com:11434/v1')).toEqual({ ok: true, url: 'https://qwen.my-tunnel.com:11434/v1' });
    expect(baseUrlOk(env, 'http://qwen.my-tunnel.com').ok).toBe(false);
    expect(baseUrlOk(env, 'http://ollama.example.org/v1').ok).toBe(true);
    for (const bad of ['https://127.0.0.1', 'https://10.0.0.5:11434', 'https://localhost:11434', 'https://box.internal', 'https://[::1]', 'https://u:p@x.com', 'https://safqa-api.safqaeg.workers.dev', 'file:///etc/passwd']) expect(baseUrlOk(env, bad).ok).toBe(false);
  });
  it('fallback chain: self-hosted first, then Workers AI, then keyed providers; spent ones drop out', () => {
    const use = freshUsage('d');
    const list = [p({ id: 'groq-1' }), p({ id: 'self-1', kind: 'selfhost', baseUrl: 'https://q.example.com/v1', key: null, models: ['qwen3:8b'], dailyCap: 0 })];
    const c = chain(env, list, use, { tier: 'smart', messages: [] });
    expect(c[0]).toEqual(['self-1', 'qwen3:8b']);
    expect(c[1]).toEqual(['workers-ai', '@cf/qwen/qwen3.8-27b']);
    expect(c.some((x) => x[0] === 'groq-1')).toBe(true);
    use.prov['groq-1'] = { req: 900, ok: 900, fail: 0, neurons: 0, tokens: 0 };
    use.neurons = 5000; // org neuron budget spent
    const c2 = chain(env, list, use, { tier: 'smart', messages: [] });
    expect(c2).toEqual([['self-1', 'qwen3:8b']]);
    expect(chain(env, [], use, { tier: 'fast', messages: [] })).toEqual([]); // nothing left ⇒ engine parks the run
  });
  it('budget-aware: smart work steps down to fast models past 60% of the neuron budget', () => {
    const use = freshUsage('d'); use.neurons = 2500;
    expect(chain(env, [], use, { tier: 'smart', messages: [] })[0]![1]).toBe('@cf/google/gemma-4-26b-a4b-it');
  });
});

describe('org tools & permissions', () => {
  it('every agent tool exists, and dangerous tools are approval-only', () => {
    const ids = new Set(TOOLS.map((t) => t.id));
    for (const a of AGENTS) for (const t of a.tools) expect(ids.has(t)).toBe(true);
    for (const id of ['user.ban', 'user.delete', 'money.action', 'telegram.post', 'github.merge', 'security.change', 'site.banner', 'site.announce', 'site.flag']) expect(TOOLS.find((t) => t.id === id)!.tier).toBe('approval');
    for (const t of TOOLS.filter((x) => x.tier === 'approval')) { expect(t.run).toBeUndefined(); expect(t.apply).toBeTypeOf('function'); }
    for (const t of TOOLS.filter((x) => x.tier !== 'approval')) expect(t.run).toBeTypeOf('function');
    expect(AGENTS.filter((a) => a.reportsTo === 'owner').map((a) => a.id)).toEqual(['mudir', 'deputy']);
  });
  it('shared room messages are sanitized, bounded, and newest-first retained', () => {
    const messages = [] as NonNullable<import('./engine').Rt['chat']>;
    const long = appendChatMessage(messages, '<owner>', 'owner', `  hello\u0000 ${'x'.repeat(1600)}  `);
    expect(long?.author).toBe('owner');
    expect(long?.text).toHaveLength(1500);
    expect(long?.text).not.toContain('\u0000');
    for (let i = 0; i < 125; i++) appendChatMessage(messages, 'agent', 'agent', `m${i}`);
    expect(messages).toHaveLength(120);
    expect(messages[0]?.text).toBe('m5');
    expect(messages.at(-1)?.text).toBe('m124');
  });
  it('room signal exposes last id/time/count only — never text or author', () => {
    expect(roomSignal([])).toEqual({ lastId: null, lastAt: null, total: 0 });
    const messages = [] as NonNullable<import('./engine').Rt['chat']>;
    appendChatMessage(messages, 'secret-author@example.com', 'owner', 'نص سري لا يظهر');
    const sig = roomSignal(messages);
    expect(sig.total).toBe(1);
    expect(sig.lastId).toBe(messages[0]?.id);
    expect(sig.lastAt).toBe(messages[0]?.at);
    expect(JSON.stringify(sig)).not.toContain('سري');
    expect(JSON.stringify(sig)).not.toContain('secret-author');
    expect(Object.keys(sig).sort()).toEqual(['lastAt', 'lastId', 'total']);
  });
});

describe('Riwaq room-message event', () => {
  it('posts only IDs for owners and agents, uses a stable idempotency key, and suppresses repeats', async () => {
    const calls: { target: string; init?: RequestInit }[] = [];
    const fetcher: typeof fetch = async (input, init) => {
      calls.push({ target: String(input), init });
      return new Response(null, { status: 202 });
    };
    const owner = {
      id: 'chat_owner_event_1',
      at: '2026-12-04T11:00:00.000Z',
      author: 'owner@example.com',
      role: 'owner' as const,
      text: 'نص مالك خاص لا يجب إرساله',
    };
    const muse = { ...owner, id: 'chat_muse_event_1', author: 'Muse', role: 'agent' as const, text: 'نص Muse خاص' };
    const agent = { ...owner, id: 'chat_agent_event_1', author: 'mudir', role: 'agent' as const, text: 'نص وكيل خاص' };

    for (const message of [owner, muse, agent]) {
      expect(await sendRiwaqRoomEvent({ RIWAQ_OWNER_MESSAGE_WEBHOOK: 'https://hooks.example.test/opaque' }, message, fetcher)).toBe(true);
    }
    expect(await sendRiwaqRoomEvent({ RIWAQ_OWNER_MESSAGE_WEBHOOK: 'https://hooks.example.test/opaque' }, muse, fetcher)).toBe(true);
    expect(calls).toHaveLength(3);
    for (const [index, message] of [owner, muse, agent].entries()) {
      const call = calls[index]!;
      expect(call.target).toBe('https://hooks.example.test/opaque');
      expect(call.init?.method).toBe('POST');
      expect(call.init?.redirect).toBe('error');
      expect(new Headers(call.init?.headers).get('idempotency-key')).toBe(message.id);
      expect(JSON.parse(String(call.init?.body))).toEqual({ messageId: message.id });
      expect(String(call.init?.body)).not.toContain(message.text);
      expect(String(call.init?.body)).not.toContain(message.author);
    }
  });

  it('skips Cue-authored messages and refuses missing or insecure webhook URLs', async () => {
    let calls = 0;
    const fetcher: typeof fetch = async () => { calls++; return new Response(null, { status: 202 }); };
    const owner = { id: 'chat_owner_event_2', at: '2026-12-04T11:00:00.000Z', author: 'owner', role: 'owner' as const, text: 'hello' };
    const cue = { ...owner, id: 'chat_cue_event_1', author: 'Cue', role: 'agent' as const };
    const mcpCue = { ...owner, id: 'chat_cue_event_2', author: 'mcp:Cue', role: 'agent' as const };

    expect(await sendRiwaqRoomEvent({}, owner, fetcher)).toBe(false);
    expect(await sendRiwaqRoomEvent({ RIWAQ_OWNER_MESSAGE_WEBHOOK: 'http://hooks.example.test/opaque' }, owner, fetcher)).toBe(false);
    expect(await sendRiwaqRoomEvent({ RIWAQ_OWNER_MESSAGE_WEBHOOK: 'https://hooks.example.test/opaque' }, cue, fetcher)).toBe(false);
    expect(await sendRiwaqRoomEvent({ RIWAQ_OWNER_MESSAGE_WEBHOOK: 'https://hooks.example.test/opaque' }, mcpCue, fetcher)).toBe(false);
    expect(calls).toBe(0);
  });
});

import { handleMcp, mcpToolList } from './mcp';
import { callMcpTool, d1Quota, freshCfg, freshRt } from './engine';
import { OrgDO } from './do';
import { registerOrg } from './api';
describe('mcp server', () => {
  it('read-only tokens cannot see write or approval tools; manager chat read is allowed without send', () => {
    const ro = mcpToolList(['read'], ['deals.hot', 'team.chat', 'user.ban', 'agents.run'], 'mudir');
    expect(ro.every((t) => t.annotations.readOnlyHint || t.name === 'team_chat')).toBe(true);
    expect(ro.some((t) => ['user_ban', 'agents_run'].includes(t.name))).toBe(false);
    expect(ro.some((t) => t.name === 'team_chat')).toBe(true);
    expect(mcpToolList(['read'], ['user.ban']).some((t) => t.name === 'user_ban')).toBe(false);
    expect(mcpToolList(['read']).some((t) => t.name === 'deal_feature')).toBe(false);
    const ctlIds = ['agents.status', 'agents.run', 'agents.configure', 'team.chat'];
    const ctl = mcpToolList(['read', 'control'], ctlIds, 'mudir');
    for (const name of ['agents_status', 'agents_run', 'agents_configure', 'team_chat']) expect(ctl.some((t) => t.name === name)).toBe(true);
    const room = ctl.find((t) => t.name === 'team_chat')!;
    expect(room.inputSchema.properties).toHaveProperty('action');
    expect(room.inputSchema.properties).toHaveProperty('message');
    expect(ctl.every((t) => /^[a-z_]+$/.test(t.name) && t.inputSchema.type === 'object')).toBe(true);
  });
  it('enforces per-role tools, owner tool revocations, and separate execute/control scopes at call time', () => {
    const cfg = freshCfg();
    cfg.agents.mudir = { perms: { 'stats.overview': false } };
    const readIds = mcpAllowedToolIds({ agentId: 'mudir', scopes: ['read'] }, cfg);
    expect(readIds).toContain('agents.status');
    expect(readIds).toContain('team.chat');
    expect(readIds).not.toContain('stats.overview');
    expect(readIds).not.toContain('agents.run');
    expect(readIds).not.toContain('board.task');
    expect(mcpCanCall('team.chat', { action: 'read' }, ['read'], readIds, 'mudir')).toBe(true);
    expect(mcpCanCall('team.chat', { action: 'send', message: 'hi' }, ['read'], readIds, 'mudir')).toBe(false);
    const controlIds = mcpAllowedToolIds({ agentId: 'mudir', scopes: ['read', 'control'] }, cfg);
    expect(mcpCanCall('agents.run', { agent: 'hunter' }, ['read', 'control'], controlIds, 'mudir')).toBe(true);
    expect(mcpCanCall('team.chat', { action: 'send', message: 'hi' }, ['read', 'control'], controlIds, 'mudir')).toBe(true);
    expect(mcpCanCall('content.draft', { title: 'x' }, ['read', 'control'], controlIds, 'mudir')).toBe(false);
    const hunterIds = mcpAllowedToolIds({ agentId: 'hunter', scopes: ['read', 'auto'] }, cfg);
    expect(hunterIds).toContain('deals.hot');
    expect(hunterIds).not.toContain('agents.configure');
    expect(mcpCanCall('agents.configure', { agent: 'mudir', enabled: false }, ['read', 'auto'], hunterIds, 'hunter')).toBe(false);
    expect(hunterIds).not.toContain('board.task');
    expect(mcpCanCall('board.task', { agent: 'mudir', title: 'x', detail: 'delegate' }, ['read', 'auto'], hunterIds, 'hunter')).toBe(false);
    cfg.agents.hunter = { enabled: false };
    const disabledIds = mcpAllowedToolIds({ agentId: 'hunter', scopes: ['read', 'auto', 'control'] }, cfg);
    expect(disabledIds.every((id) => TOOLS.find((t) => t.id === id)?.tier === 'read')).toBe(true);
    expect(mcpCanCall('deal.feature', { ids: ['x'] }, ['read', 'auto'], disabledIds, 'hunter')).toBe(false);
    const legacyIds = mcpAllowedToolIds({ scopes: ['read', 'auto'] }, cfg);
    expect(legacyIds.every((id) => TOOLS.find((t) => t.id === id)?.tier === 'read')).toBe(true);
    expect(mcpCanCall('deal.feature', { ids: [] }, ['read', 'auto'], legacyIds)).toBe(false);
  });
  it('mirrors all Muse tool groups and keeps approval calls proposal-only', async () => {
    const profile = MCP_ROLE_PROFILES[0];
    expect(profile.id).toBe(MCP_DEPUTY_CUE_ID);
    expect(AGENTS.some((agent) => agent.id === MCP_DEPUTY_CUE_ID)).toBe(false);
    const expectedToolIds = TOOLS.map((tool) => tool.id);
    // 33 since the Agents' Hall upgrade (2026-12-06): + team.dm + team.room (auto tier).
    expect(expectedToolIds).toHaveLength(33);
    expect(TOOLS.filter((tool) => tool.tier === 'read')).toHaveLength(13);
    expect(TOOLS.filter((tool) => tool.tier === 'auto')).toHaveLength(11);
    expect(TOOLS.filter((tool) => tool.tier === 'approval')).toHaveLength(9);
    expect(profile.tools).toEqual(expectedToolIds);
    const ids = mcpAllowedToolIds(
      { agentId: MCP_DEPUTY_CUE_ID, scopes: ['read', 'auto', 'control'] },
      freshCfg(),
    );
    expect(ids).toEqual(expectedToolIds);
    expect(mcpCanCall('board.task', {}, ['read', 'auto'], ids, profile.id)).toBe(true);
    expect(
      mcpCanCall('content.draft', {}, ['read', 'auto'], ids, MCP_DEPUTY_CUE_ID),
    ).toBe(true);
    expect(
      mcpCanCall(
        'agents.run',
        { agent: 'hunter' },
        ['read', 'auto'],
        ids,
        MCP_DEPUTY_CUE_ID,
      ),
    ).toBe(false);
    expect(
      mcpCanCall(
        'agents.run',
        { agent: 'hunter' },
        ['read', 'auto', 'control'],
        ids,
        MCP_DEPUTY_CUE_ID,
      ),
    ).toBe(true);
    const approvalTools = TOOLS.filter((tool) => tool.tier === 'approval');
    expect(approvalTools.every((tool) => tool.run === undefined)).toBe(true);
    for (const tool of approvalTools) {
      expect(
        mcpCanCall(tool.id, {}, ['read', 'auto'], ids, MCP_DEPUTY_CUE_ID),
      ).toBe(true);
    }

    const proposalWrites: string[] = [];
    const db = {
      prepare(sql: string) {
        return {
          bind() { return this; },
          async run() {
            proposalWrites.push(sql);
            return { success: true, meta: { rows_written: 1 } };
          },
        };
      },
      async batch(stmts: { run: () => Promise<unknown> }[]) {
        return Promise.all(stmts.map((stmt) => stmt.run()));
      },
    };
    const session = {
      cfg: freshCfg(),
      rt: freshRt(),
      use: freshUsage('today'),
      providers: [],
    } as never;
    const pseudoAgent = { id: 'mcp:Cue', ar: 'MCP Cue', emoji: '⭐' } as never;
    for (const tool of approvalTools) {
      const result = await callMcpTool(
        { DB: db } as never,
        session,
        pseudoAgent,
        tool,
        {},
        'Cue',
      );
      expect(result.note).toContain('مستني موافقة المالك');
    }
    expect(
      proposalWrites.filter((sql) => sql.includes('INSERT INTO org_proposals')),
    ).toHaveLength(approvalTools.length);
  });
  it('deputy role (نائب بلاك ميوز) holds every tool; fateful decisions stay proposals via the approval tier', () => {
    const cfg = freshCfg();
    const full = ['read', 'auto', 'control'];
    const depIds = mcpAllowedToolIds({ agentId: 'deputy', scopes: full }, cfg);
    // Every current tool is allowed, including task assignment and agent control.
    expect(depIds.sort()).toEqual(TOOLS.map((t) => t.id).sort());
    expect(mcpCanCall('board.task', { agent: 'hunter', title: 'x', detail: 'y' }, full, depIds, 'deputy')).toBe(true);
    expect(mcpCanCall('agents.run', { agent: 'hunter' }, full, depIds, 'deputy')).toBe(true);
    expect(mcpCanCall('agents.configure', { agent: 'hunter', enabled: false }, full, depIds, 'deputy')).toBe(true);
    expect(mcpCanCall('team.chat', { action: 'send', message: 'hi' }, full, depIds, 'deputy')).toBe(true);
    // Approval-tier tools are callable only as proposals (callGuardedTool never executes them) — still scope-gated.
    expect(mcpCanCall('money.action', { what: 'x' }, full, depIds, 'deputy')).toBe(true);
    expect(mcpCanCall('money.action', { what: 'x' }, ['read'], depIds, 'deputy')).toBe(false);
    // Read-only deputy token: reads work, writes/control do not.
    const roIds = mcpAllowedToolIds({ agentId: 'deputy', scopes: ['read'] }, cfg);
    expect(mcpCanCall('deals.hot', {}, ['read'], roIds, 'deputy')).toBe(true);
    expect(mcpCanCall('deal.feature', { ids: ['x'] }, ['read'], roIds, 'deputy')).toBe(false);
    expect(mcpCanCall('agents.run', { agent: 'hunter' }, ['read'], roIds, 'deputy')).toBe(false);
    // Owner can still revoke a single tool or disable the whole role.
    cfg.agents.deputy = { perms: { 'github.merge': false } };
    expect(mcpAllowedToolIds({ agentId: 'deputy', scopes: full }, cfg)).not.toContain('github.merge');
    cfg.agents.deputy = { enabled: false };
    const offIds = mcpAllowedToolIds({ agentId: 'deputy', scopes: full }, cfg);
    expect(offIds.every((id) => TOOLS.find((t) => t.id === id)?.tier === 'read')).toBe(true);
    // Other unscheduled agents remain unbindable (naqid every: 0).
    expect(mcpAllowedToolIds({ agentId: 'naqid', scopes: full }, freshCfg())).toEqual([]);
  });
  it('rejects calls without a Safqa MCP token', async () => {
    const r = await handleMcp(new Request('https://x/mcp', { method: 'POST', body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' }), {} as never);
    expect(r.status).toBe(401);
  });
  it('fails closed to an owner proposal when the critic is unavailable and enforces the daily MCP cap', async () => {
    let proposalWrites = 0;
    const db = {
      prepare(sql: string) {
        const stmt = { sql, values: [] as unknown[], bind(...values: unknown[]) { this.values = values; return this; }, async run() { if (sql.includes('INSERT INTO org_proposals')) proposalWrites++; return { success: true }; } };
        return stmt;
      },
      async batch(stmts: { run: () => Promise<unknown> }[]) { return Promise.all(stmts.map((x) => x.run())); },
    };
    const s = { cfg: freshCfg(), rt: freshRt(), use: freshUsage('today'), providers: [], hub: { conns: [], wai: false } } as import('./engine').Session;
    const agent = AGENTS.find((x) => x.id === 'hunter')!;
    let ran = false;
    const tool = { id: 'deal.feature', ar: 'نشر عروض', tier: 'auto', perDay: 1, critic: true, run: async () => { ran = true; return { ok: true, note: 'executed' }; } } as never;
    const first = await callMcpTool({ DB: db } as never, s, agent, tool, { ids: ['deal-1'] }, 'test-client');
    const second = await callMcpTool({ DB: db } as never, s, agent, tool, { ids: ['deal-2'] }, 'test-client');
    expect(first.note).toContain('اقتراح للمالك');
    expect(first.data).toBeTruthy();
    expect(second.note).toContain('الحد اليومي');
    expect(proposalWrites).toBe(1);
    expect(s.use.tools['deal.feature']).toBe(1);
    expect(ran).toBe(false);
  });
  it('recognises the D1 free-quota error', () => {
    expect(d1Quota(new Error("D1_ERROR: Your account has exceeded D1's free tier daily row read limit."))).toBe(true);
    expect(d1Quota(new Error('no such table'))).toBe(false);
  });
});

import { chat, noteFail } from './providers';
describe('provider router', () => {
  const env = { ORG_NEURON_BUDGET: '3500' } as never;
  const mk = (id: string, kind: ProviderCfg['kind'], dailyCap: number, models: string[]): ProviderCfg => ({ id, kind, label: id, baseUrl: 'https://x.example/v1', models, dailyCap, rpm: 30, enabled: true, addedAt: '' });
  it('self-hosted first, then Workers AI, then keyed providers by quota left; tier picks the model', () => {
    const use = freshUsage('d');
    use.prov.g = { req: 800, ok: 0, fail: 0, neurons: 0, tokens: 0 }; // groq 800/900 used
    const list = [mk('g', 'groq', 900, ['big', 'mid', 'small']), mk('s', 'sambanova', 36, ['gpt-oss-120b', 'gemma']), mk('h', 'selfhost', 0, ['qwen3:8b'])];
    const c = chain(env, list, use, { tier: 'smart', messages: [] });
    expect(c[0]).toEqual(['h', 'qwen3:8b']);
    expect(c[1]![0]).toBe('workers-ai');
    const keyed = c.filter((x) => x[0] === 's' || x[0] === 'g');
    expect(keyed).toEqual([['s', 'gpt-oss-120b'], ['g', 'big']]); // sambanova has more quota left today
    expect(chain(env, list, use, { tier: 'cheap', messages: [] }).find((x) => x[0] === 'g')![1]).toBe('small');
  });
  it('a provider that fails 3 times in a row is skipped (circuit open), and a deprecated Workers AI model only drops that model', async () => {
    const use = freshUsage('d');
    const list = [mk('h', 'selfhost', 0, ['qwen3:8b'])];
    const calls: string[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => { calls.push('selfhost'); return new Response('down', { status: 502 }); }) as never;
    const ai = { run: async (m: string) => { calls.push(m); if (m.includes('qwen3.8')) throw new Error('AiError: Model has been deprecated'); return { response: 'تمام', usage: { neurons: 5 } }; } };
    try {
      for (let i = 0; i < 4; i++) {
        const out = await chat({ ...(env as object), AI: ai } as never, list, use, { tier: 'smart', messages: [{ role: 'user', content: 'hi' }] });
        expect(out?.provider).toBe('workers-ai');
      expect(out?.model).toBe('@cf/openai/gpt-oss-120b');
    }
  } finally { globalThis.fetch = realFetch; }
  expect(calls.filter((x) => x === 'selfhost').length).toBe(3); // 4th run skipped the open circuit
  expect(calls.filter((x) => x.includes('qwen3.8')).length).toBe(1); // deprecated model tried once, then dropped for the day
  expect(use.prov.h?.openUntil ?? 0).toBeGreaterThan(Date.now());
});
it('honours Retry-After on 429', () => {
  const u: import('./providers').ProvUse = { req: 0, ok: 0, fail: 0, neurons: 0, tokens: 0 };
  noteFail(u, 30);
  expect((u.openUntil ?? 0) - Date.now()).toBeGreaterThan(25_000);
});
});

describe('offline hub-call safety', () => {
  it('routes critic-marked actions through the fail-closed review gate and keeps approval actions as owner proposals', async () => {
    const statements: string[] = [];
    const db = {
      prepare(sql: string) {
        const stmt = {
          sql,
          values: [] as unknown[],
          bind(...values: unknown[]) { this.values = values; return this; },
          async run() { statements.push(sql); return { success: true, meta: { rows_written: 1 } }; },
          async all() { statements.push(sql); return { success: true, results: [], meta: { rows_read: 0 } }; },
        };
        return stmt;
      },
      async batch(stmts: { run: () => Promise<unknown> }[]) { return Promise.all(stmts.map((x) => x.run())); },
    };
    const values = new Map<string, unknown>([['cfg', { ...freshCfg(), agents: { naqid: { enabled: false } } }]]);
    const storage = {
      async get<T>(key: string) { return values.get(key) as T | undefined; },
      async put(items: Record<string, unknown>) { for (const [key, value] of Object.entries(items)) values.set(key, value); },
      async getAlarm() { return null; },
      async setAlarm() {},
    };
    const org = new OrgDO({ storage } as never, { DB: db, DB_PRIMARY: 'd1' } as never);
    const call = (id: string, tool: string, args: Record<string, unknown>) => org.fetch(new Request('https://org/hub-call', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, tool, args, queuedAt: Date.now() }),
    }));

    const critic = await (await call('hub-test-critic', 'deal.feature', { ids: ['deal-1'] })).json() as { ok: boolean; note: string; data?: { proposal?: string } };
    const approval = await (await call('hub-test-approval', 'user.ban', { userId: 'user-1' })).json() as { ok: boolean; note: string; data?: { proposal?: string } };

    expect(critic.ok).toBe(true);
    expect(critic.note).toContain('الناقد غير متاح');
    expect(critic.data?.proposal).toBeTruthy();
    expect(approval.ok).toBe(true);
    expect(approval.data?.proposal).toBeTruthy();
    expect(statements.filter((sql) => sql.includes('INSERT INTO org_proposals'))).toHaveLength(2);
    expect(statements.some((sql) => sql.includes('FROM catalog'))).toBe(false);
  });
});

describe('Riwaq room notifications from OrgDO', () => {
  it('notifies after save for owner and Muse messages, but not for Cue messages', async () => {
    const db = {
      prepare(sql: string) {
        const stmt = {
          sql,
          values: [] as unknown[],
          bind(...values: unknown[]) { this.values = values; return this; },
          async run() { return { success: true, meta: { rows_written: 1 } }; },
          async all() { return { success: true, results: [], meta: { rows_read: 0 } }; },
        };
        return stmt;
      },
      async batch(stmts: { run: () => Promise<unknown> }[]) { return Promise.all(stmts.map((x) => x.run())); },
    };
    const cfg = freshCfg();
    cfg.mcp = [
      { id: 'muse-client', name: 'Muse', scopes: ['read', 'control'], agentId: 'mudir', hash: 'muse-hash', createdAt: '', calls: 0, lastUsed: null, revoked: false },
      { id: 'cue-client', name: 'Cue', scopes: ['read', 'control'], agentId: MCP_DEPUTY_CUE_ID, hash: 'cue-hash', createdAt: '', calls: 0, lastUsed: null, revoked: false },
    ];
    const values = new Map<string, unknown>([['cfg', cfg], ['rt', { ...freshRt(), chat: [] }]]);
    const storage = {
      async get<T>(key: string) { return values.get(key) as T | undefined; },
      async put(items: Record<string, unknown>) { for (const [key, value] of Object.entries(items)) values.set(key, value); },
      async getAlarm() { return null; },
      async setAlarm() {},
    };
    const waiting: Promise<unknown>[] = [];
    const org = new OrgDO(
      { storage, waitUntil: (promise: Promise<unknown>) => { waiting.push(promise); } } as never,
      { DB: db, DB_PRIMARY: 'd1', RIWAQ_OWNER_MESSAGE_WEBHOOK: 'https://hooks.example.test/opaque' } as never,
    );
    const posts: { id: string; body: string; key: string | null; persisted: boolean }[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = String(init?.body ?? '');
      const id = (JSON.parse(body) as { messageId: string }).messageId;
      const chat = (values.get('rt') as { chat?: { id: string }[] }).chat ?? [];
      posts.push({ id, body, key: new Headers(init?.headers).get('idempotency-key'), persisted: chat.some((message) => message.id === id) });
      return new Response(null, { status: 202 });
    }) as typeof fetch;
    const post = (path: string, body: Record<string, unknown>) => org.fetch(new Request(`https://org${path}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    }));
    try {
      const owner = await (await post('/room', { action: 'send', author: 'owner@example.com', text: 'نص المالك السري' })).json() as { message: { id: string } };
      const muse = await (await post('/mcp-call', { client: 'muse-client', tool: 'team.chat', args: { action: 'send', message: 'نص Muse السري' } })).json() as { ok: boolean; data: { id: string; author: string } };
      const cue = await (await post('/mcp-call', { client: 'cue-client', tool: 'team.chat', args: { action: 'send', message: 'رسالة Cue لا تعِد إيقاظ Cue' } })).json() as { ok: boolean; data: { id: string; author: string } };
      await Promise.all(waiting);

      expect(muse.ok).toBe(true);
      expect(muse.data.author).toBe('Muse');
      expect(cue.ok).toBe(true);
      expect(cue.data.author).toBe('Cue');
      expect(posts.map((event) => event.id)).toEqual([owner.message.id, muse.data.id]);
      expect(posts.every((event) => event.persisted)).toBe(true);
      expect(posts.every((event) => event.body === JSON.stringify({ messageId: event.id }))).toBe(true);
      expect(posts.every((event) => event.key === event.id)).toBe(true);
      expect(posts.some((event) => event.body.includes('سري') || event.body.includes('إيقاظ'))).toBe(false);
      expect(((values.get('rt') as { chat: { id: string }[] }).chat).some((message) => message.id === cue.data.id)).toBe(true);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe('development request intake', () => {
  it('stores a triage-only task and never tries to enqueue or execute it', async () => {
    const writes: { sql: string; values: unknown[] }[] = [];
    const db = {
      prepare(sql: string) {
        const stmt = {
          values: [] as unknown[],
          bind(...values: unknown[]) { this.values = values; return this; },
          async run() { writes.push({ sql, values: [...this.values] }); return { success: true, meta: { rows_written: 1 } }; },
        };
        return stmt;
      },
    };
    const handlers = new Map<string, (ctx: unknown) => unknown>();
    registerOrg((method, path, handler) => handlers.set(`${method} ${path}`, handler), {
      needAdmin: async () => 'owner@example.com',
      body: async (ctx) => (ctx as { req: Request }).req.json(),
    });
    const handler = handlers.get('POST /api/v2/hub/org/dev-request');
    if (!handler) throw new Error('development request handler was not registered');
    const result = await handler({
      req: new Request('https://hub/api/v2/hub/org/dev-request', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: 'تحسين بحث الهاتف', detail: 'إضافة فلتر للمتجر في شاشة البحث.' }),
      }),
      env: { DB: db }, url: new URL('https://hub/api/v2/hub/org/dev-request'), p: [], exec: {},
    });
    const task = writes.find((x) => x.sql.includes('INSERT INTO org_tasks'));
    expect(result).toMatchObject({ ok: true, note: expect.stringContaining('للفرز فقط') });
    expect(task?.values[3]).toBe('mudir');
    expect(task?.values[4]).toBe('[طلب تطوير] تحسين بحث الهاتف');
    expect(task?.values[6]).toBe('request');
    expect(writes.some((x) => x.sql.includes('org_tasks') && x.sql.toLowerCase().includes('queued'))).toBe(false);
  });
});

import { vi } from 'vitest';
vi.mock('../../../admin/public/asmr.js', () => ({ play: () => undefined }));
describe('offline hub AI helpers', () => {
  const tools = [{ id: 'deals.hot', ar: 'x', tier: 'read' }, { id: 'user.ban', ar: 'y', tier: 'approval' }];
  it('parses only known tools and sanitises args', async () => {
    const { parseCommand } = await import('../../../admin/public/offline-ai.js');
    expect(parseCommand('بسم الله {"tool":"deals.hot","args":{"limit":3,"__proto__":{"x":1},"n":{"a":1}}} تمام', tools)).toEqual({ tool: 'deals.hot', tier: 'read', ar: 'x', args: { limit: 3 } });
    expect(parseCommand('{"tool":"rm.rf","args":{}}', tools).error).toBeTruthy();
    expect(parseCommand('{"tool":null}', tools).error).toBeTruthy();
    expect(parseCommand('no json', tools).error).toBeTruthy();
    expect(parseCommand('{"tool":"user.ban","args":{"userId":"u1"}}', tools).tier).toBe('approval');
  });
  it('answers from the snapshot without any model', async () => {
    const { basicAnswer } = await import('../../../admin/public/offline-ai.js');
    const s = { at: Date.now(), cfg: {}, agents: [{ ar: 'المدير', st: 'idle' }], proposals: [{ title: 'حظر عضو', why: 'سبام' }], actions: [], use: { neurons: 5, budget: 3500, reads: 1, readBudget: 200000, queuedNoQuota: 0 }, providers: [] };
    expect(basicAnswer('إيه الاقتراحات المستنية؟', s)).toContain('حظر عضو');
    expect(basicAnswer('حالة الوكلاء', s)).toContain('المدير');
    expect(basicAnswer('أي حاجة', null)).toContain('مفيش بيانات');
  });
});
