import { describe, expect, it } from 'vitest';

import { cairoTime, clampDurationMin, codeHash, codeJwtTtlSec, codeUsable, gkDailyLeft, gkProgress, looksLikeMetaReply, parseDurationMin } from './access';
import { parseCfg } from './gate';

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
