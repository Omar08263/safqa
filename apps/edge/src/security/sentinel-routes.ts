// Safqa Sentinel HTTP routes + Hub admin telemetry + HMAC game session anti-cheat tokens.
// ZERO D1 reads or writes — 100% KV + Workers AI + HMAC.

import { clientIp, ipBucket } from './guard';
import { allow } from './ratelimit';
import { readJson, uid, type Env } from '../util';
import { signDomainMac, verifyDomainMac } from './crypto-vault';
import { RULE_MAP, SENTINEL_RULES, scanUserText } from './rules-engine';
import {
  checkActiveEnforcement,
  evaluateRuleViolation,
  getSentinelAdminView,
  loadActorState,
  makeActorKey,
  resolvePendingPermBan,
  runAiSpecialistVerification,
  sentinelHeaders,
  sentinelResponse,
} from './sentinel';

type Ctx = { env: Env; req: Request; url: URL; p: string[] };
type On = (m: string, path: string, h: (c: Ctx) => unknown) => void;

export interface GameSessionPayload {
  game: 'wheel' | 'riddle' | 'price';
  nonce: string;
  issuedAt: number;
  fp: string;
}

const GAME_NONCE_PREFIX = 'game:nonce:';
const GAME_SESSION_TTL_MS = 10 * 60_000;

/** Issues an HMAC-signed, single-use game session token (zero D1 reads). */
export async function issueGameSessionToken(
  env: Env,
  game: 'wheel' | 'riddle' | 'price',
  fp: string,
  now = Date.now(),
): Promise<{ token: string; nonce: string; issuedAt: number }> {
  const secret = env.JWT_SECRET;
  if (!secret) throw new Error('missing_jwt_secret');
  const nonce = uid('gn');
  const cleanFp = (fp || 'anon').slice(0, 64);
  const body = `${game}.${nonce}.${now}.${cleanFp}`;
  const sig = await signDomainMac(secret, 'game-session', body);
  return { token: `${body}.${sig}`, nonce, issuedAt: now };
}

/** Verifies an HMAC-signed game session token, minimum human completion time, and single-use KV nonce (zero D1). */
export async function verifyGameSessionToken(
  env: Env,
  token: string,
  expectedGame: 'wheel' | 'riddle' | 'price',
  expectedFp: string,
  minElapsedMs: number,
  now = Date.now(),
): Promise<{ ok: true; elapsedMs: number; nonce: string } | { ok: false; ruleId: 'GAME-02' | 'GAME-03' | 'GAME-04'; reason: string }> {
  if (!token || typeof token !== 'string') {
    return { ok: false, ruleId: 'GAME-04', reason: 'missing_game_session_token' };
  }
  const parts = token.split('.');
  if (parts.length !== 5) {
    return { ok: false, ruleId: 'GAME-04', reason: 'malformed_game_session_token' };
  }
  const [game, nonce, issuedStr, fp, sig] = parts;
  if (game !== expectedGame) {
    return { ok: false, ruleId: 'GAME-04', reason: 'game_mismatch' };
  }
  const cleanFp = (expectedFp || 'anon').slice(0, 64);
  if (fp !== cleanFp) {
    return { ok: false, ruleId: 'GAME-04', reason: 'fp_mismatch' };
  }
  const issuedAt = Number(issuedStr);
  if (!Number.isFinite(issuedAt) || issuedAt > now + 5_000 || now - issuedAt > GAME_SESSION_TTL_MS) {
    return { ok: false, ruleId: 'GAME-04', reason: 'expired_or_future_timestamp' };
  }
  const secret = env.JWT_SECRET;
  if (!secret) return { ok: false, ruleId: 'GAME-04', reason: 'missing_jwt_secret' };
  const sigOk = await verifyDomainMac(secret, 'game-session', `${game}.${nonce}.${issuedStr}.${fp}`, sig!);
  if (!sigOk) {
    return { ok: false, ruleId: 'GAME-04', reason: 'invalid_signature' };
  }
  const elapsedMs = now - issuedAt;
  if (elapsedMs < minElapsedMs) {
    return { ok: false, ruleId: 'GAME-02', reason: `too_fast:${elapsedMs}ms<${minElapsedMs}ms` };
  }
  // Single-use nonce check in KV (prevents replay attacks with zero D1 writes)
  const key = `${GAME_NONCE_PREFIX}${nonce}`;
  try {
    const used = await env.KV.get(key);
    if (used) {
      return { ok: false, ruleId: 'GAME-03', reason: 'nonce_replayed' };
    }
    await env.KV.put(key, '1', { expirationTtl: 660 });
  } catch { /* fail-open on transient KV blip */ }
  return { ok: true, elapsedMs, nonce };
}

export function registerSentinel(
  on: On,
  deps: { needAdmin: (c: Ctx) => Promise<string> },
): void {
  // Public rulebook (30 Arabic-documented interconnected rules, zero D1)
  on('GET', '/api/v6/sentinel/rules', async () => ({
    ok: true,
    count: SENTINEL_RULES.length,
    rules: SENTINEL_RULES,
  }));

  // Real-time status check for current visitor/app startup (zero D1)
  on('GET', '/api/v6/sentinel/status', async (c) => {
    const fp = c.url.searchParams.get('fp') ?? '';
    const ip = clientIp(c.req);
    const bucket = ipBucket(ip);
    const actor = await makeActorKey(c.env, bucket, fp);
    const clearance = c.req.headers.get('x-safqa-clearance');
    const active = await checkActiveEnforcement(c.env, actor, undefined, clearance);
    const st = await loadActorState(c.env, actor);
    if (active) {
      return new Response(
        JSON.stringify({ ok: false, active: true, sentinel: active, riskScore: st.score, strikes: st.strikes }),
        { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', ...sentinelHeaders(active) } },
      );
    }
    return { ok: true, active: false, state: 'allow', riskScore: st.score, strikes: st.strikes };
  });

  // Real-time behavioral / content / integrity report -> evaluates rules & enforces in the same instant
  on('POST', '/api/v6/sentinel/report', async (c) => {
    const b = await readJson<{ fp?: string; ruleId?: string; text?: string; context?: 'chat' | 'content' | 'profile'; detail?: string; path?: string }>(c.req, 8_000).catch(() => ({}));
    const fp = typeof b.fp === 'string' ? b.fp : '';
    const ip = clientIp(c.req);
    const bucket = ipBucket(ip);
    const actor = await makeActorKey(c.env, bucket, fp);

    // First check if already under active enforcement -> evasion detection
    const clearance = c.req.headers.get('x-safqa-clearance');
    const existing = await checkActiveEnforcement(c.env, actor, undefined, clearance);
    if (existing && existing.action !== 'ai_verify') {
      return sentinelResponse(existing);
    }

    // Either explicit ruleId or real-time text scan
    let ruleId = typeof b.ruleId === 'string' && RULE_MAP.has(b.ruleId) ? b.ruleId : '';
    let detail = typeof b.detail === 'string' ? b.detail.slice(0, 160) : 'client_report';
    if (!ruleId && typeof b.text === 'string') {
      const hit = scanUserText(b.text, b.context === 'content' || b.context === 'profile' ? b.context : 'chat');
      if (hit) {
        ruleId = hit.ruleId;
        detail = hit.detail;
      }
    }
    if (!ruleId) {
      return { ok: true, sentinel: { action: 'allow', state: 'allow' } };
    }

    const decision = await evaluateRuleViolation(
      c.env,
      actor,
      bucket,
      ruleId,
      detail,
      typeof b.path === 'string' ? b.path : '/api/v6/sentinel/report',
    );
    return sentinelResponse(decision);
  });

  // Live AI Specialist Verification interview (Cloudflare Workers AI + deterministic fallback)
  on('POST', '/api/v6/sentinel/verify', async (c) => {
    const b = await readJson<{ fp?: string; action?: 'start' | 'reply' | 'refuse'; message?: string; ruleId?: string }>(c.req, 6_000).catch(() => ({}));
    const fp = typeof b.fp === 'string' ? b.fp : '';
    const ip = clientIp(c.req);
    const bucket = ipBucket(ip);
    // Strict IP-bucket cap to prevent unauthenticated Workers AI neuron exhaustion.
    if (!(await allow(c.env, 'RL_AUTH', bucket || 'anon'))) {
      return new Response(JSON.stringify({ ok: false, error: { code: 'rate_limited', message: 'محاولات كتير — استنى دقيقة' } }), {
        status: 429,
        headers: { 'content-type': 'application/json; charset=utf-8', 'retry-after': '60' },
      });
    }
    const actor = await makeActorKey(c.env, bucket, fp);
    const action = b.action === 'refuse' || b.action === 'reply' ? b.action : 'start';

    const res = await runAiSpecialistVerification(c.env, actor, bucket, {
      action,
      message: typeof b.message === 'string' ? b.message : '',
      ruleId: typeof b.ruleId === 'string' ? b.ruleId : undefined,
    });

    if (res.decision) {
      return new Response(JSON.stringify({ ...res, sentinel: res.decision }), {
        status: res.decision.action === 'ai_verify' ? 428 : res.decision.action === 'cooldown' ? 429 : 403,
        headers: { 'content-type': 'application/json; charset=utf-8', ...sentinelHeaders(res.decision) },
      });
    }
    return res;
  });

  // Hub admin telemetry + pending permanent-ban queue for Omar's one-tap approval
  on('GET', '/api/v2/admin/security/sentinel', async (c) => {
    await deps.needAdmin(c);
    return getSentinelAdminView(c.env);
  });

  on('POST', '/api/v2/admin/security/sentinel/ban-decision', async (c) => {
    const who = await deps.needAdmin(c);
    const b = await readJson<{ id?: string; approve?: boolean }>(c.req, 2_000).catch(() => ({}));
    if (typeof b.id !== 'string' || !b.id.trim()) {
      return new Response(JSON.stringify({ ok: false, message: 'معرّف الطلب مطلوب' }), { status: 400, headers: { 'content-type': 'application/json' } });
    }
    const r = await resolvePendingPermBan(c.env, b.id.trim(), b.approve === true, who);
    return r;
  });
}
