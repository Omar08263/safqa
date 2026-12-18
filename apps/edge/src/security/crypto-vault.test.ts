import { describe, expect, it } from 'vitest';
import {
  computeAuditHash,
  constantTimeEqual,
  decryptSealed,
  encryptSealed,
  GENESIS_HASH,
  signDomainMac,
  verifyAuditChain,
  verifyDomainMac,
  type AuditChainEntry,
} from './crypto-vault';
import { SENTINEL_RULES } from './rules-engine';
import { evaluateRuleViolation, makeActorKey } from './sentinel';
import type { Env } from '../util';

function makeKvEnv(): Env {
  const store = new Map<string, string>();
  return {
    JWT_SECRET: 'super-secret-master-key-2026',
    KV: {
      async get(k: string, t?: string) {
        const v = store.get(k) ?? null;
        if (v === null) return null;
        return t === 'json' ? JSON.parse(v) : v;
      },
      async put(k: string, v: string) { store.set(k, v); },
      async delete(k: string) { store.delete(k); },
    } as unknown as KVNamespace,
    DB: {
      prepare() { throw new Error('ZERO D1 ALLOWED'); },
    } as unknown as D1Database,
  } as unknown as Env;
}

describe('Safqa Cryptographic Vault (Real Web Crypto AES-256-GCM + HKDF-SHA256 + Hash Chain)', () => {
  const SECRET = 'master-test-secret-safqa-2026';

  it('encrypts & decrypts with AES-256-GCM and produces unique ciphertexts per write (fresh 96-bit random IV)', async () => {
    const pt = JSON.stringify({ score: 85, strikes: 3, rule: 'GAME-01' });
    const c1 = await encryptSealed(SECRET, 'sentinel-state', pt, 'actor-123');
    const c2 = await encryptSealed(SECRET, 'sentinel-state', pt, 'actor-123');

    expect(c1.startsWith('v1.')).toBe(true);
    expect(c1).not.toBe(c2); // fresh random IV every time
    expect(await decryptSealed(SECRET, 'sentinel-state', c1, 'actor-123')).toBe(pt);
    expect(await decryptSealed(SECRET, 'sentinel-state', c2, 'actor-123')).toBe(pt);
  });

  it('fails authentication immediately on 1-bit ciphertext tamper, IV tamper, wrong AAD, or cross-domain key', async () => {
    const sealed = await encryptSealed(SECRET, 'sentinel-state', 'sensitive-state', 'actor-A');
    const parts = sealed.split('.');

    // Flip 1 character in ciphertext
    const badCt = parts[0] + '.' + parts[1] + '.' + (parts[2]![0] === 'A' ? 'B' : 'A') + parts[2]!.slice(1);
    expect(await decryptSealed(SECRET, 'sentinel-state', badCt, 'actor-A')).toBeNull();

    // Flip 1 character in IV
    const badIv = parts[0] + '.' + (parts[1]![0] === 'A' ? 'B' : 'A') + parts[1]!.slice(1) + '.' + parts[2];
    expect(await decryptSealed(SECRET, 'sentinel-state', badIv, 'actor-A')).toBeNull();

    // Wrong AAD (cannot transplant actor-A state to actor-B)
    expect(await decryptSealed(SECRET, 'sentinel-state', sealed, 'actor-B')).toBeNull();

    // Cross-domain key isolation (game-session key cannot decrypt sentinel-state)
    expect(await decryptSealed(SECRET, 'game-session', sealed, 'actor-A')).toBeNull();
  });

  it('signs & verifies domain-separated HMAC-SHA256 in constant time and isolates domains', async () => {
    const mac = await signDomainMac(SECRET, 'clearance-token', 'actor.999999');
    expect(await verifyDomainMac(SECRET, 'clearance-token', 'actor.999999', mac)).toBe(true);
    expect(await verifyDomainMac(SECRET, 'game-session', 'actor.999999', mac)).toBe(false);
    expect(await verifyDomainMac(SECRET, 'clearance-token', 'actor.999998', mac)).toBe(false);
    expect(constantTimeEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 3]))).toBe(true);
    expect(constantTimeEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 4]))).toBe(false);
  });

  it('maintains a tamper-evident SHA-256 hash-chained audit log and catches any historical edit', async () => {
    const e1: AuditChainEntry = { at: 1000, actorKey: 'a1', ruleId: 'GAME-01', action: 'feature_restrict', detail: 'wheel_tamper', prevHash: GENESIS_HASH };
    e1.hash = await computeAuditHash(e1.prevHash!, e1);

    const e2: AuditChainEntry = { at: 2000, actorKey: 'a2', ruleId: 'SEC-01', action: 'temp_suspend', detail: 'sqli', prevHash: e1.hash };
    e2.hash = await computeAuditHash(e2.prevHash!, e2);

    const e3: AuditChainEntry = { at: 3000, actorKey: 'a3', ruleId: 'ENF-02', action: 'temp_suspend', detail: 'refused_ai', prevHash: e2.hash };
    e3.hash = await computeAuditHash(e3.prevHash!, e3);

    // Newest-first order
    expect((await verifyAuditChain([e3, e2, e1])).valid).toBe(true);

    // Tamper with historical entry e2's action -> detected immediately!
    const tampered = [e3, { ...e2, action: 'allow' }, e1];
    const check = await verifyAuditChain(tampered);
    expect(check.valid).toBe(false);
    expect(check.brokenAtIndex).toBe(1);
  });

  it('double-confirms ALL 30 Sentinel rules produce an immediate, tailored, non-allow enforcement on the exact violating request', async () => {
    expect(SENTINEL_RULES.length).toBe(30);
    for (const rule of SENTINEL_RULES) {
      const env = makeKvEnv();
      const actor = await makeActorKey(env, '196.9.9.9', 'fp-' + rule.id);
      const dec = await evaluateRuleViolation(env, actor, '196.9.9.9', rule.id, 'test_trigger', '/test', 1_760_000_000_000);
      expect(dec.action).not.toBe('allow');
      expect(dec.ruleId).toBe(rule.id);
      expect(dec.ruleTitleAr).toBe(rule.titleAr);
      expect(dec.strikes).toBe(1);
    }
  });
});
