import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('./auth-tokens', () => ({ EDGE_URL: 'https://safqa-api.safqaeg.workers.dev' }));
import { auditLocalGateState } from './integrity';

function makeJwt(payload: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.fakesig`;
}

describe('lib/integrity auditLocalGateState', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    (globalThis as unknown as { localStorage: Storage }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
      clear: () => store.clear(),
      key: () => null,
      length: 0,
    };
  });

  it('purges malformed or expired gate tokens and forged temp sessions', () => {
    const now = 1_700_000_000_000;
    store.set('safqa.gate.v1', 'not-a-jwt');
    store.set('safqa.gate.session', JSON.stringify({ exp: now + 99999999, via: 'code' }));
    const res = auditLocalGateState(now);
    expect(res.tamperPurged).toContain('safqa.gate.v1');
    expect(res.tamperPurged).toContain('safqa.gate.session');
    expect(store.get('safqa.gate.v1')).toBeUndefined();
    expect(store.get('safqa.gate.session')).toBeUndefined();
  });

  it('purges a temp session extended past the signed gate token expiry', () => {
    const now = 1_700_000_000_000;
    const expSec = Math.floor((now + 3600_000) / 1000);
    store.set('safqa.gate.v1', makeJwt({ typ: 'gate', iat: Math.floor(now / 1000), exp: expSec }));
    store.set('safqa.gate.session', JSON.stringify({ exp: now + 10 * 3600_000, via: 'code' }));
    const res = auditLocalGateState(now);
    expect(res.tamperPurged).toEqual(['safqa.gate.session']);
    expect(store.get('safqa.gate.v1')).toBeDefined();
  });

  it('keeps clean valid gate state untouched', () => {
    const now = 1_700_000_000_000;
    const expSec = Math.floor((now + 3600_000) / 1000);
    store.set('safqa.gate.v1', makeJwt({ typ: 'gate', iat: Math.floor(now / 1000), exp: expSec }));
    store.set('safqa.gate.session', JSON.stringify({ exp: expSec * 1000, via: 'fast' }));
    const res = auditLocalGateState(now);
    expect(res.tamperPurged).toEqual([]);
    expect(res.recoveredKeys).toEqual([]);
  });
});
