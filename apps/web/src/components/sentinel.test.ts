import { describe, expect, it, vi } from 'vitest';

vi.mock('../lib/auth-tokens', () => ({ EDGE_URL: 'https://safqa-api.safqaeg.workers.dev' }));

import {
  emitSentinelDecision,
  getCurrentSentinelDecision,
  inspectSentinelPayload,
  onSentinelDecision,
  type SentinelDecision,
} from '../lib/sentinel';

function sampleDecision(action: SentinelDecision['action']): SentinelDecision {
  return {
    action,
    state: action === 'ai_verify' ? 'challenge' : action === 'perm_ban_queue' ? 'pending_perm_ban' : action === 'allow' ? 'allow' : 'enforce',
    ruleId: action === 'ai_verify' ? 'AI-01' : 'GAME-01',
    ruleTitleAr: 'قاعدة اختبارية',
    categoryAr: 'نزاهة ألعاب الحارس ومكافحة الغش',
    severity: 'high',
    reasonAr: 'وصف اختباري للقاعدة',
    strikes: 1,
    riskScore: 45,
    retryAfterSec: action === 'cooldown' ? 60 : 0,
    until: action === 'cooldown' ? Date.now() + 60_000 : 0,
    restrictedFeatures: action === 'feature_restrict' ? ['games'] : [],
  };
}

describe('Safqa Web Sentinel Event Bus & Payload Inspector', () => {
  it('immediately notifies subscribers for every enforcement type and ignores allow', () => {
    const received: (SentinelDecision | null)[] = [];
    const off = onSentinelDecision((d) => received.push(d));
    try {
      expect(inspectSentinelPayload({ ok: true, sentinel: sampleDecision('allow') })).toBeNull();

      for (const act of ['warn', 'ai_verify', 'cooldown', 'feature_restrict', 'temp_suspend', 'perm_ban_queue'] as const) {
        const hit = inspectSentinelPayload({ ok: false, sentinel: sampleDecision(act) });
        expect(hit?.action).toBe(act);
        expect(getCurrentSentinelDecision()?.action).toBe(act);
      }

      emitSentinelDecision(null);
      expect(getCurrentSentinelDecision()).toBeNull();
      expect(received.filter(Boolean).length).toBeGreaterThanOrEqual(6);
    } finally {
      off();
    }
  });
});
