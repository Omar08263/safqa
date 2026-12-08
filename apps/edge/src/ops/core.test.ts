import { describe, expect, it } from 'vitest';
import { abuseFacts, agentById, budgetLeft, catalogFacts, decide, type HotItem, type OpsAgentDef, parseReply, pickDue, sreFacts, validate } from './core';

const NOW = Date.parse('2026-12-09T00:00:00Z');
const hot = (o: Partial<HotItem>): HotItem => ({ id: 'p1', title: 'Samsung Galaxy A36 128GB', price: 12000, med30: 12500, low: 11900, drop_pct: 4, heat: 80, in_stock: 1, checked_at: '2026-12-08T20:00:00Z', n_offers: 3, store: 'btech', ...o });

describe('ops — parseReply', () => {
  it('reads JSON inside fences / think blocks', () => {
    const r = parseReply('<think>hmm {"x":1}</think>```json\n{"summary":"تمام","findings":[{"sev":"warn","title":"x","refs":["S1"]}],"actions":[],"need":[]}\n```');
    expect(r?.summary).toBe('تمام');
    expect(r?.findings[0]?.refs).toEqual(['S1']);
  });
  it('garbage → null', () => { expect(parseReply('no json here')).toBeNull(); });
});

describe('ops — validate (anti-hallucination)', () => {
  const cat = agentById('catalog') as OpsAgentDef;
  const facts = catalogFacts([hot({ id: 'p1', price: 0 })], [], [], NOW);
  it('drops findings without real citations and caps severity at the cited fact', () => {
    const v = validate(cat, { summary: '', need: [], actions: [], findings: [
      { sev: 'crit', title: 'made up', detail: '', refs: ['C99'] },
      { sev: 'crit', title: 'price zero', detail: '', refs: [facts[0]!.id] },
    ] }, facts, new Set(['p1']), 'deepseek', 'now');
    expect(v.findings).toHaveLength(1);
    expect(v.findings[0]!.sev).toBe('warn');
    expect(v.dropped).toBe(1);
  });
  it('rejects actions outside the whitelist or on unknown targets', () => {
    const v = validate(cat, { summary: '', need: [], findings: [], actions: [
      { type: 'guard.unban', target: 'x', why: '' }, { type: 'product.demote', target: 'nope', why: '' },
      { type: 'product.recheck', target: 'p1', why: 'ok' }, { type: 'run_agent', target: 'mizan', why: '' },
    ] }, facts, new Set(['p1']), 'deepseek', 'now');
    expect(v.actions.map((a) => a.type)).toEqual(['product.recheck']);
    expect(v.dropped).toBe(3);
  });
});

describe('ops — evidence must match the action', () => {
  it('a stale item the model wants to demote is re-read instead; junk stays demotable', () => {
    const cat = agentById('catalog') as OpsAgentDef;
    const facts = catalogFacts([hot({ id: 's', checked_at: null }), hot({ id: 'j', title: 'test' })], [], [], NOW);
    const v = validate(cat, { summary: '', need: [], findings: [], actions: [{ type: 'product.demote', target: 's', why: 'stale' }, { type: 'product.demote', target: 'j', why: 'junk' }] }, facts, new Set(['s', 'j']), 'workers-ai', 'now');
    expect(v.actions.map((a) => `${a.type}:${a.target}`)).toEqual(['product.recheck:s', 'product.demote:j']);
  });
});

describe('ops — policy', () => {
  const a = { type: 'product.demote' as const, target: 'p1', why: '' };
  it('reversible actions run alone only with auto on', () => {
    expect(decide(a, { auto: true, usedToday: 0, usedThisRun: 0, recentlyRejected: false })).toBe('auto');
    expect(decide(a, { auto: false, usedToday: 0, usedThisRun: 0, recentlyRejected: false })).toBe('approve');
  });
  it('unbans always need the owner; caps and rejections skip', () => {
    expect(decide({ type: 'guard.unban', target: 'f', why: '' }, { auto: true, usedToday: 0, usedThisRun: 0, recentlyRejected: false })).toBe('approve');
    expect(decide(a, { auto: true, usedToday: 10, usedThisRun: 0, recentlyRejected: false })).toBe('skip');
    expect(decide(a, { auto: true, usedToday: 0, usedThisRun: 0, recentlyRejected: true })).toBe('skip');
  });
  it('daily DeepSeek budget resets with the Cairo day', () => {
    expect(budgetLeft({ day: '2026-12-09', calls: { deepseek: 50 } }, 60, '2026-12-09')).toBe(10);
    expect(budgetLeft({ day: '2026-12-08', calls: { deepseek: 60 } }, 60, '2026-12-09')).toBe(60);
  });
  it('picks the most overdue enabled agent, never a disabled one', () => {
    const cfg = { sre: { on: true, every: 120 }, catalog: { on: false, every: 240 }, abuse: { on: true, every: 360 }, triage: { on: true, every: 360 } };
    expect(pickDue(cfg, { sre: NOW - 30 * 60_000, abuse: NOW - 10 * 3600_000, triage: NOW - 7 * 3600_000 }, NOW)).toBe('abuse');
    expect(pickDue(cfg, { sre: NOW, abuse: NOW, triage: NOW }, NOW)).toBeNull();
  });
});

describe('ops — sensors → facts', () => {
  it('catalog: zero price, stale, junk title, duplicate, wild drops', () => {
    const f = catalogFacts([hot({ id: 'a', price: 0 }), hot({ id: 'b', checked_at: '2026-12-01T00:00:00Z' }), hot({ id: 'c', title: 'test' }), hot({ id: 'd' })], [{ product_id: 'b', pct: 92, old: 1000, new: 80, store: 'x' }], [{ store: 'raya', products: 400, newestCheck: '2026-12-05T00:00:00Z', checked24h: 0, pausedUntil: null }], NOW);
    const acts = f.map((x) => x.act && `${x.act.type}:${x.act.target}`).filter(Boolean);
    expect(acts).toContain('product.recheck:a');
    expect(acts).toContain('product.recheck:b');
    expect(acts).toContain('product.demote:c');
    expect(acts).toContain('product.demote:d'); // same title+store as b (dup of the first one)
    expect(acts).toContain('run_agent:kashaf');
  });
  it('sre: 429-heavy AI key and a failing hunter workflow', () => {
    const runs = Array.from({ length: 4 }, (_, i) => ({ name: 'safqa-feed-hunt', event: 'workflow_dispatch', status: 'completed', conclusion: 'failure', created_at: `2026-12-08T1${i}:00:00Z`, updated_at: `2026-12-08T1${i}:10:00Z` }));
    const f = sreFacts({ probes: [{ name: 'site', ok: true, status: 200, ms: 300 }], runs, conns: [{ name: 'Deepseek', model: 'm', enabled: true, cap: 200, calls: 16, errors: 13, lastStatus: 429, uses: ['site'] }] }, NOW);
    expect(f.some((x) => x.sev === 'warn' && x.text.includes('429'))).toBe(true);
    expect(f.some((x) => x.act?.type === 'github.issue')).toBe(true);
  });
  it('sre: Turso reads judged against the Turso monthly free quota, not D1%', () => {
    const hi = sreFacts({ probes: [], db: { mode: 'turso', level: 'ok', readPct: 988, reads: 49_000_000, writes: 20_000 } }, NOW);
    const lo = sreFacts({ probes: [], db: { mode: 'turso', level: 'ok', readPct: 300, reads: 3_000_000, writes: 20_000 } }, NOW);
    expect(hi[0]!.sev).toBe('warn');
    expect(lo[0]!.sev).toBe('info');
  });
  it('abuse: shared-IP bans flagged, single-violation appeal proposes an unban', () => {
    const f = abuseFacts(NOW, { bannedNow: 3, identities24: 40, events24: [], codes24: [], ipBansShared: [{ ip: 'ip:abc', fps: 7 }], pending: [{ id: 'ap1', fp: 'f'.repeat(32), msg: 'انا مظلوم', at: NOW / 1000 - 3600, banned: true, violations: 1 }] });
    expect(f.some((x) => x.act?.type === 'guard.unban')).toBe(true);
    expect(f.some((x) => x.text.includes('CGNAT'))).toBe(true);
  });
});
