import { describe, expect, it } from 'vitest';
import { baseUrlOk, chain, freshUsage, type ProviderCfg } from './providers';
import { AGENTS } from './agents';
import { TOOLS } from './tools';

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
    expect(AGENTS.filter((a) => a.reportsTo === 'owner').map((a) => a.id)).toEqual(['mudir']);
  });
});

import { handleMcp, mcpToolList } from './mcp';
import { d1Quota } from './engine';
describe('mcp server', () => {
  it('read-only tokens never see auto (write) tools; approval tools are flagged', () => {
    const ro = mcpToolList(['read']);
    expect(ro.some((t) => t.annotations.readOnlyHint === false && !t.description.includes('APPROVAL'))).toBe(false);
    expect(ro.find((t) => t.name === 'user_ban')?.description).toContain('APPROVAL REQUIRED');
    expect(mcpToolList(['read', 'auto']).length).toBeGreaterThan(ro.length);
    expect(ro.every((t) => /^[a-z_]+$/.test(t.name) && t.inputSchema.type === 'object')).toBe(true);
  });
  it('rejects calls without a Safqa MCP token', async () => {
    const r = await handleMcp(new Request('https://x/mcp', { method: 'POST', body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' }), {} as never);
    expect(r.status).toBe(401);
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
    expect(use.prov.h!.openUntil).toBeGreaterThan(Date.now());
  });
  it('honours Retry-After on 429', () => {
    const u: import('./providers').ProvUse = { req: 0, ok: 0, fail: 0, neurons: 0, tokens: 0 };
    noteFail(u, 30);
    expect(u.openUntil! - Date.now()).toBeGreaterThan(25_000);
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
