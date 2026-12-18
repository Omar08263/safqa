// Adaptive cryptographic Proof-of-Work challenge (zero D1 reads).
// Issued statelessly with HMAC-SHA256 using JWT_SECRET; verified with single-use
// in-memory replay protection, expiry, leading-zero-bit check, and timing sanity.
import { hmacHex, uid } from '../util';

export interface PowChallenge {
  id: string;
  nonce: string;
  ts: number;
  exp: number;
  diff: number;
  sig: string;
}

export interface PowSolution {
  id: string;
  nonce: string;
  ts: number;
  exp: number;
  diff: number;
  sig: string;
  counter: number;
  solveMs?: number;
}

export type PowResult =
  | { ok: true; solveMs: number; diff: number }
  | { ok: false; reason: 'pow_missing' | 'pow_malformed' | 'pow_expired' | 'pow_forged' | 'pow_replayed' | 'pow_insufficient' | 'inhuman_timing'; solveMs?: number };

export const POW_BASE_DIFF = 15;
export const POW_MAX_DIFF = 20;
export const POW_TTL_MS = 120_000;
const MIN_HUMAN_MS_AT_15 = 12;

const usedChallenges = new Map<string, number>();

function pruneUsed(now: number): void {
  if (usedChallenges.size < 2000) return;
  for (const [k, exp] of usedChallenges) {
    if (exp <= now) usedChallenges.delete(k);
  }
  if (usedChallenges.size > 20_000) usedChallenges.clear();
}

export function resetPowReplayForTests(): void {
  usedChallenges.clear();
}

function signPayload(c: Omit<PowChallenge, 'sig'>, ipKey: string): string {
  return `pow:v1:${c.id}:${c.nonce}:${c.ts}:${c.exp}:${c.diff}:${ipKey}`;
}

function timingSafeEq(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function sha256Bytes(input: string): Promise<Uint8Array> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return new Uint8Array(buf);
}

export function leadingZeroBits(bytes: Uint8Array): number {
  let bits = 0;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]!;
    if (b === 0) {
      bits += 8;
      continue;
    }
    bits += Math.clz32(b) - 24;
    break;
  }
  return bits;
}

export async function issueChallenge(secret: string, ipKey: string, diff = POW_BASE_DIFF, now = Date.now()): Promise<PowChallenge> {
  const clamped = Math.max(8, Math.min(POW_MAX_DIFF, Math.round(diff)));
  const id = uid('pow');
  const raw = new Uint8Array(12);
  crypto.getRandomValues(raw);
  const nonce = Array.from(raw, (b) => b.toString(16).padStart(2, '0')).join('');
  const ts = now;
  const exp = now + POW_TTL_MS;
  const base = { id, nonce, ts, exp, diff: clamped };
  const sig = await hmacHex(secret, signPayload(base, ipKey));
  return { ...base, sig };
}

export async function verifyChallenge(
  secret: string | undefined,
  ipKey: string,
  raw: unknown,
  minDiff = POW_BASE_DIFF,
  now = Date.now(),
): Promise<PowResult> {
  if (!raw || typeof raw !== 'object') return { ok: false, reason: 'pow_missing' };
  if (!secret) return { ok: false, reason: 'pow_forged' };
  const s = raw as Partial<PowSolution>;
  if (
    typeof s.id !== 'string' || s.id.length < 6 || s.id.length > 64 ||
    typeof s.nonce !== 'string' || !/^[a-f0-9]{16,64}$/.test(s.nonce) ||
    typeof s.ts !== 'number' || !Number.isFinite(s.ts) ||
    typeof s.exp !== 'number' || !Number.isFinite(s.exp) ||
    typeof s.diff !== 'number' || !Number.isInteger(s.diff) || s.diff < 8 || s.diff > POW_MAX_DIFF ||
    typeof s.sig !== 'string' || !/^[A-Za-z0-9_-]{32,64}$/.test(s.sig) ||
    typeof s.counter !== 'number' || !Number.isInteger(s.counter) || s.counter < 0 || s.counter > 50_000_000
  ) {
    return { ok: false, reason: 'pow_malformed' };
  }
  if (now > s.exp || s.ts > now + 30_000) return { ok: false, reason: 'pow_expired' };
  if (s.diff < minDiff) return { ok: false, reason: 'pow_insufficient' };

  const expected = await hmacHex(secret, signPayload({ id: s.id, nonce: s.nonce, ts: s.ts, exp: s.exp, diff: s.diff }, ipKey));
  if (!timingSafeEq(expected, s.sig)) return { ok: false, reason: 'pow_forged' };

  pruneUsed(now);
  if (usedChallenges.has(s.id)) return { ok: false, reason: 'pow_replayed' };

  const digest = await sha256Bytes(`${s.nonce}:${s.counter}`);
  if (leadingZeroBits(digest) < s.diff) return { ok: false, reason: 'pow_insufficient' };

  const elapsed = Math.max(0, now - s.ts);
  const reported = typeof s.solveMs === 'number' && Number.isFinite(s.solveMs) ? s.solveMs : elapsed;
  if (s.diff >= 15 && elapsed < MIN_HUMAN_MS_AT_15 && reported < MIN_HUMAN_MS_AT_15) {
    usedChallenges.set(s.id, s.exp + 60_000);
    return { ok: false, reason: 'inhuman_timing', solveMs: elapsed };
  }

  usedChallenges.set(s.id, s.exp + 60_000);
  return { ok: true, solveMs: elapsed, diff: s.diff };
}
