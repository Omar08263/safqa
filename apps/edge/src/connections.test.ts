import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { _resetConnState, buildConn, callConn, capReached, chatViaConnections, cleanHeaders, cleanPaths, connUrl, flushUsage, completionText, isDeepseekConn, isNumesFreeDeepseekConn, maskKey, notifyViaConnections, pathAllowed, providerById, publicConn, readDoc, rpmAllow, testConn, usageOf, writeDoc, type Conn } from './connections';
import { open } from './security/crypto';
import { b64url } from './util';

const ring = `k1:${b64url(crypto.getRandomValues(new Uint8Array(32)))}`;
function fakeEnv() {
  const kv = new Map<string, string>();
  const stmt = (sql: string, args: unknown[] = []) => ({
    bind: (...a: unknown[]) => stmt(sql, a),
    async first() { if (sql.startsWith('SELECT 1 FROM kstate')) return { 1: 1 }; if (sql.startsWith('SELECT value FROM kstate')) return kv.has(args[0] as string) ? { value: kv.get(args[0] as string) } : null; return null; },
    async run() { if (sql.startsWith('INSERT INTO kstate')) kv.set(args[0] as string, args[1] as string); return { meta: { changes: 1 } }; },
  });
  return { env: { DB: { prepare: (s: string) => stmt(s), batch: async () => [] }, FIELD_KEYS: ring } as never, kv };
}
const SECRET = 'sk-test-ABCDEF1234567890';
const mk = async (env: never, over: Record<string, unknown> = {}): Promise<Conn> => buildConn(env, null, { provider: 'groq', apiKey: SECRET, enabled: true, purposes: ['ai'], ...over });

beforeEach(() => _resetConnState());
afterEach(() => vi.unstubAllGlobals());

describe('masking + encryption', () => {
  it('masks to last 4 and never more', () => {
    expect(maskKey(SECRET)).toBe('••••7890');
    expect(maskKey('short')).toBe('••••');
    expect(maskKey('')).toBe('');
  });
  it('seals the key (and header values), binds to the connection id, and the public view never has them', async () => {
    const { env } = fakeEnv();
    const c = await mk(env, { headers: { 'X-Org': 'org-secret-value-123' } });
    expect(c.keySealed!.startsWith('enc:v1:')).toBe(true);
    expect(c.keySealed).not.toContain(SECRET);
    expect(await open(ring, `conn:${c.id}`, c.keySealed!)).toBe(SECRET);
    await expect(open(ring, 'conn:cn_other', c.keySealed!)).rejects.toThrow(); // can't be moved to another connection
    const pub = JSON.stringify(publicConn(c));
    expect(pub).not.toContain(SECRET);
    expect(pub).not.toContain('org-secret-value-123');
    expect(pub).not.toContain('keySealed');
    expect(publicConn(c).keyMask).toBe('••••7890');
    expect(c.headerNames).toEqual(['x-org']);
  });
  it('refuses to store a key when encryption is not configured', async () => {
    await expect(buildConn({ DB: {} } as never, null, { provider: 'groq', apiKey: SECRET })).rejects.toMatchObject({ code: 'no_field_keys' });
  });
  it('keeps the stored key when updating without apiKey, replaces it when given, keeps masked headers', async () => {
    const { env } = fakeEnv();
    const c = await mk(env, { headers: { 'X-Org': 'v1-secret' } });
    const u = await buildConn(env, c, { priority: 5, headers: { 'X-Org': '••••' } });
    expect(u.keySealed).toBe(c.keySealed);
    expect(await open(ring, `connh:${c.id}`, u.headersSealed!)).toContain('v1-secret');
    const k = await buildConn(env, c, { apiKey: 'sk-NEW-KEY-0000-9999' });
    expect(k.keyLast4).toBe('9999');
  });
  it('validates key characters', async () => {
    const { env } = fakeEnv();
    await expect(mk(env, { apiKey: 'has space in it 12345' })).rejects.toMatchObject({ code: 'bad_key' });
    await expect(mk(env, { apiKey: '' })).rejects.toMatchObject({ code: 'needs_key' });
  });
});

describe('SSRF guard on connection URLs', () => {
  it('accepts normal https endpoints and normalises them', () => {
    expect(connUrl('https://api.example.com/v1/')).toBe('https://api.example.com/v1');
    expect(connUrl('https://API.Example.com:443/x')).toBe('https://api.example.com/x');
  });

  it('allows the official DeepSeek and typical OpenAI-compatible https hosts', () => {
    expect(connUrl('https://api.deepseek.com/chat/completions')).toBe('https://api.deepseek.com/chat/completions');
    expect(connUrl('https://api.deepseek.com/')).toBe('https://api.deepseek.com');
    expect(connUrl('https://api.numes.ai/api/v1')).toBe('https://api.numes.ai/api/v1');
  });

  it.each([
    'http://api.example.com', 'https://127.0.0.1/x', 'https://169.254.169.254/latest', 'https://[::1]/', 'https://localhost/', 'https://metadata.google.internal/',
    'https://10.0.0.1/', 'https://2130706433/', 'https://0x7f000001/', 'https://a.b.internal/', 'https://x.nip.io/', 'https://127.0.0.1.sslip.io/', 'https://api.example.com:8443/',
    'https://user:pw@api.example.com/', 'https://api.example.com/?key=1', 'https://safqa-api.safqaeg.workers.dev/', 'https://evil.workers.dev/', 'https://safqaeg.pages.dev/', 'ftp://x.com/', 'file:///etc/passwd', 'not a url', 'https://printer/',
  ])('blocks %s', (u) => expect(connUrl(u)).toBeNull());
  it('key-only mode ignores any supplied URL; custom mode rejects unsafe ones', async () => {
    const { env } = fakeEnv();
    expect((await mk(env, { mode: 'key', baseUrl: 'https://evil.example.com' })).baseUrl).toBe('https://api.groq.com/openai/v1');
    await expect(mk(env, { provider: 'rest', mode: 'key_url', baseUrl: 'https://169.254.169.254/', purposes: ['prices'] })).rejects.toMatchObject({ code: 'bad_url' });
    await expect(mk(env, { provider: 'rest', mode: 'key', purposes: ['prices'] })).rejects.toMatchObject({ code: 'needs_url' });
    expect((await mk(env, { provider: 'rest', mode: 'key_url', baseUrl: 'https://feed.shop.eg/api/', purposes: ['prices'] })).baseUrl).toBe('https://feed.shop.eg/api');
  });
  it('rejects dangerous headers and paths', () => {
    expect(() => cleanHeaders({ Host: 'x' })).toThrow();
    expect(() => cleanHeaders({ 'X-A': 'a\r\nInjected: 1' })).toThrow();
    expect(() => cleanHeaders({ Authorization: 'x' })).toThrow();
    expect(() => cleanPaths(['/ok', '/../etc'])).toThrow();
    expect(() => cleanPaths(['no-slash'])).toThrow();
    expect(cleanPaths(['/v1/chat', '/v1/chat'])).toEqual(['/v1/chat']);
    expect(pathAllowed(['/v1/chat'], '/v1/chat/completions')).toBe(true);
    expect(pathAllowed(['/v1/chat'], '/v1/chatter')).toBe(false);
    expect(pathAllowed([], '/anything')).toBe(true);
  });
});

describe('caps and rate limits', () => {
  it('daily cap', () => { expect(capReached(0, 99999)).toBe(false); expect(capReached(5, 4)).toBe(false); expect(capReached(5, 5)).toBe(true); });
  it('per-minute sliding window', () => {
    const t = 1_000_000;
    expect([1, 2, 3].map(() => rpmAllow('a', 3, t))).toEqual([true, true, true]);
    expect(rpmAllow('a', 3, t + 10)).toBe(false);
    expect(rpmAllow('a', 3, t + 60_001)).toBe(true);
    expect(rpmAllow('b', 0, t)).toBe(true);
  });
});

describe('calling a connection', () => {
  const okFetch = () => vi.fn(async (_u: string, init: RequestInit) => new Response(JSON.stringify({ ok: true, echo: (init.headers as Record<string, string>).authorization ?? '' }), { status: 200 }));

  it('sends the decrypted key as Bearer, never follows redirects, redacts reflected keys', async () => {
    const { env } = fakeEnv();
    const c = await mk(env);
    await writeDoc(env, { v: 1, kill: false, wai: true, items: [c] });
    const f = okFetch(); vi.stubGlobal('fetch', f);
    const r = await callConn(env, c, { path: '/models' });
    expect(r.ok).toBe(true);
    expect(f.mock.calls[0]![0]).toBe('https://api.groq.com/openai/v1/models');
    expect((f.mock.calls[0]![1] as RequestInit).redirect).toBe('manual');
    expect(((f.mock.calls[0]![1] as RequestInit).headers as Record<string, string>).authorization).toBe(`Bearer ${SECRET}`);
    expect(r.text).not.toContain(SECRET); // reflected Authorization header was redacted
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 302, headers: { location: 'https://evil.example/' } })));
    const r2 = await callConn(env, c, { path: '/models' });
    expect(r2.ok).toBe(false);
    expect(r2.error).toMatch(/بيحوّل/);
  });
  it('supports header / query / path (telegram) auth styles', async () => {
    const { env } = fakeEnv();
    const g = await mk(env, { provider: 'gemini' });
    const tg = await mk(env, { provider: 'telegram', purposes: ['notify'], target: '123456789' });
    const q = await mk(env, { provider: 'feed', mode: 'key_url', baseUrl: 'https://feed.shop.eg/x', purposes: ['prices'], authStyle: 'query', authName: 'apikey' });
    await writeDoc(env, { v: 1, kill: false, wai: true, items: [g, tg, q] });
    const f = okFetch(); vi.stubGlobal('fetch', f);
    await callConn(env, g, { path: '/models' });
    await callConn(env, tg, { path: '/getMe' });
    await callConn(env, q, { path: '/items' });
    expect((f.mock.calls[0]![1] as RequestInit).headers).toMatchObject({ 'x-goog-api-key': SECRET });
    expect(f.mock.calls[1]![0]).toBe(`https://api.telegram.org/bot${SECRET}/getMe`);
    expect(f.mock.calls[2]![0]).toBe(`https://feed.shop.eg/x/items?apikey=${SECRET}`);
  });
  it('enforces enabled, kill switch, allowed paths, daily cap and rpm', async () => {
    const { env } = fakeEnv();
    const c = await mk(env, { dailyCap: 2, rpm: 100, allowedPaths: ['/chat'] });
    await writeDoc(env, { v: 1, kill: false, wai: true, items: [c] });
    vi.stubGlobal('fetch', okFetch());
    expect((await callConn(env, { ...c, enabled: false }, { path: '/chat/x' })).blocked).toBe('disabled');
    expect((await callConn(env, c, { path: '/other' })).blocked).toBe('path');
    expect((await callConn(env, c, { path: '/chat/../x' })).blocked).toBe('path');
    expect((await callConn(env, c, { path: '/chat/1' })).ok).toBe(true);
    expect((await callConn(env, c, { path: '/chat/2' })).ok).toBe(true);
    expect((await callConn(env, c, { path: '/chat/3' })).blocked).toBe('cap');
    expect(usageOf(c.id).calls).toBe(2);
    const c2 = { ...(await mk(env, { rpm: 1 })), dailyCap: 0 };
    await writeDoc(env, { v: 1, kill: false, wai: true, items: [c2] });
    expect((await callConn(env, c2, { path: '/a' })).ok).toBe(true);
    expect((await callConn(env, c2, { path: '/a' })).blocked).toBe('rate');
    await writeDoc(env, { v: 1, kill: true, wai: true, items: [c2] });
    expect((await callConn(env, c2, { path: '/a' })).blocked).toBe('kill');
  });
  it('counts errors and flushes counters only when something changed', async () => {
    const { env, kv } = fakeEnv();
    const c = await mk(env, { rpm: 0 });
    await writeDoc(env, { v: 1, kill: false, wai: true, items: [c] });
    const before = kv.get('conn:use');
    await flushUsage(env, true);
    expect(kv.get('conn:use')).toBe(before); // nothing to write → no write
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 500 })));
    await callConn(env, c, { path: '/x' });
    expect(usageOf(c.id)).toMatchObject({ calls: 1, errors: 1, lastStatus: 500 });
    await new Promise((r) => setTimeout(r, 5)); // the call's own background flush
    await flushUsage(env, true);
    expect(JSON.parse(kv.get('conn:use')!).c[c.id]).toMatchObject({ calls: 1, errors: 1 });
  });
  it('test button reports latency/status; 401 is reported as a rejected key', async () => {
    const { env } = fakeEnv();
    const c = await mk(env);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })));
    const r = await testConn(env, c);
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/رفض المفتاح/);
    vi.stubGlobal('fetch', okFetch());
    const r2 = await testConn(env, { ...c, enabled: false });
    expect(r2).toMatchObject({ ok: true, status: 200 });
    expect(typeof r2.ms).toBe('number');
  });
});

describe('wiring', () => {
  it('chatViaConnections tries enabled AI connections by priority and falls through on failure', async () => {
    const { env } = fakeEnv();
    const a = await mk(env, { name: 'A', priority: 10, model: 'm-a', rpm: 0 });
    const b = await mk(env, { name: 'B', priority: 20, provider: 'openai', model: 'm-b', rpm: 0 });
    const off = await mk(env, { name: 'off', priority: 1, enabled: false, model: 'm-off' });
    await writeDoc(env, { v: 1, kill: false, wai: true, items: [b, off, a] });
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (u: string) => { calls.push(u); return u.includes('groq') ? new Response('x', { status: 500 }) : new Response(JSON.stringify({ choices: [{ message: { content: ' مرحبا ' } }] }), { status: 200 }); }));
    const r = await chatViaConnections(env, 'agent', [{ role: 'user', content: 'hi' }], 50, 0.5);
    expect(r).toEqual({ text: 'مرحبا', model: 'openai:m-b' });
    expect(calls[0]).toContain('api.groq.com'); // priority 10 first
    expect(calls[1]).toContain('api.openai.com');
    await writeDoc(env, { v: 1, kill: true, wai: true, items: [a, b] });
    expect(await chatViaConnections(env, 'agent', [{ role: 'user', content: 'hi' }], 50, 0.5)).toBeNull();
  });
  it('respects the "where used" filter', async () => {
    const { env } = fakeEnv();
    const a = await mk(env, { model: 'm', uses: ['hub'], rpm: 0 });
    await writeDoc(env, { v: 1, kill: false, wai: true, items: [a] });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }))));
    expect(await chatViaConnections(env, 'agent', [{ role: 'user', content: 'x' }], 10, 0)).toBeNull();
    expect((await chatViaConnections(env, 'ops', [{ role: 'user', content: 'x' }], 10, 0))?.text).toBe('ok');
  });
  it('notifyViaConnections sends Telegram + ntfy from connections', async () => {
    const { env } = fakeEnv();
    const tg = await mk(env, { provider: 'telegram', purposes: ['notify'], target: '123456789', rpm: 0 });
    const nt = await mk(env, { provider: 'ntfy', purposes: ['notify'], apiKey: '', target: 'safqa-owner-topic', rpm: 0 });
    await writeDoc(env, { v: 1, kill: false, wai: true, items: [tg, nt] });
    const f = vi.fn(async () => new Response('{}', { status: 200 })); vi.stubGlobal('fetch', f);
    expect(await notifyViaConnections(env, '🔔 <b>عنوان</b>\nتفاصيل')).toBe(2);
    const urls = f.mock.calls.map((x) => (x as unknown as [string])[0]);
    expect(urls.some((u) => u.includes('/sendMessage'))).toBe(true);
    expect(urls.some((u) => u === 'https://ntfy.sh/')).toBe(true);
  });
  it('a failed D1 read never looks like an empty config (strict) and keeps the last good copy (runtime)', async () => {
    const { env, kv } = fakeEnv();
    const c = await mk(env);
    await writeDoc(env, { v: 1, kill: true, wai: true, items: [c] });
    const broken = { DB: { prepare: () => { throw new Error("exceeded D1's free tier daily row read limit"); } }, FIELD_KEYS: ring } as never;
    await expect(readDoc(broken, true, true)).rejects.toMatchObject({ code: 'read_cap', status: 503 });
    const stale = await readDoc(broken, true, false); // runtime: serves the cached doc, kill switch still on
    expect(stale.kill).toBe(true);
    expect(stale.items).toHaveLength(1);
    expect(kv.get('conn:v1')).toContain(c.id);
  });
  it('no connections → helpers are inert', async () => {
    const { env } = fakeEnv();
    expect((await readDoc(env, true)).items).toEqual([]);
    expect(await notifyViaConnections(env, 'x')).toBe(0);
    expect(await chatViaConnections(env, 'agent', [], 1, 0)).toBeNull();
  });
});

describe('DeepSeek connection match', () => {
  it('registers the official provider and matches by name or host', () => {
    const p = providerById('deepseek');
    expect(p?.base).toBe('https://api.deepseek.com');
    expect(p?.model).toBe('deepseek-chat');
    expect(p?.aiKind).toBe('openai');
    expect(isDeepseekConn({ provider: 'deepseek', name: 'x', baseUrl: 'https://api.deepseek.com' })).toBe(true);
    expect(isDeepseekConn({ provider: 'openai_compat', name: 'Deepseek', baseUrl: 'https://api.numes.ai/api/v1' })).toBe(true);
    expect(isDeepseekConn({ provider: 'openai_compat', name: 'other', baseUrl: 'https://api.deepseek.com/v1' })).toBe(true);
    expect(isDeepseekConn({ provider: 'groq', name: 'fast', baseUrl: 'https://api.groq.com/openai/v1' })).toBe(false);
  });
  it('requires the Numes host, a :free model, and explicit agent/AI scope for the room', () => {
    const conn = { provider: 'openai_compat', name: 'Deepseek', baseUrl: 'https://api.numes.ai/api/v1', model: 'deepseek/deepseek-v4.1-flash:free', uses: ['agents'], purposes: ['ai'] } as const;
    expect(isNumesFreeDeepseekConn(conn)).toBe(true);
    expect(isNumesFreeDeepseekConn({ ...conn, model: 'deepseek/deepseek-v4.1-flash' })).toBe(false);
    expect(isNumesFreeDeepseekConn({ ...conn, baseUrl: 'https://api.deepseek.com/v1' })).toBe(false);
    expect(isNumesFreeDeepseekConn({ ...conn, uses: ['hub'] })).toBe(false);
  });
});

describe('completionText', () => {
  it('reads OpenAI, array-content, and wrapped data shapes', () => {
    expect(completionText({ choices: [{ message: { content: '  hi  ' } }] })).toBe('hi');
    expect(completionText({ choices: [{ message: { content: [{ type: 'text', text: 'ahlan' }] } }] })).toBe('ahlan');
    expect(completionText({ data: { choices: [{ message: { content: 'ok' } }] } })).toBe('ok');
    expect(completionText({ output_text: 'yo' })).toBe('yo');
    expect(completionText(null, '{"choices":[{"message":{"content":"from-raw"}}]}')).toBe('from-raw');
  });
});
