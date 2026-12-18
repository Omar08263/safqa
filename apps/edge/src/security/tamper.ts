// Defensive tamper & security-bypass detection (zero extra D1 reads).
// Tracks anomalies in Worker memory + logs high-confidence events to KV for Hub visibility.
// Policy: adaptive PoW step-up + temporary exponential backoff. NEVER auto-permanently-bans;
// repeat high-confidence attackers are only queued in KV for Omar's one-tap Hub approval.
import type { Env } from '../util';
import { secEvent } from './audit';
import { POW_BASE_DIFF } from './pow';

export type TamperKind =
  | 'turnstile_replay'
  | 'pow_forged'
  | 'pow_replayed'
  | 'pow_expired'
  | 'inhuman_timing'
  | 'origin_spoof'
  | 'code_bruteforce'
  | 'attack_payload'
  | 'gate_state_tamper';

export interface TamperEvent {
  at: string;
  kind: TamperKind;
  bucket: string;
  path: string;
  detail: string;
  score: number;
}

export interface PendingBanProposal {
  bucket: string;
  firstAt: string;
  lastAt: string;
  score: number;
  reasons: string[];
  status: 'pending';
}

const KV_EVENTS = 'sec:tamper:events';
const KV_PENDING_BANS = 'sec:pending_bans';

const RISK_POINTS: Record<TamperKind, number> = {
  turnstile_replay: 25,
  pow_forged: 30,
  pow_replayed: 25,
  pow_expired: 5,
  inhuman_timing: 20,
  origin_spoof: 20,
  code_bruteforce: 20,
  attack_payload: 35,
  gate_state_tamper: 15,
};

interface BucketState {
  score: number;
  reasons: Set<string>;
  resetAt: number;
  fails: number;
  lockUntil: number;
}

const states = new Map<string, BucketState>();
const seenTsTokens = new Map<string, number>();

const ATTACK_PATTERNS: [string, RegExp][] = [
  ['sqli', /(?:\bunion\s+(?:all\s+)?select\b|\bor\s+1\s*=\s*1\b|;\s*drop\s+table\b|\bwaitfor\s+delay\b|\/\*!\d+)/i],
  ['xss', /(?:<\s*script\b|javascript\s*:|on(?:error|load|click|mouseover)\s*=)/i],
  ['traversal', /(?:\.\.\/\.\.\/|%2e%2e%2f|%2e%2e%5c|\/etc\/passwd)/i],
  ['crlf', /(?:%0d%0a|\r\n(?:set-cookie|location|content-length)\s*:)/i],
  ['proto', /(?:__proto__|constructor\s*\.\s*prototype)/i],
];

function getState(bucket: string, now: number): BucketState {
  if (states.size > 15_000) {
    for (const [k, v] of states) if (v.resetAt <= now && v.lockUntil <= now) states.delete(k);
    if (states.size > 20_000) states.clear();
  }
  let s = states.get(bucket);
  if (!s || (s.resetAt <= now && s.lockUntil <= now)) {
    s = { score: 0, reasons: new Set(), resetAt: now + 30 * 60_000, fails: 0, lockUntil: 0 };
    states.set(bucket, s);
  }
  return s;
}

export function resetTamperForTests(): void {
  states.clear();
  seenTsTokens.clear();
}

/** Detect replayed Turnstile tokens in Worker memory (10-minute window). */
export async function checkTurnstileReplay(token: string, now = Date.now()): Promise<boolean> {
  if (!token || token.length < 16) return false;
  if (seenTsTokens.size > 10_000) {
    for (const [k, exp] of seenTsTokens) if (exp <= now) seenTsTokens.delete(k);
    if (seenTsTokens.size > 20_000) seenTsTokens.clear();
  }
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  const hash = Array.from(new Uint8Array(buf).slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('');
  const prev = seenTsTokens.get(hash);
  if (prev && prev > now) return true;
  seenTsTokens.set(hash, now + 10 * 60_000);
  return false;
}

/** Inspect string/JSON payload for high-confidence attack patterns (low false positive). */
export function detectAttackPayload(input: unknown): string | null {
  const text = typeof input === 'string' ? input : JSON.stringify(input ?? '');
  if (!text || text.length < 4) return null;
  const sample = text.slice(0, 4096);
  for (const [name, re] of ATTACK_PATTERNS) {
    if (re.test(sample)) return name;
  }
  return null;
}

/** Adaptive PoW difficulty based on defensive tamper score (15 normal -> 17 elevated -> 19 high). */
export function recommendedDifficulty(bucket: string | null, now = Date.now()): number {
  if (!bucket) return POW_BASE_DIFF;
  const s = states.get(bucket);
  if (!s || s.resetAt <= now) return POW_BASE_DIFF;
  if (s.score >= 35) return Math.min(19, POW_BASE_DIFF + 4);
  if (s.score >= 15) return Math.min(17, POW_BASE_DIFF + 2);
  return POW_BASE_DIFF;
}

/** Check if a bucket is currently in temporary exponential backoff (returns remaining seconds, or 0). */
export function backoffRemainingSec(bucket: string | null, now = Date.now()): number {
  if (!bucket) return 0;
  const s = states.get(bucket);
  if (!s || s.lockUntil <= now) return 0;
  return Math.max(1, Math.ceil((s.lockUntil - now) / 1000));
}

/** Record a failed sensitive attempt (e.g. wrong invite code) and apply exponential backoff after 5 fails. */
export function noteFailedAttempt(bucket: string | null, now = Date.now()): { fails: number; lockSec: number } {
  if (!bucket) return { fails: 0, lockSec: 0 };
  const s = getState(bucket, now);
  s.fails += 1;
  s.resetAt = Math.max(s.resetAt, now + 30 * 60_000);
  if (s.fails < 5) return { fails: s.fails, lockSec: 0 };
  const step = Math.min(4, s.fails - 5); // 15s, 60s, 300s, 900s
  const delays = [15, 60, 300, 900, 900];
  const lockSec = delays[step]!;
  s.lockUntil = now + lockSec * 1000;
  return { fails: s.fails, lockSec };
}

/** Clear brute-force failure streak after a legitimate unlock. */
export function clearFailedAttempts(bucket: string | null): void {
  if (!bucket) return;
  const s = states.get(bucket);
  if (s) { s.fails = 0; s.lockUntil = 0; }
}

/** Record a defensive tamper event in memory + best-effort KV feed (zero D1 reads/writes). */
export async function recordTamperEvent(
  env: Env,
  kind: TamperKind,
  ip: string | null,
  bucket: string | null,
  path: string,
  detail: string,
  now = Date.now(),
): Promise<{ score: number; queuedForReview: boolean }> {
  const key = bucket ?? 'anon';
  const s = getState(key, now);
  const pts = RISK_POINTS[kind] ?? 10;
  s.score = Math.min(200, s.score + pts);
  s.reasons.add(kind);
  s.resetAt = now + 30 * 60_000;
  if (s.score >= 45 && s.lockUntil < now + 60_000) {
    s.lockUntil = now + Math.min(900, Math.max(30, s.score * 4)) * 1000;
  }

  secEvent(`tamper_${kind}`, ip, { path, detail: detail.slice(0, 120) });

  const ev: TamperEvent = {
    at: new Date(now).toISOString(),
    kind,
    bucket: key.slice(0, 48),
    path: path.slice(0, 80),
    detail: detail.slice(0, 120),
    score: s.score,
  };

  let queuedForReview = false;
  if (env.KV && pts >= 15) {
    try {
      const prev = ((await env.KV.get(KV_EVENTS, 'json')) as TamperEvent[] | null) ?? [];
      const next = [ev, ...prev].slice(0, 100);
      await env.KV.put(KV_EVENTS, JSON.stringify(next), { expirationTtl: 7 * 86400 });
    } catch { /* best-effort KV logging */ }

    // Standing rule: NEVER auto-permanently-ban; enqueue for Omar's one-tap Hub approval only.
    if (s.score >= 70 && s.reasons.size >= 2) {
      queuedForReview = true;
      try {
        const q = ((await env.KV.get(KV_PENDING_BANS, 'json')) as PendingBanProposal[] | null) ?? [];
        const existing = q.find((x) => x.bucket === ev.bucket);
        if (existing) {
          existing.lastAt = ev.at;
          existing.score = Math.max(existing.score, s.score);
          existing.reasons = [...new Set([...existing.reasons, ...s.reasons])].slice(0, 8);
        } else {
          q.unshift({ bucket: ev.bucket, firstAt: ev.at, lastAt: ev.at, score: s.score, reasons: [...s.reasons].slice(0, 8), status: 'pending' });
        }
        await env.KV.put(KV_PENDING_BANS, JSON.stringify(q.slice(0, 50)), { expirationTtl: 7 * 86400 });
      } catch { /* best-effort */ }
    }
  }
  return { score: s.score, queuedForReview };
}

export async function readTamperHubView(env: Env): Promise<{ events: TamperEvent[]; pendingBans: PendingBanProposal[] }> {
  try {
    const [events, pendingBans] = await Promise.all([
      env.KV.get(KV_EVENTS, 'json') as Promise<TamperEvent[] | null>,
      env.KV.get(KV_PENDING_BANS, 'json') as Promise<PendingBanProposal[] | null>,
    ]);
    return { events: events ?? [], pendingBans: pendingBans ?? [] };
  } catch {
    return { events: [], pendingBans: [] };
  }
}
