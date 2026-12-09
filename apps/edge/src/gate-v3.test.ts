import { describe, expect, it } from 'vitest';
import { V3_DEFAULTS, fastDecision, maskEmail, normEmail, parseV3Cfg, riskScore, sessionEndsAt, snapSession, tsAdvice, type Signals } from './gate-v3';

const human: Signals = { restricted: false, violations: 0, ts: 'ok', fpOk: true, ua: 'Mozilla/5.0 (Linux; Android 14) Chrome/131 Mobile', acceptLang: true, attemptsToday: 1, hostingAsn: false };

describe('gate v3 risk', () => {
  it('a normal phone with Turnstile ok passes on every level', () => {
    expect(riskScore(human)).toBe(0);
    for (const l of ['relaxed', 'normal', 'strict'] as const) expect(fastDecision(l, human).pass).toBe(true);
  });
  it('a restricted visitor never passes', () => {
    expect(fastDecision('relaxed', { ...human, restricted: true })).toEqual({ pass: false, risk: 100 });
  });
  it('automation user agents and invalid Turnstile tokens get a challenge', () => {
    expect(fastDecision('normal', { ...human, ts: 'missing', ua: 'python-requests/2.31' }).pass).toBe(false);
    expect(fastDecision('relaxed', { ...human, ts: 'invalid' }).pass).toBe(false);
  });
  it('missing Turnstile alone is fine on normal, not on strict', () => {
    const s = { ...human, ts: 'missing' as const };
    expect(fastDecision('normal', s).pass).toBe(true);
    expect(fastDecision('strict', s).pass).toBe(false);
  });
  it('a Cloudflare outage (error) does not punish people', () => {
    expect(fastDecision('strict', { ...human, ts: 'error' }).pass).toBe(true);
  });
  it('repeat hammering and data-centre IPs add risk', () => {
    expect(riskScore({ ...human, ts: 'missing', attemptsToday: 25 })).toBeGreaterThanOrEqual(80);
    expect(fastDecision('normal', { ...human, ts: 'missing', hostingAsn: true }).pass).toBe(false);
  });
});

describe('gate v3 config', () => {
  it('falls back to defaults and clamps', () => {
    expect(parseV3Cfg(null)).toEqual(V3_DEFAULTS);
    const c = parseV3Cfg({ level: 'evil', sessionHours: 9999, memberQuota: -3, tsMode: 'enforce', waitlist: false });
    expect(c.level).toBe('normal');
    expect(c.sessionHours).toBe(168);
    expect(c.memberQuota).toBe(0);
    expect(c.tsMode).toBe('enforce');
    expect(c.waitlist).toBe(false);
  });
});

describe('gate v3 waitlist helpers', () => {
  it('validates and masks emails', () => {
    expect(normEmail('  Omar@Example.COM ')).toBe('omar@example.com');
    expect(normEmail('nope')).toBeNull();
    expect(maskEmail('omar@example.com')).toBe('om••@example.com');
  });
  it('only recommends enforce with enough clean traffic', () => {
    expect(tsAdvice({ 'gate:ok': 10 }).safe).toBe(false);
    expect(tsAdvice({ 'gate:ok': 95, 'fast:missing': 5 }).safe).toBe(true);
    expect(tsAdvice({ 'gate:ok': 60, 'fast:missing': 40 }).safe).toBe(false);
  });
});

describe('gate v3 temporary-only sessions', () => {
  it('snaps session length to the owner choices, max 7 days', () => {
    expect(snapSession(24)).toBe(24);
    expect(snapSession(5)).toBe(6);
    expect(snapSession(100000)).toBe(168);
    expect(snapSession('x')).toBe(24);
    expect(V3_DEFAULTS.sessionHours).toBe(24);
  });
  it('ends at min(token exp, iat + session length)', () => {
    const cfg = { sessionHours: 6, sessEpoch: 0 };
    expect(sessionEndsAt({ iat: 1000, exp: 1000 + 30 * 86400 }, cfg)).toBe(1000 + 6 * 3600);
    expect(sessionEndsAt({ iat: 1000, exp: 1600 }, cfg)).toBe(1600);
  });
  it('«اقفل كل الجلسات» ends tokens issued before it, and tokens without iat never count', () => {
    expect(sessionEndsAt({ iat: 1000, exp: 9999 }, { sessionHours: 24, sessEpoch: 2000 })).toBe(0);
    expect(sessionEndsAt({ exp: 9999 }, { sessionHours: 24, sessEpoch: 0 })).toBe(0);
  });
});
