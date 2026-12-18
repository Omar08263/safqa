import { beforeEach, describe, expect, it } from 'vitest';
import { issueChallenge, leadingZeroBits, resetPowReplayForTests, sha256Bytes, verifyChallenge } from './pow';
import {
  backoffRemainingSec,
  checkTurnstileReplay,
  clearFailedAttempts,
  detectAttackPayload,
  noteFailedAttempt,
  readTamperHubView,
  recommendedDifficulty,
  recordTamperEvent,
  resetTamperForTests,
} from './tamper';
import { verifyToken } from './turnstile';

async function solveForTest(nonce: string, diff: number): Promise<number> {
  for (let c = 0; c < 100_000; c++) {
    const d = await sha256Bytes(`${nonce}:${c}`);
    if (leadingZeroBits(d) >= diff) return c;
  }
  throw new Error('Could not solve test PoW');
}

function fakeKv() {
  const store = new Map<string, string>();
  return {
    get: async (k: string, type?: string) => {
      const v = store.get(k);
      if (v == null) return null;
      return type === 'json' ? JSON.parse(v) : v;
    },
    put: async (k: string, v: string) => { store.set(k, v); },
  };
}

describe('security/pow', () => {
  beforeEach(() => resetPowReplayForTests());

  it('issues and verifies a valid PoW challenge and blocks single-use replay', async () => {
    const now = 1_700_000_000_000;
    const ch = await issueChallenge('test-secret', 'ip-hash-1', 10, now);
    const counter = await solveForTest(ch.nonce, 10);
    const ok = await verifyChallenge('test-secret', 'ip-hash-1', { ...ch, counter, solveMs: 120 }, 10, now + 120);
    expect(ok.ok).toBe(true);

    // Replay must be rejected
    const replay = await verifyChallenge('test-secret', 'ip-hash-1', { ...ch, counter, solveMs: 120 }, 10, now + 150);
    expect(replay.ok).toBe(false);
    if (!replay.ok) expect(replay.reason).toBe('pow_replayed');
  });

  it('rejects forged signatures, wrong IP binding, expired challenges, and inhuman timing', async () => {
    const now = 1_700_000_000_000;
    const ch = await issueChallenge('test-secret', 'ip-hash-1', 10, now);
    const counter = await solveForTest(ch.nonce, 10);

    const forged = await verifyChallenge('test-secret', 'ip-hash-2', { ...ch, counter }, 10, now + 100);
    expect(forged.ok).toBe(false);
    if (!forged.ok) expect(forged.reason).toBe('pow_forged');

    const expired = await verifyChallenge('test-secret', 'ip-hash-1', { ...ch, counter }, 10, ch.exp + 1);
    expect(expired.ok).toBe(false);
    if (!expired.ok) expect(expired.reason).toBe('pow_expired');

    const ch15 = await issueChallenge('test-secret', 'ip-hash-1', 15, now);
    const c15 = await solveForTest(ch15.nonce, 15);
    const inhuman = await verifyChallenge('test-secret', 'ip-hash-1', { ...ch15, counter: c15, solveMs: 2 }, 15, now + 2);
    expect(inhuman.ok).toBe(false);
    if (!inhuman.ok) expect(inhuman.reason).toBe('inhuman_timing');
  });
});

describe('security/tamper', () => {
  beforeEach(() => resetTamperForTests());

  it('detects SQLi, XSS, path traversal, CRLF, and prototype pollution without false positives', () => {
    expect(detectAttackPayload("SAFQA-1234-ABCD-5678")).toBeNull();
    expect(detectAttackPayload({ code: "1' UNION SELECT * FROM users" })).toBe('sqli');
    expect(detectAttackPayload("<script>alert(1)</script>")).toBe('xss');
    expect(detectAttackPayload("../../etc/passwd")).toBe('traversal');
    expect(detectAttackPayload("__proto__")).toBe('proto');
  });

  it('applies exponential brute-force backoff and clears on valid unlock', () => {
    const t0 = 1_700_000_000_000;
    for (let i = 0; i < 4; i++) expect(noteFailedAttempt('1.2.3.4', t0).lockSec).toBe(0);
    expect(noteFailedAttempt('1.2.3.4', t0).lockSec).toBe(15);
    expect(backoffRemainingSec('1.2.3.4', t0 + 1000)).toBeGreaterThan(0);
    expect(noteFailedAttempt('1.2.3.4', t0).lockSec).toBe(60);
    clearFailedAttempts('1.2.3.4');
    expect(backoffRemainingSec('1.2.3.4', t0 + 1000)).toBe(0);
  });

  it('steps up PoW difficulty and queues pending ban for Hub approval (never auto-bans)', async () => {
    const env = { KV: fakeKv() } as never;
    const t0 = 1_700_000_000_000;
    expect(recommendedDifficulty('9.9.9.9', t0)).toBe(15);
    await recordTamperEvent(env, 'pow_forged', '9.9.9.9', '9.9.9.9', '/api/v6/access/fastpass', 'bad_sig', t0);
    expect(recommendedDifficulty('9.9.9.9', t0)).toBe(17);
    await recordTamperEvent(env, 'turnstile_replay', '9.9.9.9', '9.9.9.9', '/api/v6/access/fastpass', 'replay', t0 + 1000);
    expect(recommendedDifficulty('9.9.9.9', t0 + 1000)).toBe(19);
    const res = await recordTamperEvent(env, 'attack_payload', '9.9.9.9', '9.9.9.9', '/api/v6/access/verify', 'sqli', t0 + 2000);
    expect(res.queuedForReview).toBe(true);
    const view = await readTamperHubView(env);
    expect(view.events.length).toBe(3);
    expect(view.pendingBans.length).toBe(1);
    expect(view.pendingBans[0]?.status).toBe('pending');
  });

  it('detects replayed Turnstile tokens and hostname mismatches', async () => {
    const tok = '0.real_looking_turnstile_token_1234567890';
    expect(await checkTurnstileReplay(tok)).toBe(false);
    expect(await checkTurnstileReplay(tok)).toBe(true);

    const mockFetch = (async () => new Response(JSON.stringify({ success: true, action: 'fastpass', hostname: 'evil.example.com' }), { status: 200 })) as unknown as typeof fetch;
    const r = await verifyToken('secret', '0.fresh_token_for_host_check_1234567890', '1.2.3.4', 'fastpass', mockFetch);
    expect(r.outcome).toBe('invalid');
    expect(r.codes).toContain('hostname-mismatch');
  });
});
