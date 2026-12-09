import { describe, expect, it } from 'vitest';
import { decide, tsMode, verifyToken } from './turnstile';

const ok = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe('turnstile', () => {
  it('defaults to monitor', () => {
    expect(tsMode({} as never)).toBe('monitor');
    expect(tsMode({ TURNSTILE_MODE: 'enforce' } as never)).toBe('enforce');
    expect(tsMode({ TURNSTILE_MODE: 'weird' } as never)).toBe('monitor');
  });
  it('classifies tokens', async () => {
    expect((await verifyToken('s', '', null)).outcome).toBe('missing');
    expect((await verifyToken('s', 't', '1.2.3.4', 'gate', ok({ success: true, action: 'gate' }))).outcome).toBe('ok');
    expect((await verifyToken('s', 't', null, 'gate', ok({ success: true, action: 'appeal' }))).outcome).toBe('invalid');
    expect((await verifyToken('s', 't', null, undefined, ok({ success: false, 'error-codes': ['timeout-or-duplicate'] }))).codes).toEqual(['timeout-or-duplicate']);
    expect((await verifyToken('s', 't', null, undefined, ok({}, 500))).outcome).toBe('error');
    expect((await verifyToken(undefined, 't', null)).outcome).toBe('error');
  });
  it('only enforce blocks, and never on a siteverify outage', () => {
    expect(decide('monitor', 'missing')).toBe(true);
    expect(decide('enforce', 'missing')).toBe(false);
    expect(decide('enforce', 'invalid')).toBe(false);
    expect(decide('enforce', 'error')).toBe(true);
    expect(decide('enforce', 'ok')).toBe(true);
  });
});
