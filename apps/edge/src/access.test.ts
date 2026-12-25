import { describe, expect, it } from 'vitest';

import { cairoTime, clampDurationMin, codeHash, codeJwtTtlSec, codeUsable, gkDailyLeft, gkProgress, looksLikeMetaReply, parseDurationMin, _testHandlers } from './access';
import { parseCfg } from './gate';
import { FakeDb, fakeCtx, fakeEnv } from './test-fake-db';
import { verifyJwt } from './util';

describe('access codes: durations', () => {
  it('parses every preset', () => {
    expect(parseDurationMin({ preset: '2m' })).toBe(2);
    expect(parseDurationMin({ preset: '15m' })).toBe(15);
    expect(parseDurationMin({ preset: '1h' })).toBe(60);
    expect(parseDurationMin({ preset: '4h' })).toBe(240);
    expect(parseDurationMin({ preset: '12h' })).toBe(720);
    expect(parseDurationMin({ preset: '1d' })).toBe(1440);
    expect(parseDurationMin({ preset: '1w' })).toBe(10080);
    expect(parseDurationMin({ preset: '1mo' })).toBe(43200);
  });
  it('parses custom minutes/hours/days/weeks/months and rejects bad input', () => {
    expect(parseDurationMin({ customValue: 45, customUnit: 'minutes' })).toBe(45);
    expect(parseDurationMin({ customValue: 3, customUnit: 'hours' })).toBe(180);
    expect(parseDurationMin({ customValue: 2, customUnit: 'days' })).toBe(2880);
    expect(parseDurationMin({ customValue: 2, customUnit: 'weeks' })).toBe(20160);
    expect(parseDurationMin({ customValue: 1, customUnit: 'months' })).toBe(43200);
    expect(parseDurationMin({ hours: 24 })).toBe(1440);
    expect(parseDurationMin({ hours: 0 })).toBeNull();
    expect(parseDurationMin({ customValue: 0 })).toBeNull();
    expect(parseDurationMin({ customValue: -5, customUnit: 'hours' })).toBeNull();
    expect(parseDurationMin({})).toBeNull();
    expect(parseDurationMin({ preset: 'nope' })).toBeNull();
  });
  it('clamps to 2 minutes .. 90 days', () => {
    expect(clampDurationMin(1)).toBe(2);
    expect(clampDurationMin(2)).toBe(2);
    expect(clampDurationMin(999999)).toBe(129600);
    expect(clampDurationMin(129600)).toBe(129600);
  });
});

describe('access codes: usability + JWT TTL', () => {
  const now = 1_700_000_000;
  const base = { revoked: 0, expires_at: now + 3600, max_uses: null as number | null, uses: 0 };
  it('usable only while live, unrevoked and under the cap', () => {
    expect(codeUsable(base, now)).toBe(true);
    expect(codeUsable({ ...base, revoked: 1 }, now)).toBe(false);
    expect(codeUsable({ ...base, expires_at: now }, now)).toBe(false);
    expect(codeUsable({ ...base, expires_at: now - 1 }, now)).toBe(false);
    expect(codeUsable({ ...base, max_uses: 3, uses: 3 }, now)).toBe(false);
    expect(codeUsable({ ...base, max_uses: 3, uses: 2 }, now)).toBe(true);
    expect(codeUsable({ ...base, max_uses: null, uses: 999 }, now)).toBe(true);
  });
  it('JWT lives until the code expires, capped at 30 days', () => {
    expect(codeJwtTtlSec(now + 120, now)).toBe(120);
    expect(codeJwtTtlSec(now + 90 * 24 * 3600, now)).toBe(30 * 24 * 3600);
    expect(codeJwtTtlSec(now, now)).toBe(1);
  });
});

describe('access codes: peppered hash', () => {
  it('is deterministic per secret+code and differs across secrets and codes', async () => {
    const a = await codeHash({ JWT_SECRET: 's1' }, 'SAFQA-ABCD-EFGH-IJKL');
    const b = await codeHash({ JWT_SECRET: 's1' }, 'SAFQA-ABCD-EFGH-IJKL');
    const c = await codeHash({ JWT_SECRET: 's2' }, 'SAFQA-ABCD-EFGH-IJKL');
    const d = await codeHash({ JWT_SECRET: 's1' }, 'SAFQA-WXYZ-EFGH-IJKL');
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).not.toBe(d);
    expect(a).toMatch(/^[A-Za-z0-9_-]+$/);
  });
  it('normalizes case and dashes before hashing', async () => {
    const a = await codeHash({ JWT_SECRET: 's1' }, 'SAFQA-ABCD-EFGH-IJKL');
    const b = await codeHash({ JWT_SECRET: 's1' }, ' safqa-abcd-efgh-ijkl ');
    expect(a).toBe(b);
  });
});

describe('gatekeeper: persuasion points (old gate, restored 2026-12-08)', () => {
  it('two points light up, capped at the wins needed', () => {
    expect(gkProgress(0, 2)).toBe(0);
    expect(gkProgress(1, 2)).toBe(1);
    expect(gkProgress(2, 2)).toBe(2);
    expect(gkProgress(5, 2)).toBe(2); // never more than the need
    expect(gkProgress(-1, 2)).toBe(0);
  });
  it('daily messages left: 8 a day, never negative', () => {
    expect(gkDailyLeft(0, 8)).toBe(8);
    expect(gkDailyLeft(1, 8)).toBe(7);
    expect(gkDailyLeft(7, 8)).toBe(1);
    expect(gkDailyLeft(8, 8)).toBe(0);
    expect(gkDailyLeft(12, 8)).toBe(0);
  });
  it('formats Cairo cooldown times', () => {
    // 2026-12-08 01:25 Cairo == 2026-12-07 23:25 UTC
    expect(cairoTime(Date.UTC(2026, 11, 7, 23, 25))).toBe('1:25 ص');
    expect(cairoTime(Date.UTC(2026, 11, 7, 12, 30))).toBe('2:30 م');
  });
  it('gatekeeper config: two wins to grant, 30-min session, no session cap', () => {
    expect(parseCfg({})).toMatchObject({ needWins: 2, dailyCap: 8, gkTtlMin: 30 });
    expect(parseCfg({})).not.toHaveProperty('gkAttempts');
    expect(parseCfg({})).not.toHaveProperty('gkCooldownMin');
    expect(parseCfg({ needWins: 9 }).needWins).toBe(5);
    expect(parseCfg({ gkTtlMin: 999 }).gkTtlMin).toBe(120);
  });
  it('rejects meta-reasoning leaks but keeps real Arabic replies', () => {
    // Real leak seen live 2026-12-08: the doorman echoed its own English reasoning.
    expect(looksLikeMetaReply('The user gave details. The verdict says "not convinced" so I should ask a harder question.')).toBe(true);
    expect(looksLikeMetaReply('Harder question: i7 + 16GB in 25k EGP is unrealistic')).toBe(true);
    expect(looksLikeMetaReply('المستخدم بيقول إنه بيدور على لابتوب لبنتها للجامعة بميزانية 25 ألف وعايز يقارن أسعار.')).toBe(true);
    expect(looksLikeMetaReply('الحكم "مش مقتنع" يعني لازم أسأل سؤال أصعب. لازم أرد بجملة لتلات جمل بالكتير، بالعربي المصري، من غير إنجليزي.')).toBe(true);
    expect(looksLikeMetaReply('مش مقتنع لسه. قولي بالتفصيل: بتدوّر على إيه بالظبط، وميزانيتك كام؟')).toBe(false);
    expect(looksLikeMetaReply('عايز أقارن سعر آيفون 15 بين أمازون ونون قبل ما أشتري الأسبوع ده')).toBe(false);
    expect(looksLikeMetaReply('اللابتوب اللي بدور عليه Lenovo IdeaPad بمعالج Ryzen 5 وسعره حوالي 30 ألف')).toBe(false);
  });
});

describe('guard v2: gatekeeper points + path lock (handler level, fake Workers AI judge)', () => {
  const FP = 'fnv0123456789abcdef';
  const IP = '203.0.113.7';
  const SECRET = 'test-secret-for-games-only';
  const run = (fn: (c: any) => Promise<unknown>, ctx: any): Promise<any> => fn(ctx) as Promise<any>;
  const choose = (env: any, path: string) => run(_testHandlers.choosePathHandler, fakeCtx(env, 'POST', '/api/v6/access/path', { fp: FP, path }));
  const MSG = 'بدوّر على لابتوب Lenovo IdeaPad بمعالج Ryzen 5 وذاكرة 16 جيجا وميزانية 30 ألف جنيه لابنتي في الجامعة.';
  // Fake Workers AI: odd calls are the judge verdict, even calls the spoken line.
  const fakeAI = (judgeScore: number) => {
    let calls = 0;
    return {
      run: async () => {
        calls += 1;
        return calls % 2 === 1
          ? { response: JSON.stringify({ score: judgeScore }) }
          : { response: 'مش مقتنع لسه، قولي تفاصيل أكتر عن اللي بتدوّر عليه وميزانيتك.' };
      },
    };
  };
  const gk = (env: any, content: string) => run(_testHandlers.gatekeeper, fakeCtx(env, 'POST', '/api/v6/access/gatekeeper', { fp: FP, messages: [{ role: 'user', content }] }));

  it('no path chosen → path_required; wrong path → path_locked (server-enforced)', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db, { AI: fakeAI(10) });
    const r1 = await gk(env, MSG);
    expect(r1.ok).toBe(false);
    expect(r1.code).toBe('path_required');
    await choose(env, 'games');
    const r2 = await gk(env, MSG);
    expect(r2.ok).toBe(false);
    expect(r2.code).toBe('path_locked');
  });

  it('a 10/10 message earns 4 points; five excellent messages grant a real session', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db, { AI: fakeAI(10) });
    await choose(env, 'guard');
    let r: any;
    for (let i = 0; i < 5; i++) {
      r = await gk(env, MSG);
      expect(r.ok).toBe(true);
    }
    expect(r.progress).toBe(20);
    expect(r.granted).toBe(true);
    const claims = await verifyJwt<{ typ?: string; sandbox?: number }>(r.token, SECRET);
    expect(claims?.typ).toBe('gate');
    expect(claims?.sandbox).toBeUndefined();
    // The grant spent the balance: the stored balance is 0 again.
    const { resolveIdentity } = await import('./identity');
    const ik = await (await import('./gate')).ipKey(env as never, new Request('https://edge.test/', { headers: { 'cf-connecting-ip': IP } }));
    expect((await resolveIdentity(env, FP, ik)).points).toBe(0);
  });

  it('a 7/10 message earns 1 point; below 7 earns 0', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db, { AI: fakeAI(7) });
    await choose(env, 'guard');
    const r = await gk(env, MSG);
    expect(r.score).toBe(7);
    expect(r.points).toBe(1);
    expect(r.progress).toBe(1);
    expect(r.granted).toBeUndefined();
  });

  it('the 8/day cap still applies (9th message capped)', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db, { AI: fakeAI(2) });
    await choose(env, 'guard');
    let r: any;
    for (let i = 0; i < 9; i++) r = await gk(env, MSG);
    expect(r.capped).toBe(true);
    expect(r.left).toBe(0);
  });

  it('a valid code from Omar bypasses the lock; a wrong code is just bad_code', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db);
    const now = Math.floor(Date.now() / 1000);
    const hash = await codeHash({ JWT_SECRET: SECRET }, 'SAFQA-TEST-CODE-1234');
    db.accessCodes.push({ id: 'ac-test-1', code_hash: hash, prefix: 'SAFQA-TEST', label: '', src: 'admin', expires_at: now + 3600, max_uses: null, uses: 0, revoked: 0, created_at: now, created_by: 'admin' });
    await choose(env, 'games');
    const ok = await run(_testHandlers.verifyCode, fakeCtx(env, 'POST', '/api/v6/access/verify', { code: 'SAFQA-TEST-CODE-1234', fp: FP }));
    expect(ok.ok).toBe(true);
    expect(ok.token).toBeTruthy();
    const claims = await verifyJwt<{ typ?: string }>(ok.token, SECRET);
    expect(claims?.typ).toBe('gate');
    await expect(run(_testHandlers.verifyCode, fakeCtx(env, 'POST', '/api/v6/access/verify', { code: 'SAFQA-WRONG-CODE-0000', fp: FP }))).rejects.toMatchObject({ code: 'bad_code', status: 400 });
  });

  it('an invalid code is always bad_code — never path_locked/path_required', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db);
    const bad = () => run(_testHandlers.verifyCode, fakeCtx(env, 'POST', '/api/v6/access/verify', { code: 'SAFQA-NOPE-NOPE-0000', fp: FP }));
    await expect(bad()).rejects.toMatchObject({ code: 'bad_code' }); // no path chosen yet
    await choose(env, 'guard');
    await expect(bad()).rejects.toMatchObject({ code: 'bad_code' }); // locked to guard
  });
});

describe('softened path lock (one switch per Cairo day)', () => {
  const FP = 'fnv0123456789abcdef';
  const run = (fn: (c: any) => Promise<unknown>, ctx: any): Promise<any> => fn(ctx) as Promise<any>;
  const choose = (env: any, path: string) => run(_testHandlers.choosePathHandler, fakeCtx(env, 'POST', '/api/v6/access/path', { fp: FP, path }));
  const harden = async (env: any) => {
    const { markPathUsed } = await import('./identity');
    const ik = await (await import('./gate')).ipKey(env as never, new Request('https://edge.test/', { headers: { 'cf-connecting-ip': '203.0.113.7' } }));
    await markPathUsed(env, FP, ik);
  };
  it('a hardened path can be switched once today; the second switch is refused with the reset time', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db);
    expect((await choose(env, 'games')).ok).toBe(true);
    await harden(env);
    const s1 = await choose(env, 'guard');
    expect(s1.ok).toBe(true);
    expect(s1.path).toBe('guard');
    expect(s1.switched).toBe(true);
    await harden(env);
    const s2 = await choose(env, 'code');
    expect(s2.ok).toBe(false);
    expect(s2.code).toBe('path_locked');
    expect(s2.path).toBe('guard');
    expect(s2.switchUsed).toBe(true);
    expect(s2.switchAt).toBeGreaterThan(Date.now());
  });
  it('re-choosing the same hardened path does not burn the daily switch', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db);
    await choose(env, 'games');
    await harden(env);
    const same = await choose(env, 'games');
    expect(same.code).toBe('path_locked');
    expect(same.switchUsed).toBeUndefined();
    expect((await choose(env, 'guard')).ok).toBe(true);
  });
});
