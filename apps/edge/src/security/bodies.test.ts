import { describe, expect, it } from 'vitest';
import { screenRequest, screenText, structureIssue } from './bodies';

describe('structureIssue', () => {
  it('accepts normal bodies and rejects pollution / depth / size', () => {
    expect(structureIssue({ a: [1, { b: 'x' }] })).toBeNull();
    expect(structureIssue(JSON.parse('{"__proto__":{"admin":true}}'))).toBe(
      'forbidden_key',
    );
    expect(structureIssue({ a: { constructor: { prototype: 1 } } })).toBe(
      'forbidden_key',
    );
    let deep: unknown = 1;
    for (let i = 0; i < 20; i++) deep = [deep];
    expect(structureIssue(deep)).toBe('too_deep');
    expect(structureIssue(Array.from({ length: 25_000 }, () => 0))).toBe(
      'too_many_values',
    );
  });
});

describe('screenText', () => {
  it('passes empty, valid and unknown-key bodies (old clients keep working)', () => {
    expect(screenText('/api/anything', '').ok).toBe(true);
    expect(
      screenText(
        '/api/auth/login',
        '{"email":"a@b.c","password":"x","hp":"","extra":1}',
      ).ok,
    ).toBe(true);
    expect(
      screenText(
        '/api/v6/access/gatekeeper',
        JSON.stringify({
          messages: [{ role: 'user', content: 'ازيك' }],
          cf: 'tok',
          fp: 'f',
        }),
      ).ok,
    ).toBe(true);
    expect(screenText('/api/v5/vote', '{"id":123,"v":1}').ok).toBe(true);
  });
  it('rejects wrong types, oversize fields, scalars and bad JSON', () => {
    const a = screenText(
      '/api/auth/login',
      '{"email":{"$ne":null},"password":"x"}',
    );
    expect(a.ok).toBe(false);
    expect(!a.ok && a.issue).toMatch(/^email/);
    expect(
      screenText(
        '/api/v6/access/gatekeeper',
        JSON.stringify({ messages: [{ role: 'root', content: 'x' }] }),
      ).ok,
    ).toBe(false);
    expect(
      screenText(
        '/api/v6/access/appeal',
        JSON.stringify({ message: 'x'.repeat(5000) }),
      ).ok,
    ).toBe(false);
    expect(screenText('/api/x', '42')).toMatchObject({
      ok: false,
      code: 'invalid_body',
    });
    expect(screenText('/api/x', '{bad')).toMatchObject({
      ok: false,
      code: 'invalid_json',
    });
  });
  it('ignores non-JSON text/plain bodies', () => {
    expect(screenText('/api/x', 'hello', true).ok).toBe(true);
    expect(screenText('/api/x', '{"__proto__":1}', true).ok).toBe(false);
  });
});

describe('screenRequest', () => {
  const mk = (body: string, ct = 'application/json', method = 'POST') =>
    new Request('https://x/api/auth/login', {
      method,
      body,
      headers: { 'content-type': ct },
    });
  it('leaves the original body readable for the handler', async () => {
    const r = await screenRequest(
      mk('{"email":"a@b.c","password":"p"}'),
      '/api/auth/login',
    );
    expect(r.fail).toBeUndefined();
    expect(await r.req.json()).toEqual({ email: 'a@b.c', password: 'p' });
  });
  it('flags bad bodies and skips binary / webhooks', async () => {
    expect(
      (await screenRequest(mk('{"email":5}'), '/api/auth/login')).fail?.code,
    ).toBe('invalid_body');
    expect(
      (
        await screenRequest(
          mk('\u0000\u0001', 'application/octet-stream'),
          '/api/x',
        )
      ).fail,
    ).toBeUndefined();
    expect(
      (await screenRequest(mk('{"__proto__":1}'), '/api/v2/telegram/webhook'))
        .fail,
    ).toBeUndefined();
  });
});

describe('bulk routes', () => {
  it('allow large bodies but still refuse pollution keys', () => {
    const big = JSON.stringify({
      items: Array.from({ length: 30_000 }, (_, i) => i),
    });
    expect(screenText('/api/v5/hunter/batch', big).ok).toBe(true);
    expect(screenText('/api/v5/feedback', big).ok).toBe(false);
    expect(
      screenText('/api/v2/admin/snapshot', '{"a":{"__proto__":{}}}').ok,
    ).toBe(false);
  });
});
