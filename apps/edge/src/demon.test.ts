// Demon engine — live generation (stubbed), bank fallback, hard caps.
import { describe, expect, it } from 'vitest';
import { DEMON_BANK, DEMON_LIVE_GLOBAL_DAY_CAP, DEMON_LIVE_IP_DAY_CAP, bankLine, cleanDemonLine, summonDemon } from './demon';
import { FakeDb, fakeEnv } from './test-fake-db';
import { cairoDay } from './util';

const BANNED = [/لعنة|حيوان|غبي|أحمق|كلب|حمار/i];

describe('demon bank (fallback lines)', () => {
  it('covers every scenario with ready lines', () => {
    const scenarios = ['wheel-tamper', 'riddle-fast', 'price-instant', 'injection', 'return-banned', 'honeypot'] as const;
    for (const s of scenarios) {
      expect(DEMON_BANK[s].length).toBeGreaterThanOrEqual(3);
      for (const line of DEMON_BANK[s]) {
        expect(line.length).toBeGreaterThan(10);
        for (const re of BANNED) expect(line).not.toMatch(re);
      }
    }
  });
  it('bankLine fills the exploiter number (no raw placeholder leaks)', () => {
    const seen = new Set(Array.from({ length: 60 }, () => bankLine('return-banned', { n: 47 })));
    expect([...seen].every((l) => !l.includes('{n}') && !l.includes('{c}'))).toBe(true);
    expect([...seen].some((l) => l.includes('47'))).toBe(true);
  });
});

describe('cleanDemonLine (live output guard)', () => {
  it('accepts a clean Arabic line', () => {
    expect(cleanDemonLine('بتغش في عجلة حظ؟ حتى الحظ نفسه بيستحي منك.')).toContain('بتغش');
  });
  it('rejects meta-leaks, English-only, too short and too long', () => {
    expect(cleanDemonLine('As an AI language model, I cannot mock you.')).toBeNull();
    expect(cleanDemonLine('verdict: cheating detected')).toBeNull();
    expect(cleanDemonLine('You are cheating')).toBeNull();
    expect(cleanDemonLine('قصير')).toBeNull();
    expect(cleanDemonLine('x'.repeat(300))).toBeNull();
    expect(cleanDemonLine('')).toBeNull();
    expect(cleanDemonLine(null)).toBeNull();
  });
  it('trims and strips quotes', () => {
    expect(cleanDemonLine('  "رجعت تاني؟ أنا كنت مستنيك."  ')).toBe('رجعت تاني؟ أنا كنت مستنيك.');
  });
});

describe('summonDemon caps', () => {
  const ip = 'iphash0123456789abcdef';
  const day = cairoDay();
  it('live generation counts against the 10/IP/day cap, then falls back to the bank', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db) as never;
    const gen = async () => 'سطر مولّد لحظيًا من الشيطان للاختبار فقط يا عبقري.';
    // Fill the IP counter to the cap via the rate table.
    db.rate.set(`demon:live:${day}:${ip}`, { count: DEMON_LIVE_IP_DAY_CAP, reset: Math.floor(Date.now() / 1000) + 86400 });
    const capped = await summonDemon(env, 'wheel-tamper', ip, { n: 1 }, gen);
    expect(capped.live).toBe(false);
    expect(DEMON_BANK['wheel-tamper']).toContain(capped.line);
  });
  it('live generation returns live:true and bumps both counters', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db) as never;
    const gen = async () => 'سطر مولّد لحظيًا من الشيطان للاختبار فقط يا عبقري.';
    const r = await summonDemon(env, 'honeypot', ip, { n: 3 }, gen);
    expect(r.live).toBe(true);
    expect(r.line).toContain('مولّد لحظيًا');
    expect(db.rate.get(`demon:live:${day}:${ip}`)?.count).toBe(1);
    expect(db.rate.get(`demon:live:${day}:global`)?.count).toBe(1);
  });
  it('global cap (50/day) also forces the bank', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db) as never;
    const gen = async () => 'سطر مولّد لحظيًا من الشيطان للاختبار فقط يا عبقري.';
    db.rate.set(`demon:live:${day}:global`, { count: DEMON_LIVE_GLOBAL_DAY_CAP, reset: Math.floor(Date.now() / 1000) + 86400 });
    const r = await summonDemon(env, 'injection', ip, { n: 1 }, gen);
    expect(r.live).toBe(false);
  });
  it('a failed generator falls back to the bank without counting', async () => {
    const db = new FakeDb();
    const env = fakeEnv(db) as never;
    const gen = async () => { throw new Error('deepseek down'); };
    const r = await summonDemon(env, 'riddle-fast', ip, { n: 1 }, gen);
    expect(r.live).toBe(false);
    expect(db.rate.get(`demon:live:${day}:${ip}`)).toBeUndefined();
  });
});
