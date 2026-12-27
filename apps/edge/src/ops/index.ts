// «فريق التشغيل» (Safqa Ops) — I/O side: sensors, the AI engine (Omar's «Deepseek» Hub connection → Workers AI →
// rules), actions, state and the owner-only Hub routes. One small state blob in kstate (≤1 write per run).
// The DeepSeek key never leaves connections.ts (sealed; callConn redacts it from any response text).
import * as AP from '../autopilot';
import { aiBudgetLeft, track } from '../ai';
import { refreshProduct, type Ctx, type On } from '../catalog/api';
import { health } from '../catalog/ingest';
import { chatViaConn, findDeepseekConn, readDoc, usageFor } from '../connections';
import * as D1G from '../infra/d1guard';
import { sget, sput } from '../infra/state';
import { dbMode, isTursoPrimary } from '../infra/tursodb';
import { reviewAbuse } from '../abuse';
import { loadState as loadBrain } from '../brain';
import { type Env, cairoDay, fail, nowIso, parseJ, rateLimit, str, uid } from '../util';
import { ACTION_AR, type ActionType, AGENTS, type AgentId, abuseFacts, agentById, budgetLeft, catalogFacts, DAY_CAP, decide, type Fact, type Finding, type HotItem, type OpsAgentDef, parseReply, pickDue, type ProposedAction, prompt, RUN_AGENTS_OK, ruleFindings, sreFacts, triageFacts, validate, type WfRun } from './core';

type Deps = { needAdmin: (c: Ctx) => Promise<string>; body: (c: Ctx) => Promise<Record<string, unknown>> };

interface Run { id: string; agent: AgentId; at: string; ms: number; via: string; model: string; calls: number; findings: number; actions: number; approvals: number; dropped: number; summary: string; by: string; note?: string }
interface Done { id: string; at: string; agent: AgentId; type: ActionType; target: string; why: string; status: 'done' | 'failed' | 'undone'; note: string; by: string; undo?: Record<string, unknown> }
interface Approval { id: string; at: string; agent: AgentId; type: ActionType; target: string; why: string; title?: string; body?: string; key: string }
interface Issue { id: string; at: string; key: string; title: string; body: string; agent: AgentId; url?: string }
export interface OpsState {
  v: 1;
  settings: { enabled: boolean; auto: boolean; github: boolean; budget: number; rounds: number; agents: Record<AgentId, { on: boolean; every: number }> };
  day: string; calls: { deepseek: number; workersAi: number; rules: number };
  cooldownUntil?: number; lastAiErr?: string; lastRaw?: string;
  runs: Run[]; findings: Partial<Record<AgentId, Finding[]>>; summaries: Partial<Record<AgentId, { at: string; text: string; via: string }>>;
  actions: Done[]; approvals: Approval[]; issues: Issue[];
  last: Partial<Record<AgentId, number>>; used: Record<string, number>; rejected: Record<string, number>;
}
const KEY = 'ops:state';
const fresh = (): OpsState => ({
  v: 1, settings: { enabled: true, auto: true, github: false, budget: 60, rounds: 2, agents: Object.fromEntries(AGENTS.map((a) => [a.id, { on: true, every: a.every }])) as OpsState['settings']['agents'] },
  day: cairoDay(), calls: { deepseek: 0, workersAi: 0, rules: 0 }, runs: [], findings: {}, summaries: {}, actions: [], approvals: [], issues: [], last: {}, used: {}, rejected: {},
});
export async function loadOps(env: Env): Promise<OpsState> {
  const st = { ...fresh(), ...parseJ<Partial<OpsState>>(await sget(env, KEY).catch(() => null), {}) } as OpsState;
  st.settings = { ...fresh().settings, ...st.settings, agents: { ...fresh().settings.agents, ...(st.settings?.agents ?? {}) } };
  if (st.day !== cairoDay()) { st.day = cairoDay(); st.calls = { deepseek: 0, workersAi: 0, rules: 0 }; st.used = {}; }
  return st;
}
async function saveOps(env: Env, st: OpsState) {
  st.runs = st.runs.slice(0, 30); st.actions = st.actions.slice(0, 40); st.approvals = st.approvals.slice(0, 25); st.issues = st.issues.slice(0, 20);
  for (const [k, until] of Object.entries(st.rejected)) if (until < Date.now()) delete st.rejected[k];
  await sput(env, KEY, JSON.stringify(st));
}

// ------------------------------------------------------------------ AI engine: DeepSeek (Omar's key) → Workers AI → rules
export async function think(env: Env, st: OpsState, text: string): Promise<{ text: string; via: 'deepseek' | 'workers-ai'; model: string } | null> {
  const msgs = [{ role: 'system' as const, content: 'You are a precise site-reliability and catalog-quality operator. Think briefly (a few lines at most), then answer with one JSON object only — the reply must start with { and end with }.' }, { role: 'user' as const, content: text }];
  if (budgetLeft(st, st.settings.budget, cairoDay()) > 0 && (st.cooldownUntil ?? 0) < Date.now()) {
    const conn = await findDeepseekConn(env).catch(() => null);
    if (conn) {
      st.calls.deepseek++;
      // Ops reasoning over ~40 facts takes the free model longer than a chat reply: own 50 s timeout (the run is
      // background/owner-triggered, never on a visitor's request path). Same connection, same cap and redaction.
      // The free DeepSeek is a reasoning model: with 1500 tokens it spent them all thinking and the proxy returned the
      // reasoning instead of the JSON (2026-12-09). Ask for low reasoning effort and leave room for the answer; if the
      // proxy rejects the extra field (400) retry once without it.
      const c2 = { ...conn, timeoutMs: Math.max(conn.timeoutMs, 120_000) };
      let r = await chatViaConn(env, c2, msgs, 4000, 0.2, { reasoning: { effort: 'low' } }).catch(() => null);
      if (!r?.text && (await usageFor(env, conn.id).catch(() => null))?.lastStatus === 400) r = await chatViaConn(env, c2, msgs, 4000, 0.2).catch(() => null);
      if (r?.text) { st.lastAiErr = undefined; return { text: r.text, via: 'deepseek', model: r.model }; }
      const u = await usageFor(env, conn.id).catch(() => null);
      st.lastAiErr = `DeepSeek: ${u?.lastErr ?? 'رد فاضي'}`;
      if (u?.lastStatus === 429) st.cooldownUntil = Date.now() + 20 * 60_000; // provider said slow down → back off 20 min
    } else st.lastAiErr = 'مفيش ربط DeepSeek شغال في «الربط والمفاتيح» (لازم يكون مفعّل للوكلاء)';
  }
  if ((await aiBudgetLeft(env).catch(() => 0)) > 25) {
    for (const model of [env.CHAT_MODEL, env.CHAT_FALLBACK_MODEL].filter(Boolean)) {
      try {
        const r = (await env.AI.run(model as never, { messages: msgs, max_tokens: 1200, temperature: 0.2 } as never)) as { response?: unknown };
        const out = typeof r?.response === 'string' ? r.response : r?.response ? JSON.stringify(r.response) : '';
        await track(env, 'ops', Boolean(out));
        st.calls.workersAi++;
        if (out) return { text: out, via: 'workers-ai', model: String(model) };
      } catch { await track(env, 'ops', false); }
    }
  }
  return null;
}

// ------------------------------------------------------------------ sensors (read-only)
const UA = { 'user-agent': 'SafqaOps/1.0 (+https://safqaeg.pages.dev; self health check)' };
async function probe(name: string, url: string, ms = 8000, range?: string) {
  const t0 = Date.now();
  try { const r = await fetch(url, { headers: { ...UA, ...(range ? { range } : {}) }, signal: AbortSignal.timeout(ms) }); return { p: { name, ok: r.ok, status: r.status, ms: Date.now() - t0 }, r }; }
  catch { return { p: { name, ok: false, status: 0, ms: Date.now() - t0 }, r: null }; }
}
const q = async <T,>(env: Env, sql: string, ...b: unknown[]) => (await env.DB.prepare(sql).bind(...b).all<T>()).results ?? [];

async function hunterRuns(): Promise<WfRun[] | null> {
  try {
    const r = await fetch('https://api.github.com/repos/Omar08263/safqa-hunter/actions/runs?branch=safqa&per_page=40', { headers: { ...UA, accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const j = (await r.json()) as { workflow_runs?: WfRun[] };
    return (j.workflow_runs ?? []).map((x) => ({ name: x.name, event: x.event, status: x.status, conclusion: x.conclusion, created_at: x.created_at, updated_at: x.updated_at }));
  } catch { return null; }
}

type Sensed = { facts: Fact[]; data: Record<string, unknown>; targets: Set<string> };
async function senseSre(env: Env): Promise<Sensed> {
  const site = (env.SITE_URL || 'https://safqaeg.pages.dev').replace(/\/$/, '');
  const [home, hub, snap, runs] = await Promise.all([probe('site', `${site}/`), probe('hub', 'https://safqa-admin.pages.dev/', 6000), probe('snapshot', `${site}/demo/snapshot.json`, 8000, 'bytes=0-1023'), hunterRuns()]);
  await snap.r?.body?.cancel().catch(() => undefined); await home.r?.body?.cancel().catch(() => undefined); await hub.r?.body?.cancel().catch(() => undefined);
  let db: { level?: string; readPct?: number; writePct?: number; reads?: number; writes?: number; mode?: string } | null = null;
  try { const u = await D1G.usage(env); db = { level: u.level, readPct: u.readPct, writePct: u.writePct, reads: u.reads, writes: u.writes, mode: dbMode(env) }; } catch { db = { level: 'critical', mode: dbMode(env) }; }
  const api = { name: 'api', ok: db?.level !== 'critical', status: db?.level !== 'critical' ? 200 : 503, ms: 0 };
  let kvOk = true; try { await env.KV.get('ops:ping'); } catch { kvOk = false; }
  const errors = await q<{ msg: string; n: number }>(env, 'SELECT COALESCE(msg, kind) AS msg, COUNT(*) AS n FROM client_events WHERE at>? GROUP BY msg ORDER BY n DESC LIMIT 5', Date.now() - 3600_000).catch(() => []);
  const doc = await readDoc(env).catch(() => null);
  const conns = await Promise.all((doc?.items ?? []).filter((c) => c.purposes.includes('ai')).map(async (c) => { const u = await usageFor(env, c.id).catch(() => null); return { name: c.name, model: c.model, enabled: c.enabled, cap: c.dailyCap, calls: u?.calls ?? 0, errors: u?.errors ?? 0, lastStatus: (u?.lastStatus as number | null) ?? null, uses: c.uses }; }));
  const aiLeft = await aiBudgetLeft(env).catch(() => null);
  const b = await loadBrain(env).catch(() => null);
  const brain = b ? { lastTick: b.lastTick ?? null, findings: b.findings.map((f) => ({ sev: f.sev, title: f.title })) } : null;
  const probes = [home.p, hub.p, snap.p, api];
  const facts = sreFacts({ probes, db, kvOk, errors, runs, conns, aiLeft, brain }, Date.now());
  const byWf: Record<string, string> = {};
  for (const r of runs ?? []) byWf[r.name] ??= `${r.event}/${r.conclusion ?? r.status} ${r.created_at}`;
  return { facts, data: { probes, db, errors, hunterLatest: byWf, conns, aiLeft, brainPending: b?.pending.length ?? 0 }, targets: new Set() };
}

async function hotItems(env: Env): Promise<HotItem[]> {
  return isTursoPrimary(env)
    ? q<HotItem>(env, `SELECT p.id, p.title, p.med30, p.low, p.drop_pct, p.heat, COALESCE(p.checked_at, (SELECT MAX(o.updated_at) FROM offers o WHERE o.product_id=p.id)) AS checked_at,
        (SELECT MIN(o.price) FROM offers o WHERE o.product_id=p.id AND o.in_stock=1) AS price,
        (SELECT MAX(o.in_stock) FROM offers o WHERE o.product_id=p.id) AS in_stock,
        (SELECT COUNT(*) FROM offers o WHERE o.product_id=p.id) AS n_offers,
        (SELECT o.store FROM offers o WHERE o.product_id=p.id ORDER BY o.price LIMIT 1) AS store
        FROM products p ORDER BY p.heat DESC LIMIT 40`)
    : q<HotItem>(env, 'SELECT id, title, price, med30, low, drop_pct, heat, in_stock, checked_at, n_offers, store FROM catalog ORDER BY heat DESC LIMIT 40');
}
async function senseCatalog(env: Env): Promise<Sensed> {
  const [hot, drops, hl] = await Promise.all([
    hotItems(env).catch(() => [] as HotItem[]),
    q<{ product_id: string; pct: number; old: number; new: number; store: string | null }>(env, 'SELECT product_id, pct, old, new, store FROM drops WHERE at>? ORDER BY pct DESC LIMIT 30', new Date(Date.now() - 86400_000).toISOString()).catch(() => []),
    health(env).catch(() => null),
  ]);
  const titles = new Map(hot.map((h) => [h.id, h.title]));
  const dropsT = drops.map((d) => ({ ...d, title: titles.get(d.product_id) ?? null }));
  const stores = (hl?.stores ?? []).map((s) => ({ store: s.store, products: s.products, newestCheck: s.newestCheck, checked24h: s.checked24h, pausedUntil: s.pausedUntil }));
  const facts = catalogFacts(hot, dropsT, stores, Date.now());
  const targets = new Set([...hot.map((h) => h.id), ...drops.map((d) => d.product_id)]);
  return { facts, data: { hot: hot.slice(0, 25).map((h) => ({ id: h.id, t: h.title?.slice(0, 70), p: h.price, m30: h.med30, d: h.drop_pct, heat: Math.round(h.heat), s: h.store, stock: h.in_stock, chk: h.checked_at })), drops: drops.slice(0, 12), stores: stores.slice(0, 20) }, targets };
}
async function senseAbuse(env: Env): Promise<Sensed> {
  const now = Math.floor(Date.now() / 1000);
  const [banned, ids24, ev, pend, codes, ipShared] = await Promise.all([
    env.DB.prepare('SELECT COUNT(*) AS n FROM abuse_flags WHERE banned_until>?').bind(now).first<{ n: number }>().catch(() => null),
    env.DB.prepare('SELECT COUNT(*) AS n FROM guard_identities WHERE created_at>?').bind(now - 86400).first<{ n: number }>().catch(() => null),
    q<{ kind: string; n: number }>(env, 'SELECT kind, COUNT(*) AS n FROM abuse_events WHERE created_at>? GROUP BY kind ORDER BY n DESC LIMIT 8', now - 86400).catch(() => []),
    q<{ id: string; fp: string; msg: string; at: number; bu: number | null; v: number | null }>(env, "SELECT a.id, a.fp_hash AS fp, a.message AS msg, a.created_at AS at, f.banned_until AS bu, f.violations AS v FROM appeals a LEFT JOIN abuse_flags f ON f.fp_hash=a.fp_hash WHERE a.status='pending' ORDER BY a.created_at DESC LIMIT 8").catch(() => []),
    q<{ src: string; n: number }>(env, 'SELECT src, COUNT(*) AS n FROM access_codes WHERE created_at>? GROUP BY src', (now - 86400) * 1000).catch(() => []),
    q<{ ip: string; fps: number }>(env, "SELECT g.id AS ip, (SELECT COUNT(DISTINCT l.fp_hash) FROM identity_links l WHERE 'ip:' || l.ip_hash = g.id) AS fps FROM guard_identities g WHERE g.id LIKE 'ip:%' AND g.banned_until>? ORDER BY fps DESC LIMIT 5", now).catch(() => []),
  ]);
  const pending = pend.map((p) => ({ id: p.id, fp: p.fp, msg: p.msg ?? '', at: p.at > 1e12 ? Math.floor(p.at / 1000) : p.at, banned: (p.bu ?? 0) > now, violations: p.v ?? 0 }));
  const facts = abuseFacts(Date.now(), { bannedNow: banned?.n ?? 0, identities24: ids24?.n ?? 0, events24: ev, pending, codes24: codes, ipBansShared: ipShared.filter((x) => x.fps >= 3) });
  return { facts, data: { pendingAppeals: pending.map((p) => ({ fp: p.fp.slice(0, 12), banned: p.banned, v: p.violations })), events24: ev, codes24: codes }, targets: new Set(pending.map((p) => p.fp)) };
}
async function senseTriage(env: Env, st: OpsState): Promise<Sensed> {
  const items: { agent: string; sev: 'crit' | 'warn' | 'info'; title: string }[] = [];
  for (const a of AGENTS) if (a.id !== 'triage') for (const f of st.findings[a.id] ?? []) items.push({ agent: a.ar, sev: f.sev, title: `${f.title}${f.detail ? ` — ${f.detail.slice(0, 160)}` : ''}` });
  const b = await loadBrain(env).catch(() => null);
  for (const f of b?.findings ?? []) items.push({ agent: 'العقل الرئيسي', sev: f.sev, title: f.title });
  const order = { crit: 0, warn: 1, info: 2 } as const;
  items.sort((x, y) => order[x.sev] - order[y.sev]);
  return { facts: triageFacts(items), data: { openIssues: st.issues.map((i) => i.title), pendingApprovals: st.approvals.length }, targets: new Set() };
}
async function productDetail(env: Env, id: string) {
  const r = await env.DB.prepare('SELECT id, title, price, list_price, med30, low, drop_pct, store, url, n_offers, in_stock, checked_at, offers FROM catalog WHERE id=?').bind(str(id, 80)).first<Record<string, unknown>>().catch(() => null);
  if (!r) return { id, missing: true };
  const offers = parseJ<{ s?: string; p?: number; u?: string; st?: number }[]>(String(r.offers ?? '[]'), []).slice(0, 6).map((o) => ({ s: o.s, p: o.p, stock: o.st }));
  return { ...r, offers };
}

// ------------------------------------------------------------------ actions
async function execute(env: Env, a: { type: ActionType; target: string; title?: string; body?: string }, st: OpsState, agent: AgentId): Promise<{ ok: boolean; note: string; undo?: Record<string, unknown>; url?: string }> {
  switch (a.type) {
    case 'product.recheck': {
      const r = await env.DB.prepare('SELECT * FROM catalog WHERE id=?').bind(a.target).first<Record<string, unknown>>();
      if (!r) return { ok: false, note: 'المنتج مش موجود' };
      const out = await refreshProduct(env, r as never).catch(() => null);
      return out ? { ok: true, note: out.changed ? `السعر اتحدّث${out.drop ? ` (هبوط ${Math.round(out.drop)}%)` : ''}` : 'اتقرا تاني — السعر زي ما هو' } : { ok: true, note: 'المتجر مارجّعش سعر دلوقتي (اتسجّل وقت المحاولة)' };
    }
    case 'product.demote': {
      const r = await env.DB.prepare('SELECT heat FROM catalog WHERE id=?').bind(a.target).first<{ heat: number }>();
      if (!r) return { ok: false, note: 'المنتج مش موجود' };
      await env.DB.prepare(isTursoPrimary(env) ? 'UPDATE products SET heat=0 WHERE id=?' : 'UPDATE catalog SET heat=0 WHERE id=?').bind(a.target).run();
      return { ok: true, note: `اتنزّل من الواجهة (كان heat=${Math.round(r.heat)})`, undo: { heat: r.heat } };
    }
    case 'cache.purge': await AP.bustConfig(env); return { ok: true, note: 'اتمسح كاش الإعدادات' };
    case 'run_agent': {
      if (!RUN_AGENTS_OK.includes(a.target) || !AP.RUNNERS[a.target]) return { ok: false, note: 'وكيل مش مسموح' };
      const r = await AP.runAgent(env, a.target, true);
      return { ok: r.ok, note: `${a.target}: ${r.note}` };
    }
    case 'flag.off': {
      const row = await env.DB.prepare('SELECT enabled FROM flags WHERE key=?').bind(a.target).first<{ enabled: number }>();
      if (!row) return { ok: false, note: 'الميزة مش موجودة' };
      await AP.setFlag(env, `agent:ops:${agent}`, a.target, { enabled: false }); await AP.bustConfig(env);
      return { ok: true, note: `اتقفلت «${a.target}»`, undo: { enabled: Boolean(row.enabled) } };
    }
    case 'guard.unban': await reviewAbuse(env, a.target, 'unban'); return { ok: true, note: 'اترفع الحظر' };
    case 'guard.path_clear': await reviewAbuse(env, a.target, 'path-clear'); return { ok: true, note: 'اتفك قفل المسار' };
    case 'github.issue': {
      const link = issueLink(a.title ?? a.target, a.body ?? '');
      if (!env.GITHUB_TOKEN) return { ok: true, note: 'مفيش GITHUB_TOKEN — افتح اللينك وابعتها بنفسك', url: link };
      const r = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO || 'Omar08263/safqa'}/issues`, { method: 'POST', signal: AbortSignal.timeout(10_000), headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', ...UA, 'content-type': 'application/json' }, body: JSON.stringify({ title: `[ops] ${a.title}`, body: `${a.body}\n\n— filed by Safqa Ops (${agent}), approved by the owner`, labels: ['ops'] }) }).catch(() => null);
      const url = r?.ok ? ((await r.json()) as { html_url?: string }).html_url : undefined;
      return url ? { ok: true, note: 'اتفتحت', url } : { ok: true, note: 'GitHub رفض — افتح اللينك', url: link };
    }
  }
}
export const issueLink = (title: string, body: string) => `https://github.com/Omar08263/safqa/issues/new?${new URLSearchParams({ title: `[ops] ${title}`, body: `${body}\n\n— drafted by Safqa Ops (فريق التشغيل)`, labels: 'ops' }).toString()}`;
async function undo(env: Env, d: Done): Promise<boolean> {
  if (d.type === 'product.demote' && d.undo) { await env.DB.prepare(isTursoPrimary(env) ? 'UPDATE products SET heat=? WHERE id=?' : 'UPDATE catalog SET heat=? WHERE id=?').bind(Number(d.undo.heat ?? 0), d.target).run(); return true; }
  if (d.type === 'flag.off' && d.undo) { await AP.setFlag(env, 'agent:ops', d.target, { enabled: Boolean(d.undo.enabled) }); await AP.bustConfig(env); return true; }
  return false;
}

// ------------------------------------------------------------------ one agent run
const actKey = (a: ProposedAction) => `${a.type}:${a.target}`;
export async function runOps(env: Env, id: AgentId, by = 'cron', st0?: OpsState): Promise<{ st: OpsState; run: Run }> {
  const st = st0 ?? (await loadOps(env));
  const agent = agentById(id) as OpsAgentDef;
  const t0 = Date.now();
  const sensed = id === 'sre' ? await senseSre(env) : id === 'catalog' ? await senseCatalog(env) : id === 'abuse' ? await senseAbuse(env) : await senseTriage(env, st);
  const { facts, targets } = sensed;
  const data = { ...sensed.data };
  const at = nowIso();
  let via = 'rules', model = 'rules', calls = 0, summary = '', dropped = 0, parsed = false;
  let findings: Finding[] = [];
  let proposed: ProposedAction[] = [];
  const calm = !facts.some((f) => f.sev !== 'info') && id !== 'sre';
  for (let round = 1; !calm && round <= st.settings.rounds; round++) {
    const out = await think(env, st, prompt(agent, facts, data, round, st.settings.rounds));
    if (!out) break;
    calls++; via = out.via; model = out.model;
    const rep = parseReply(out.text);
    st.lastRaw = `${agent.id}/${out.via}: ${out.text.slice(0, 1200)}`;
    if (!rep) { dropped++; continue; }
    if (rep.need.length && round < st.settings.rounds) {
      for (const n of rep.need) if (agent.extra.includes(n.tool) && n.tool === 'product.detail') { const pid = String(n.args.id ?? ''); if (targets.has(pid)) data[`product.detail:${pid}`] = await productDetail(env, pid); }
      continue;
    }
    const v = validate(agent, rep, facts, targets, via, at);
    findings = v.findings; proposed = v.actions; dropped += v.dropped; summary = rep.summary; parsed = true;
    break;
  }
  const covered = new Set(findings.flatMap((f) => f.refs));
  findings = [...findings, ...ruleFindings(id, facts, at, covered)];
  if (via === 'rules') st.calls.rules++;
  // No usable model answer (no AI, or unparseable twice) → the rule sensors' own reversible suggestions still apply.
  if (!parsed) proposed = facts.map((f) => f.act).filter((x): x is ProposedAction => Boolean(x));
  if (!summary) summary = findings.length ? `${findings.filter((f) => f.sev === 'crit').length} حرج و${findings.filter((f) => f.sev === 'warn').length} تنبيه.` : 'كله تمام في الحتة دي.';
  // act
  let acted = 0, queued = 0;
  const seen = new Set<string>();
  for (const a of proposed) {
    const k = actKey(a);
    if (seen.has(k)) continue; seen.add(k);
    if (st.approvals.some((x) => x.key === k)) continue;
    if (a.type === 'github.issue' && st.issues.some((i) => i.key === a.target)) continue;
    const d = decide(a, { auto: st.settings.auto, usedToday: st.used[a.type] ?? 0, usedThisRun: acted + queued, recentlyRejected: (st.rejected[k] ?? 0) > Date.now() });
    if (d === 'skip') continue;
    if (d === 'approve') {
      st.approvals.unshift({ id: uid('oa_'), at, agent: id, type: a.type, target: a.target, why: a.why, title: a.title, body: a.body, key: k });
      if (a.type === 'github.issue') st.issues.unshift({ id: uid('oi_'), at, key: a.target, title: a.title ?? a.target, body: a.body ?? '', agent: id });
      queued++; continue;
    }
    const r = await execute(env, a, st, id).catch((e) => ({ ok: false, note: String((e as Error).message ?? e).slice(0, 120) } as { ok: boolean; note: string; undo?: Record<string, unknown> }));
    st.used[a.type] = (st.used[a.type] ?? 0) + 1;
    st.actions.unshift({ id: uid('od_'), at, agent: id, type: a.type, target: a.target, why: a.why, status: r.ok ? 'done' : 'failed', note: r.note, by: `agent:${id}`, undo: r.undo });
    acted++;
  }
  st.findings[id] = findings.slice(0, 14);
  st.summaries[id] = { at, text: summary, via };
  st.last[id] = Date.now();
  const run: Run = { id: uid('or_'), agent: id, at, ms: Date.now() - t0, via, model, calls, findings: findings.length, actions: acted, approvals: queued, dropped, summary, by, note: !calm && !parsed ? (via === 'rules' ? st.lastAiErr : 'رد الموديل ماكانش JSON سليم — اتطبقت القواعد') : undefined };
  st.runs.unshift(run);
  await saveOps(env, st);
  if (findings.some((f) => f.sev === 'crit') || acted) await AP.opsLog(env, `ops:${id}`, 'ops_run', `${agent.emoji} ${agent.ar}: ${summary.slice(0, 180)}`, { via, findings: findings.length, acted, queued }, findings.some((f) => f.sev === 'crit') ? 'warn' : 'info').catch(() => undefined);
  return { st, run };
}

/** Cron hook (brain cron, every 15 min): run at most ONE due agent per tick. */
export async function opsTick(env: Env) {
  const st = await loadOps(env);
  if (!st.settings.enabled) return null;
  const id = pickDue(st.settings.agents, st.last as Record<string, number>, Date.now());
  if (!id) return null;
  return (await runOps(env, id, 'cron', st)).run;
}

// ------------------------------------------------------------------ Hub routes (owner only)
export function registerOps(on: On, d: Deps) {
  on('GET', '/api/v2/hub/ops', async (c) => {
    await d.needAdmin(c);
    const st = await loadOps(c.env);
    const conn = await findDeepseekConn(c.env).catch(() => null);
    const use = conn ? await usageFor(c.env, conn.id).catch(() => null) : null;
    return {
      ...st,
      agents: AGENTS.map((a) => ({ id: a.id, ar: a.ar, emoji: a.emoji, role: a.role, actions: a.actions.map((x) => ({ id: x, ar: ACTION_AR[x] })), cfg: st.settings.agents[a.id], last: st.last[a.id] ? new Date(st.last[a.id]!).toISOString() : null, summary: st.summaries[a.id] ?? null })),
      engine: { deepseek: conn ? { name: conn.name, model: conn.model, cap: conn.dailyCap, uses: conn.uses, today: use?.calls ?? 0, errors: use?.errors ?? 0, lastStatus: use?.lastStatus ?? null } : null, budgetLeft: budgetLeft(st, st.settings.budget, cairoDay()), cooldownUntil: st.cooldownUntil && st.cooldownUntil > Date.now() ? new Date(st.cooldownUntil).toISOString() : null, workersAiLeft: await aiBudgetLeft(c.env).catch(() => null), github: Boolean(c.env.GITHUB_TOKEN) },
      caps: DAY_CAP, actionAr: ACTION_AR,
      issues: st.issues.map((i) => ({ ...i, link: i.url ?? issueLink(i.title, i.body) })),
    };
  });
  on('POST', '/api/v2/hub/ops/run', async (c) => {
    const who = await d.needAdmin(c);
    if (!(await rateLimit(c.env, `opsrun:${who}`, 20, 3600))) fail(429, 'rate_limited', 'استنى شوية');
    const id = str((await d.body(c)).agent, 20) as AgentId;
    if (!agentById(id)) fail(400, 'bad_agent', 'وكيل مش معروف');
    const { run } = await runOps(c.env, id, who);
    return { ok: true, run };
  });
  on('POST', '/api/v2/hub/ops/settings', async (c) => {
    const who = await d.needAdmin(c);
    const b = await d.body(c);
    const st = await loadOps(c.env);
    for (const k of ['enabled', 'auto', 'github'] as const) if (typeof b[k] === 'boolean') st.settings[k] = b[k] as boolean;
    if (b.budget != null) st.settings.budget = Math.max(0, Math.min(1000, Math.round(Number(b.budget) || 0)));
    if (b.rounds != null) st.settings.rounds = Math.max(1, Math.min(3, Math.round(Number(b.rounds) || 2)));
    const ag = (b.agents ?? {}) as Record<string, { on?: unknown; every?: unknown }>;
    for (const a of AGENTS) {
      const x = ag[a.id]; if (!x) continue;
      if (typeof x.on === 'boolean') st.settings.agents[a.id].on = x.on;
      if (x.every != null) st.settings.agents[a.id].every = Math.max(30, Math.min(1440, Math.round(Number(x.every) || a.every)));
    }
    await saveOps(c.env, st);
    await AP.opsLog(c.env, who, 'ops_settings', '🛠️ إعدادات فريق التشغيل اتغيّرت', st.settings, 'info').catch(() => undefined);
    return { ok: true, settings: st.settings };
  });
  on('POST', '/api/v2/hub/ops/approvals/:id', async (c) => {
    const who = await d.needAdmin(c);
    const decision = str((await d.body(c)).decision, 10);
    const st = await loadOps(c.env);
    const p = st.approvals.find((x) => x.id === c.p[0]);
    if (!p) fail(404, 'not_found', 'مش موجودة');
    st.approvals = st.approvals.filter((x) => x.id !== p!.id);
    if (decision !== 'apply') {
      st.rejected[p!.key] = Date.now() + 7 * 86400_000;
      if (p!.type === 'github.issue') st.issues = st.issues.filter((i) => i.key !== p!.target);
      await saveOps(c.env, st);
      await AP.opsLog(c.env, who, 'ops_reject', `🛠️ المالك رفض: ${ACTION_AR[p!.type]} ${p!.target}`, p, 'info').catch(() => undefined);
      return { ok: true, skipped: true };
    }
    if ((st.used[p!.type] ?? 0) >= DAY_CAP[p!.type]) fail(429, 'cap', 'وصلنا الحد اليومي للإجراء ده');
    const r = await execute(c.env, p!, st, p!.agent);
    st.used[p!.type] = (st.used[p!.type] ?? 0) + 1;
    st.actions.unshift({ id: uid('od_'), at: nowIso(), agent: p!.agent, type: p!.type, target: p!.target, why: p!.why, status: r.ok ? 'done' : 'failed', note: r.note, by: who, undo: r.undo });
    if (p!.type === 'github.issue') { const i = st.issues.find((x) => x.key === p!.target); if (i && r.url && !r.url.includes('/issues/new')) i.url = r.url; }
    await saveOps(c.env, st);
    await AP.opsLog(c.env, who, 'ops_apply', `🛠️ المالك وافق: ${ACTION_AR[p!.type]} ${p!.target} — ${r.note}`, p, r.ok ? 'ok' : 'warn').catch(() => undefined);
    return { ok: r.ok, note: r.note, url: r.url };
  });
  on('POST', '/api/v2/hub/ops/undo/:id', async (c) => {
    const who = await d.needAdmin(c);
    const st = await loadOps(c.env);
    const x = st.actions.find((y) => y.id === c.p[0]);
    if (!x || x.status !== 'done') fail(404, 'not_found', 'مفيش حاجة ترجع');
    if (!(await undo(c.env, x!))) fail(400, 'no_undo', 'الإجراء ده مالوش رجوع (زي إعادة قراءة سعر)');
    x!.status = 'undone'; x!.note = `رجّعه ${who}`;
    await saveOps(c.env, st);
    await AP.opsLog(c.env, who, 'ops_undo', `🛠️↩️ ${ACTION_AR[x!.type]} ${x!.target}`, x, 'info').catch(() => undefined);
    return { ok: true };
  });
}
