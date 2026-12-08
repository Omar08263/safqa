import { describe, expect, it, vi } from 'vitest';
import { loadOps, runOps } from './index';

function fakeEnv(aiText: string) {
  const kst = new Map<string, string>();
  const stmt = (sql: string, args: unknown[] = []) => ({
    bind: (...a: unknown[]) => stmt(sql, a),
    first: async () => (sql.startsWith('SELECT value, exp FROM kstate') ? (kst.has(String(args[0])) ? { value: kst.get(String(args[0])), exp: null } : null) : null),
    all: async () => ({ results: [] }),
    run: async () => { if (sql.startsWith('INSERT INTO kstate')) kst.set(String(args[0]), String(args[1])); return {}; },
  });
  const ai = vi.fn(async () => ({ response: aiText }));
  return { env: { DB: { prepare: (s: string) => stmt(s), batch: async () => [] }, KV: { get: async () => null, put: async () => undefined }, AI: { run: ai }, CHAT_MODEL: '@cf/test', AI_DAILY_CALL_BUDGET: '600' } as never, ai, kst };
}

describe('ops — runOps end to end (fallback engine, no DeepSeek connection)', () => {
  it('triage: cited finding kept, invented one dropped, issue goes to the approval queue (never auto-filed)', async () => {
    const reply = JSON.stringify({ summary: 'فيه مشكلة في الصيّاد', findings: [{ sev: 'warn', title: 'feed-hunt بيفشل', detail: 'راجع اللوج', refs: ['T1'] }, { sev: 'crit', title: 'invented', refs: ['X9'] }], actions: [{ type: 'github.issue', target: 'feed-hunt', why: 'فشل', title: 'feed-hunt failing', body: 'Steps: open Actions. Cause: unknown. Fix: check logs.' }], need: [] });
    const { env, ai } = fakeEnv(reply);
    const st = await loadOps(env);
    st.findings.sre = [{ key: 'sre:S1', agent: 'sre', sev: 'warn', title: 'workflow safqa-feed-hunt فشل 4 مرات', detail: '', refs: ['S1'], via: 'rules', at: 'x' }];
    const { run, st: out } = await runOps(env, 'triage', 'test', st);
    expect(ai).toHaveBeenCalledTimes(1);
    expect(run.via).toBe('workers-ai');
    expect(run.dropped).toBe(1);
    expect(out.findings.triage?.some((f) => f.title === 'feed-hunt بيفشل')).toBe(true);
    expect(out.findings.triage?.some((f) => f.title === 'invented')).toBe(false);
    expect(out.approvals[0]?.type).toBe('github.issue');
    expect(out.actions).toHaveLength(0);
    expect(out.calls.workersAi).toBe(1);
  });
  it('calm area → no AI call at all (saves the DeepSeek budget)', async () => {
    const { env, ai } = fakeEnv('{}');
    const { run } = await runOps(env, 'triage', 'test');
    expect(ai).not.toHaveBeenCalled();
    expect(run.via).toBe('rules');
  });
});
