// Safqa Real-Time Sentinel Client Bridge — zero D1, instant enforcement & AI Specialist verification.
import { EDGE_URL } from './auth-tokens';

export type EnforcementAction =
  | 'allow'
  | 'warn'
  | 'ai_verify'
  | 'cooldown'
  | 'feature_restrict'
  | 'temp_suspend'
  | 'perm_ban_queue';

export interface SentinelDecision {
  action: EnforcementAction;
  state: 'allow' | 'challenge' | 'enforce' | 'pending_perm_ban';
  ruleId: string;
  ruleTitleAr: string;
  categoryAr: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  reasonAr: string;
  strikes: number;
  riskScore: number;
  retryAfterSec: number;
  until: number;
  restrictedFeatures: string[];
  pendingPermBanId?: string;
  challenge?: {
    id: string;
    turns: number;
    maxTurns: number;
    openingMessage: string;
  };
}

export interface SentinelRuleClient {
  id: string;
  category: string;
  categoryAr: string;
  titleAr: string;
  descriptionAr: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  defaultAction: string;
}

const CLR_KEY = 'safqa.sentinel.clearance';
const rawFetch: typeof fetch = typeof window !== 'undefined' ? window.fetch.bind(window) : fetch;

type Listener = (d: SentinelDecision | null) => void;
const listeners = new Set<Listener>();
let currentDecision: SentinelDecision | null = null;

export function getClearanceToken(): string {
  try {
    return sessionStorage.getItem(CLR_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setClearanceToken(token: string): void {
  try {
    if (token) sessionStorage.setItem(CLR_KEY, token);
    else sessionStorage.removeItem(CLR_KEY);
  } catch { /* ignore */ }
}

export function getCurrentSentinelDecision(): SentinelDecision | null {
  return currentDecision;
}

export function emitSentinelDecision(d: SentinelDecision | null): void {
  currentDecision = d;
  for (const fn of listeners) {
    try { fn(d); } catch { /* ignore */ }
  }
}

export function onSentinelDecision(fn: Listener): () => void {
  listeners.add(fn);
  if (currentDecision) fn(currentDecision);
  return () => { listeners.delete(fn); };
}

/** Inspects any Worker HTTP response or parsed JSON body for immediate Sentinel enforcement. */
export function inspectSentinelPayload(body: unknown): SentinelDecision | null {
  if (!body || typeof body !== 'object') return null;
  const s = (body as { sentinel?: SentinelDecision }).sentinel;
  if (s && typeof s === 'object' && typeof s.action === 'string' && s.action !== 'allow') {
    emitSentinelDecision(s);
    return s;
  }
  return null;
}

export function getClientFp(): string {
  try {
    return localStorage.getItem('safqa.fp.v1') || localStorage.getItem('safqa.gk.sid') || 'web-client';
  } catch {
    return 'web-client';
  }
}

export async function checkSentinelStatus(): Promise<SentinelDecision | null> {
  try {
    const headers: Record<string, string> = {};
    const clr = getClearanceToken();
    if (clr) headers['x-safqa-clearance'] = clr;
    const r = await rawFetch(EDGE_URL + '/api/v6/sentinel/status?fp=' + encodeURIComponent(getClientFp()), { headers });
    const j = await r.json().catch(() => null);
    return inspectSentinelPayload(j);
  } catch {
    return null;
  }
}

export async function reportSentinelEvent(payload: {
  ruleId?: string;
  text?: string;
  context?: 'chat' | 'content' | 'profile';
  detail?: string;
  path?: string;
}): Promise<SentinelDecision | null> {
  try {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    const clr = getClearanceToken();
    if (clr) headers['x-safqa-clearance'] = clr;
    const r = await rawFetch(EDGE_URL + '/api/v6/sentinel/report', {
      method: 'POST',
      headers,
      body: JSON.stringify({ fp: getClientFp(), ...payload }),
    });
    const j = await r.json().catch(() => null);
    return inspectSentinelPayload(j);
  } catch {
    return null;
  }
}

export async function verifyWithAiSpecialist(input: {
  action: 'start' | 'reply' | 'refuse';
  message?: string;
  ruleId?: string;
}): Promise<{
  ok: boolean;
  verdict: 'open' | 'verified' | 'followup' | 'failed' | 'refused';
  message: string;
  turnsLeft?: number;
  clearanceToken?: string;
  sentinel?: SentinelDecision;
}> {
  const r = await rawFetch(EDGE_URL + '/api/v6/sentinel/verify', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ fp: getClientFp(), ...input }),
  });
  const j = (await r.json().catch(() => ({}))) as {
    ok?: boolean;
    verdict?: 'open' | 'verified' | 'followup' | 'failed' | 'refused';
    message?: string;
    turnsLeft?: number;
    clearanceToken?: string;
    sentinel?: SentinelDecision;
  };
  if (j.clearanceToken) setClearanceToken(j.clearanceToken);
  if (j.sentinel) emitSentinelDecision(j.sentinel);
  return {
    ok: Boolean(j.ok),
    verdict: j.verdict ?? 'failed',
    message: j.message ?? 'تعذّر إتمام التحقق — جرّب تاني',
    turnsLeft: j.turnsLeft,
    clearanceToken: j.clearanceToken,
    sentinel: j.sentinel,
  };
}

export async function fetchSentinelRules(): Promise<SentinelRuleClient[]> {
  try {
    const r = await rawFetch(EDGE_URL + '/api/v6/sentinel/rules');
    const j = (await r.json().catch(() => null)) as { rules?: SentinelRuleClient[] } | null;
    if (Array.isArray(j?.rules) && j.rules.length > 0) return j.rules;
  } catch { /* fallback below */ }
  return [];
}
