// Reveal endpoint (POST /api/v2/hub/connections/:id/reveal) — owner-only key reveal.
// Uses a FAKE key only; the real stored key is never touched here.
import { beforeEach, describe, expect, it } from 'vitest';
import { registerConnections } from './connections-api';
import { _resetConnState, buildConn, writeDoc } from './connections';
import { _resetLocalLimits } from './security/ratelimit';
import { b64url, fail } from './util';

const ring = `k1:${b64url(crypto.getRandomValues(new Uint8Array(32)))}`;
const SECRET = 'sk-test-FAKE-KEY-000011112222';

function fakeEnv() {
  const kv = new Map<string, string>();
  const audits: unknown[][] = [];
  const stmt = (sql: string, args: unknown[] = []) => ({
    bind: (...a: unknown[]) => stmt(sql, a),
    async first() { if (sql.startsWith('SELECT 1 FROM kstate')) return { 1: 1 }; if (sql.startsWith('SELECT value FROM kstate')) return kv.has(args[0] as string) ? { value: kv.get(args[0] as string) } : null; return null; },
    async run() { if (sql.startsWith('INSERT INTO kstate')) kv.set(args[0] as string, args[1] as string); if (sql.startsWith('INSERT INTO admin_audit')) audits.push(args); return { meta: { changes: 1 } }; },
  });
  return { env: { DB: { prepare: (s: string) => stmt(s), batch: async () => [] }, FIELD_KEYS: ring } as never, kv, audits };
}

type Handler = (c: never) => unknown;
function revealHandler(needAdmin: (c: never) => Promise<string>): Handler {
  const map = new Map<string, Handler>();
  registerConnections((m, p, h) => map.set(`${m} ${p}`, h as Handler), { needAdmin, body: async () => ({}) });
  return map.get('POST /api/v2/hub/connections/:id/reveal')!;
}
const ctx = (env: never, id: string) => ({ env, p: [id], req: new Request('http://x/'), url: new URL('http://x/'), exec: {} }) as never;

beforeEach(() => { _resetConnState(); _resetLocalLimits(); });

describe('connection key reveal', () => {
  it('rejects unauthenticated callers with 401', async () => {
    const { env } = fakeEnv();
    const h = revealHandler(async () => fail(401, 'unauthorized', 'سجّل دخول الأول'));
    await expect(h(ctx(env, 'cn_x'))).rejects.toMatchObject({ status: 401 });
  });
  it('rejects non-admin callers with 403', async () => {
    const { env } = fakeEnv();
    const h = revealHandler(async () => fail(403, 'forbidden', 'للإدارة بس'));
    await expect(h(ctx(env, 'cn_x'))).rejects.toMatchObject({ status: 403 });
  });
  it('decrypts the stored key for the owner, no-store, and audits without the value', async () => {
    const { env, audits } = fakeEnv();
    const c = await buildConn(env, null, { provider: 'groq', apiKey: SECRET, enabled: true, purposes: ['ai'] });
    await writeDoc(env, { v: 1, kill: false, wai: true, items: [c] });
    const h = revealHandler(async () => 'owner@example.com');
    const res = (await h(ctx(env, c.id))) as Response;
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('no-store');
    const body = (await res.json()) as { ok: boolean; key: string };
    expect(body).toMatchObject({ ok: true, key: SECRET });
    expect(audits).toHaveLength(1);
    expect(audits[0]![1]).toBe('connection.reveal');
    expect(JSON.stringify(audits)).not.toContain(SECRET);
  });
  it('404 for an unknown connection and 400 when there is no key', async () => {
    const { env } = fakeEnv();
    const nt = await buildConn(env, null, { provider: 'ntfy', target: 'safqa-owner-topic', purposes: ['notify'] });
    await writeDoc(env, { v: 1, kill: false, wai: true, items: [nt] });
    const h = revealHandler(async () => 'owner@example.com');
    await expect(h(ctx(env, 'cn_missing'))).rejects.toMatchObject({ status: 404 });
    await expect(h(ctx(env, nt.id))).rejects.toMatchObject({ status: 400, code: 'no_key' });
  });
  it('rate-limits reveals (RL_OTP bucket: 5/min)', async () => {
    const { env } = fakeEnv();
    const c = await buildConn(env, null, { provider: 'groq', apiKey: SECRET, enabled: true, purposes: ['ai'] });
    await writeDoc(env, { v: 1, kill: false, wai: true, items: [c] });
    const h = revealHandler(async () => 'owner@example.com');
    for (let i = 0; i < 5; i++) expect(((await h(ctx(env, c.id))) as Response).status).toBe(200);
    await expect(h(ctx(env, c.id))).rejects.toMatchObject({ status: 429 });
  });
});
