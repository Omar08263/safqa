// Typed tool registry for the AI organisation. Three tiers:
//   read     — D1 reads (memoised where they scan), SafqaBot page fetch (robots.txt honoured, honest UA, no evasion).
//   auto     — reversible writes an agent may do alone, server-side re-verified, rate-limited per day (and, for the
//              ones marked critic, only after «الناقد» agrees). Site changes go through owner_changes so they can be rolled back.
//   approval — money, bans, deleting user data, Telegram autopost, merging PRs, security settings, live site edits:
//              they only ever create a proposal in the Hub; the owner decides.
// Every call is logged to org_actions by the engine (agent, inputs, result, ms, model).
import { verifyDeal, pageSignals, proposeChange, applyChange } from '../owner-tools';
import { robotsOk, UA } from '../catalog/api';
import { cached } from './reads';
import { safeFetch } from '../security/outbound';
import * as Ntfy from '../systems/ntfy';
import { systemOn } from '../systems/registry';
import { open } from '../security/crypto';
import { isTursoPrimary } from '../infra/tursodb';
import { cairoDay, type Env, nowIso, str, uid } from '../util';
import { AGENTS } from './agents';
import { MCP_ROLE_PROFILES } from './mcp-roles';
import { IMAGE_MODEL, type Usage } from './providers';

export type ToolTier = 'read' | 'auto' | 'approval';
export interface ToolOut { ok: boolean; note: string; data?: unknown }
export interface OrgChatMessage { id: string; at: string; author: string; role: 'owner' | 'agent'; text: string }
export interface AgentControl {
  agents: { id: string; ar: string; emoji: string; enabled: boolean; status: string; runsToday: number }[];
  queueAgent: (id: string, title: string, detail: string) => Promise<ToolOut>;
  setAgentEnabled: (id: string, enabled: boolean) => ToolOut;
}
export interface ToolCtx { env: Env; agent: string; actorId?: string; use: Usage; github?: { key: string | null; repo: string } | null; chat?: OrgChatMessage[]; dm?: DmState; teams?: TeamState; control?: AgentControl }
export function appendChatMessage(messages: OrgChatMessage[], author: string, role: OrgChatMessage['role'], rawText: unknown, cap = 120): OrgChatMessage | null {
  const text = String(rawText ?? '').replaceAll(String.fromCharCode(0), '').trim().slice(0, 1500);
  if (!text) return null;
  const item: OrgChatMessage = { id: uid('chat_'), at: nowIso(), author: String(author || 'وكيل').replace(/[<>]/g, '').slice(0, 40), role, text };
  messages.push(item);
  if (messages.length > cap) messages.splice(0, messages.length - cap);
  return item;
}

// ---------------------------------------------------------------------------
// Agents' Hall upgrade (Omar's order 2026-12-06, DS-Bot-inspired): bot-to-bot DM
// threads + task team rooms with a leader, stored in OrgDO storage (zero Turso
// reads/writes — same pattern as the main room chat in rt.chat).
export interface DmThreadMeta { id: string; parties: [string, string]; createdAt: string; lastAt: string; count: number }
export interface DmState { index: DmThreadMeta[]; msgs: Record<string, OrgChatMessage[]>; dirty: Set<string> }
export interface TeamRoomMeta { id: string; title: string; leader: string; members: string[]; taskId?: string; status: 'open' | 'closed'; createdAt: string; closedAt?: string; summary?: string; count: number }
export interface TeamState { index: TeamRoomMeta[]; msgs: Record<string, OrgChatMessage[]>; dirty: Set<string> }
export const freshDmState = (): DmState => ({ index: [], msgs: {}, dirty: new Set() });
export const freshTeamState = (): TeamState => ({ index: [], msgs: {}, dirty: new Set() });
export const DM_MAX_THREADS = 40;
export const DM_MSG_CAP = 60;
export const TEAM_MAX_ROOMS = 20;
export const TEAM_MSG_CAP = 80;
export const TEAM_MAX_MEMBERS = 8;
/** Room-communication tools: reads stay available while the org is stopped, like team.chat. */
export const isRoomTool = (id: string) => id === 'team.chat' || id === 'team.dm' || id === 'team.room';
/** A DM/team participant identity: an org agent, an MCP role profile, or the owner. */
export const knownActor = (id: string) => id === 'owner' || AGENTS.some((a) => a.id === id) || MCP_ROLE_PROFILES.some((r) => r.id === id);
export const actorName = (id: string) => AGENTS.find((a) => a.id === id)?.ar ?? MCP_ROLE_PROFILES.find((r) => r.id === id)?.ar ?? (id === 'owner' ? 'المالك' : id);
/** Owner + deputy may read DM/team rooms for oversight; only parties/members may send. */
const OVERSIGHT = new Set(['owner', 'deputy']);
const callerId = (c: ToolCtx) => c.actorId ?? (c.agent.startsWith('mcp:') ? c.agent.slice(4) : c.agent);
const pairKey = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);
/** Content-free room signal for instant-presence polling: last message id/time + count ONLY — never text, never author. */
export function roomSignal(messages: OrgChatMessage[]) {
  const last = messages[messages.length - 1];
  return { lastId: last?.id ?? null, lastAt: last?.at ?? null, total: messages.length };
}
export interface Tool {
  id: string; ar: string; tier: ToolTier; desc: string; args: string; perDay: number; critic?: boolean;
  run?: (c: ToolCtx, a: Record<string, any>) => Promise<ToolOut>;
  /** approval tools: what happens when the owner presses «وافق» */
  apply?: (env: Env, who: string, a: Record<string, any>, gh?: { key: string | null; repo: string } | null) => Promise<ToolOut>;
}

const n = (v: unknown, lo: number, hi: number, d: number) => { const x = Math.round(Number(v)); return Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : d; };
const DEAL_COLS = 'id, title, title_ar, image, price, list_price, med30, low, drop_pct, store, url, in_stock, checked_at, updated_at';
type DealRow = { id: string; title: string; title_ar: string | null; image: string | null; price: number | null; list_price: number | null; med30: number | null; low: number | null; drop_pct: number | null; store: string | null; url: string | null; in_stock: number; checked_at: string | null; updated_at: string };
const brief = (r: DealRow) => ({ id: r.id, title: (r.title_ar || r.title).slice(0, 90), price: r.price, med30: r.med30, low: r.low, list: r.list_price, drop: r.drop_pct, store: r.store });

/**
 * Verified deal candidates from TWO indexed, LIMITed reads (catalog_drop_at partial index + catalog_heat) — ≈120 rows,
 * never a catalog scan — cached 20 min in DO memory. Same verifyDeal() rules as «صيد اليوم» (real discount vs 30-day median).
 */
async function candidates(env: Env): Promise<DealRow[]> {
  return cached('org:cands', 20 * 60, async () => {
    const since = new Date(Date.now() - 7 * 86400_000).toISOString();
    const [a, b] = await Promise.all([
      env.DB.prepare(`SELECT ${DEAL_COLS}, heat, views, n_offers FROM catalog WHERE drop_at > ? ORDER BY drop_at DESC LIMIT 70`).bind(since).all<DealRow>(),
      env.DB.prepare(`SELECT ${DEAL_COLS}, heat, views, n_offers FROM catalog ORDER BY heat DESC LIMIT 50`).all<DealRow>(),
    ]);
    const seen = new Set<string>();
    return [...a.results, ...b.results].filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
  });
}
export async function verifiedDeals(env: Env, limit: number) {
  const out: { id: string; title: string; image: string | null; price: number; old: number; pct: number; store: string | null; url: string | null; why: string; score: number }[] = [];
  const seen = new Set<string>();
  for (const r of await candidates(env)) {
    const v = verifyDeal(r);
    if (!v.ok) continue;
    const key = (r.title_ar || r.title).slice(0, 28);
    if (seen.has(key)) continue; seen.add(key);
    const x = r as DealRow & { heat?: number; views?: number; n_offers?: number };
    out.push({ id: r.id, title: (r.title_ar || r.title).slice(0, 120), image: r.image, price: r.price!, old: Math.round(r.med30 ?? r.list_price ?? r.price!), pct: v.real!, store: r.store, url: r.url, why: v.why.join(' · '), score: (v.real! > 60 ? 50 : v.real!) * 1.2 + Math.log1p((x.views ?? 0)) * 6 + Math.log1p(x.heat ?? 0) * 4 + ((x.n_offers ?? 0) > 1 ? 5 : 0) });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

async function ghApi(gh: { key: string | null; repo: string } | null | undefined, env: Env, path: string, init: RequestInit = {}) {
  if (!gh?.key) throw new Error('مفيش توكن GitHub متضاف في صفحة الفريق');
  const tok = await open(env.FIELD_KEYS, 'org-github', gh.key);
  const r = await fetch(`https://api.github.com/repos/${gh.repo}${path}`, { signal: AbortSignal.timeout(15_000), ...init, headers: { authorization: `Bearer ${tok}`, accept: 'application/vnd.github+json', 'user-agent': 'SafqaOrg/1.0', 'content-type': 'application/json', ...(init.headers ?? {}) } });
  const j = (await r.json().catch(() => ({}))) as Record<string, any>;
  if (!r.ok) throw new Error(`GitHub ${r.status}: ${String(j.message ?? '').slice(0, 100)}`);
  return j;
}
const b64utf8 = (s: string) => btoa(Array.from(new TextEncoder().encode(s), (b) => String.fromCharCode(b)).join(''));

export const TOOLS: Tool[] = [
  // ------------------------------------------------------------------ read
  { id: 'deals.hot', ar: 'أحسن العروض المتأكد منها', tier: 'read', perDay: 400, desc: 'Top verified real deals (real discount vs 30-day median).', args: '{"limit":6}',
    run: async (c, a) => { const d = await verifiedDeals(c.env, n(a.limit, 1, 10, 6)); return { ok: true, note: `${d.length} عرض متأكد منه`, data: d.map(({ score, image, ...x }) => x) }; } },
  { id: 'deals.search', ar: 'بحث في المنتجات', tier: 'read', perDay: 300, desc: 'Search the catalog by text (3+ letters).', args: '{"q":"iphone 15","limit":6}',
    run: async (c, a) => {
      const q = str(a.q, 60).replace(/["*]/g, ' ').trim();
      if (q.length < 3) return { ok: false, note: 'كلمة البحث قصيرة' };
      // Turso-primary: catalog is a VIEW (no rowid) — FTS join impossible; LIKE instead.
      const rows = (await (isTursoPrimary(c.env)
        ? c.env.DB.prepare(`SELECT ${DEAL_COLS} FROM catalog WHERE (title LIKE ? OR title_ar LIKE ?) LIMIT ?`).bind(`%${q}%`, `%${q}%`, n(a.limit, 1, 10, 6))
        : c.env.DB.prepare(`SELECT ${DEAL_COLS.split(', ').map((x) => `c.${x}`).join(', ')} FROM catalog_fts f JOIN catalog c ON c.rowid=f.rowid WHERE catalog_fts MATCH ? LIMIT ?`).bind(`"${q}"`, n(a.limit, 1, 10, 6))
      ).all<DealRow>().catch(() => ({ results: [] as DealRow[] }))).results;
      return { ok: true, note: `${rows.length} نتيجة`, data: rows.map(brief) };
    } },
  { id: 'deals.verify', ar: 'التحقق من خصم', tier: 'read', perDay: 400, desc: 'Check if one product discount is real (fake-discount detector).', args: '{"id":"<product id>"}',
    run: async (c, a) => {
      const r = await c.env.DB.prepare(`SELECT ${DEAL_COLS} FROM catalog WHERE id=?`).bind(str(a.id, 80)).first<DealRow>();
      if (!r) return { ok: false, note: 'المنتج مش موجود' };
      const v = verifyDeal(r);
      return { ok: true, note: v.ok ? `حقيقي: ${v.why.join(' · ')}` : `مش حقيقي: ${v.why.join(' · ')}`, data: { ...brief(r), verdict: v } };
    } },
  { id: 'deals.suspicious', ar: 'خصومات مشكوك فيها', tier: 'read', perDay: 60, desc: 'Products whose "before" price looks inflated or whose discount is extreme.', args: '{}',
    run: async (c) => {
      const rows = (await candidates(c.env)).filter((r) => (r.drop_pct ?? 0) >= 40 || (r.list_price && r.med30 && r.list_price > r.med30 * 1.8));
      const flagged = rows.map((r) => ({ ...brief(r), verdict: verifyDeal(r) })).filter((x) => !x.verdict.ok || x.verdict.why.some((w) => w.includes('⚠️'))).slice(0, 12);
      return { ok: true, note: `${flagged.length} خصم محتاج مراجعة`, data: flagged };
    } },
  { id: 'stats.overview', ar: 'أرقام الموقع', tier: 'read', perDay: 300, desc: 'Site KPIs: catalog size, real drops 24h, opted-in subscribers, pending owner decisions.', args: '{}',
    run: async (c) => {
      const s = await cached('org:stats', 3600, async () => {
        const day = new Date(Date.now() - 86400_000).toISOString();
        const [cat, drops, subs] = await Promise.all([
          c.env.DB.prepare(isTursoPrimary(c.env) ? 'SELECT COUNT(*) n FROM products' : 'SELECT MAX(rowid) n FROM catalog').first<{ n: number }>(), // catalog size (Turso catalog is a VIEW without rowid — count the split products table)
          c.env.DB.prepare('SELECT COUNT(*) n FROM drops WHERE at > ?').bind(day).first<{ n: number }>().catch(() => null), // drops_at index range
          c.env.DB.prepare("SELECT COUNT(*) n FROM notif_prefs WHERE opted_in=1 AND mode<>'off'").first<{ n: number }>().catch(() => null), // small table
        ]);
        return { catalog: cat?.n ?? 0, drops24h: drops?.n ?? 0, optedIn: subs?.n ?? 0, at: nowIso() };
      });
      const pending = await c.env.DB.prepare("SELECT COUNT(*) n FROM org_proposals WHERE status='pending'").first<{ n: number }>().catch(() => null);
      return { ok: true, note: `${s.catalog} منتج · ${s.drops24h} نزول سعر في 24 ساعة · ${s.optedIn} مشترك`, data: { ...s, pendingDecisions: pending?.n ?? 0 } };
    } },
  { id: 'store.fetch', ar: 'قراءة صفحة متجر (SafqaBot)', tier: 'read', perDay: 20, desc: 'Fetch one public store page as SafqaBot (robots.txt honoured) and extract title/promos.', args: '{"url":"https://..."}',
    run: async (c, a) => {
      let u: URL; try { u = new URL(str(a.url, 400)); } catch { return { ok: false, note: 'رابط مش صحيح' }; }
      if (!(await robotsOk(c.env, u))) return { ok: false, note: 'robots.txt مانع — مش هنقرأها' };
      const r = await safeFetch(u.toString(), { headers: { 'user-agent': UA, accept: 'text/html' } });
      if (!r || !r.ok) return { ok: false, note: `المتجر رد ${r?.status ?? 'مفيش رد'} — بنقف (مش بنتحايل)` };
      const html = (await r.text()).slice(0, 300_000);
      const sig = pageSignals(html);
      return { ok: true, note: sig.title || 'اتقرت', data: { title: sig.title, desc: sig.desc, promo: sig.promo.slice(0, 10) } };
    } },
  { id: 'board.read', ar: 'لوحة المهام', tier: 'read', perDay: 400, desc: 'Open tasks on the shared board.', args: '{}',
    run: async (c) => ({ ok: true, note: 'اللوحة', data: (await c.env.DB.prepare("SELECT id, agent, title, status, at FROM org_tasks WHERE status IN ('todo','doing','queued') ORDER BY at DESC LIMIT 20").all()).results }) },
  { id: 'agents.status', ar: 'حالة الوكلاء', tier: 'read', perDay: 200, desc: 'Read each Safqa agent status, enabled state and runs today.', args: '{}',
    run: async (c) => ({ ok: true, note: `${c.control?.agents.length ?? 0} وكيل`, data: c.control?.agents ?? [] }) },
  { id: 'faq.gaps', ar: 'أسئلة المستخدمين اللي ملهاش رد كويس', tier: 'read', perDay: 60, desc: 'Recent user questions the site AI could not answer well.', args: '{}',
    run: async (c) => ({ ok: true, note: 'أسئلة', data: await cached('org:faq', 3600, async () => (await c.env.DB.prepare('SELECT input, at FROM agent_logs WHERE at > ? AND fallback=1 ORDER BY at DESC LIMIT 15').bind(new Date(Date.now() - 2 * 86400_000).toISOString()).all()).results) }) }, // agent_logs_at index range
  { id: 'community.recent', ar: 'آخر رسائل المجتمع والعقوبات', tier: 'read', perDay: 100, desc: 'Latest community messages and penalties (for moderation review).', args: '{}',
    run: async (c) => {
      const since = new Date(Date.now() - 86400_000).toISOString();
      const [msgs, pens] = await Promise.all([
        c.env.DB.prepare("SELECT id, room_id, author_id, substr(text,1,200) text FROM messages WHERE agent_id IS NULL AND system=0 AND status='visible' ORDER BY rowid DESC LIMIT 25").all().catch(() => ({ results: [] })),
        c.env.DB.prepare('SELECT user_id, action, reason, created_at FROM penalties ORDER BY rowid DESC LIMIT 15').all<{ created_at: string }>().then((r) => ({ results: r.results.filter((x) => x.created_at > since) })).catch(() => ({ results: [] })),
      ]);
      return { ok: true, note: `${msgs.results.length} رسالة · ${pens.results.length} عقوبة`, data: { messages: msgs.results, penalties: pens.results } };
    } },

  { id: 'events.recent', ar: 'آخر أحداث التشغيل', tier: 'read', perDay: 200, desc: 'Latest operations/audit events (deploys, flags, agent actions).', args: '{"limit":15}',
    run: async (c, a) => ({ ok: true, note: 'أحداث', data: (await c.env.DB.prepare('SELECT at, actor, kind, title, severity FROM ops_audit ORDER BY id DESC LIMIT ?').bind(n(a.limit, 1, 30, 15)).all()).results }) },
  { id: 'proposals.list', ar: 'الاقتراحات المستنية موافقة المالك', tier: 'read', perDay: 300, desc: 'Pending owner proposals (read-only; only the owner approves in the Hub).', args: '{}',
    run: async (c) => ({ ok: true, note: 'اقتراحات', data: (await c.env.DB.prepare("SELECT id, at, agent, tool, title, why FROM org_proposals WHERE status='pending' ORDER BY at DESC LIMIT 20").all()).results }) },
  { id: 'stores.list', ar: 'المتاجر', tier: 'read', perDay: 100, desc: 'Stores Safqa tracks (small table).', args: '{}',
    run: async (c) => ({ ok: true, note: 'متاجر', data: await cached('org:stores', 6 * 3600, async () => (await c.env.DB.prepare('SELECT * FROM stores LIMIT 60').all()).results) }) },

  // ------------------------------------------------------------------ auto (reversible, capped)
  { id: 'board.task', ar: 'توزيع مهمة على وكيل', tier: 'auto', perDay: 30, desc: 'Assign a task on the shared board to another agent.', args: '{"agent":"hunter","title":"...","detail":"..."}',
    run: async (c, a) => {
      const { AGENTS } = await import('./agents');
      const to = AGENTS.find((x) => x.id === a.agent && x.id !== c.agent);
      if (!to) return { ok: false, note: 'الوكيل مش موجود' };
      const id = uid('ot_');
      await c.env.DB.prepare('INSERT INTO org_tasks (id,at,by_agent,agent,title,detail,status,updated_at) VALUES (?,?,?,?,?,?,?,?)').bind(id, nowIso(), c.agent, to.id, str(a.title, 160), str(a.detail, 600), 'todo', nowIso()).run();
      return { ok: true, note: `مهمة لـ${to.ar}: ${str(a.title, 80)}`, data: { id } };
    } },
  { id: 'agents.run', ar: 'تشغيل وكيل بمهمة', tier: 'auto', perDay: 20, desc: 'Queue one enabled Safqa agent with a task; respects the global stop switch, per-agent status and daily limits.', args: '{"agent":"hunter","title":"...","detail":"..."}',
    run: async (c, a) => c.control ? c.control.queueAgent(str(a.agent, 40), str(a.title, 160), str(a.detail, 600)) : { ok: false, note: 'التحكم مش متاح' } },
  { id: 'agents.configure', ar: 'تشغيل أو إيقاف وكيل', tier: 'auto', perDay: 20, desc: 'Enable or disable one Safqa agent. Cannot override the global stop switch.', args: '{"agent":"hunter","enabled":true}',
    run: async (c, a) => typeof a.enabled === 'boolean' && c.control ? c.control.setAgentEnabled(str(a.agent, 40), a.enabled) : { ok: false, note: 'حدد agent و enabled بوضوح' } },
  { id: 'team.chat', ar: 'دردشة رِواق الوكلاء', tier: 'auto', perDay: 300, desc: 'Read recent shared-room messages with action=read or post a message with action=send and message. Requires an execution-enabled token.', args: '{"action":"read","message":"optional; required for send"}',
    run: async (c, a) => {
      const messages = c.chat ?? [];
      if (a.action === 'read') return { ok: true, note: `${Math.min(messages.length, 40)} رسالة`, data: messages.slice(-40) };
      if (a.action !== 'send') return { ok: false, note: 'action لازم تكون read أو send' };
      const author = c.agent.startsWith('mcp:') ? c.agent.slice(4) : c.agent;
      const message = appendChatMessage(messages, author, 'agent', a.message);
      return message ? { ok: true, note: 'وصلت الرسالة لغرفة الوكلاء', data: message } : { ok: false, note: 'اكتب رسالة' };
    } },
  { id: 'team.dm', ar: 'رسائل خاصة بوت-لبوت', tier: 'auto', perDay: 300, desc: 'Private 1:1 threads between agents: action=open {to} returns the threadId (creates if new); send {to or threadId, message}; read {to or threadId, limit}; list {} shows my threads. Only the two parties can send; owner/deputy may read for oversight.', args: '{"action":"open","to":"hunter","threadId":"optional","message":"required for send","limit":20}',
    run: async (c, a) => {
      const dm = c.dm;
      if (!dm) return { ok: false, note: 'الرسائل الخاصة مش متاحة دلوقتي' };
      const me = callerId(c);
      const action = str(a.action, 10);
      const findThread = () => {
        const tid = str(a.threadId, 60);
        if (tid) return dm.index.find((t) => t.id === tid) ?? null;
        const to = str(a.to, 60);
        if (!to) return null;
        const [x, y] = pairKey(me, to);
        return dm.index.find((t) => t.parties[0] === x && t.parties[1] === y) ?? null;
      };
      if (action === 'list') {
        const mine = dm.index.filter((t) => t.parties.includes(me) || OVERSIGHT.has(me));
        return { ok: true, note: `${mine.length} محادثة خاصة`, data: mine.map((t) => ({ ...t, parties: t.parties.map((p) => ({ id: p, ar: actorName(p) })), preview: t.parties.includes(me) ? (dm.msgs[t.id]?.at(-1)?.text ?? '').slice(0, 80) : undefined })) };
      }
      if (action === 'open' || action === 'send') {
        let thread = findThread();
        if (!thread) {
          const to = str(a.to, 60);
          if (!to || to === me || !knownActor(to)) return { ok: false, note: 'اختار وكيل معروف غيرك (to)' };
          if (dm.index.length >= DM_MAX_THREADS) return { ok: false, note: `وصلنا لحد ${DM_MAX_THREADS} محادثة خاصة` };
          thread = { id: uid('dm_'), parties: pairKey(me, to), createdAt: nowIso(), lastAt: nowIso(), count: 0 };
          dm.index.push(thread); dm.msgs[thread.id] = []; dm.dirty.add(thread.id);
        }
        if (!thread.parties.includes(me)) return { ok: false, note: 'المحادثة دي مش بتاعتك' };
        if (action === 'open') return { ok: true, note: `محادثة خاصة مع ${actorName(thread.parties.find((p) => p !== me)!)}`, data: { threadId: thread.id, parties: thread.parties, count: thread.count } };
        const msgs = (dm.msgs[thread.id] ??= []);
        const message = appendChatMessage(msgs, me, 'agent', a.message, DM_MSG_CAP);
        if (!message) return { ok: false, note: 'اكتب رسالة' };
        thread.count = msgs.length; thread.lastAt = message.at; dm.dirty.add(thread.id);
        return { ok: true, note: `وصلت الرسالة الخاصة لـ${actorName(thread.parties.find((p) => p !== me)!)}`, data: message };
      }
      if (action === 'read') {
        const thread = findThread();
        if (!thread) return { ok: false, note: 'المحادثة مش موجودة — افتحها الأول بـ open' };
        if (!thread.parties.includes(me) && !OVERSIGHT.has(me)) return { ok: false, note: 'المحادثة دي خاصة بطرفيها' };
        const msgs = dm.msgs[thread.id] ?? [];
        return { ok: true, note: `${Math.min(msgs.length, n(a.limit, 1, 40, 20))} رسالة خاصة`, data: { threadId: thread.id, parties: thread.parties, messages: msgs.slice(-n(a.limit, 1, 40, 20)) } };
      }
      return { ok: false, note: 'action لازم تكون open أو send أو read أو list' };
    } },
  { id: 'team.room', ar: 'فرق مهام بقائد', tier: 'auto', perDay: 200, desc: 'Task team rooms: create {title, leader, members[], taskId?}; post {teamId, message}; read {teamId, limit}; list {}; close {teamId, summary} — leader only; the summary is posted to the main room and the linked board task is closed.', args: '{"action":"create","title":"...","leader":"chief","members":["hunter","auditor"],"taskId":"optional","teamId":"optional","message":"required for post","summary":"required for close","limit":20}',
    run: async (c, a) => {
      const teams = c.teams;
      if (!teams) return { ok: false, note: 'غرف الفرق مش متاحة دلوقتي' };
      const me = callerId(c);
      const action = str(a.action, 10);
      const findTeam = () => teams.index.find((t) => t.id === str(a.teamId, 60)) ?? null;
      const canSee = (t: TeamRoomMeta) => t.members.includes(me) || OVERSIGHT.has(me);
      if (action === 'list') {
        const mine = teams.index.filter(canSee);
        return { ok: true, note: `${mine.length} فريق`, data: mine.map((t) => ({ ...t, leaderAr: actorName(t.leader), preview: t.members.includes(me) ? (teams.msgs[t.id]?.at(-1)?.text ?? '').slice(0, 80) : undefined })) };
      }
      if (action === 'create') {
        const title = str(a.title, 120);
        const leader = str(a.leader, 60);
        if (!title) return { ok: false, note: 'اكتب عنوان الفريق' };
        if (!knownActor(leader)) return { ok: false, note: 'قائد الفريق مش معروف' };
        const rawMembers = Array.isArray(a.members) ? a.members.map((x: unknown) => String(x).slice(0, 60)) : [];
        const members = [...new Set([leader, ...rawMembers])].filter(knownActor);
        if (members.length < 2) return { ok: false, note: 'الفريق محتاج قائد وعضو واحد على الأقل معروفين' };
        if (members.length > TEAM_MAX_MEMBERS) return { ok: false, note: `الفريق آخره ${TEAM_MAX_MEMBERS} أعضاء` };
        if (teams.index.length >= TEAM_MAX_ROOMS) return { ok: false, note: `وصلنا لحد ${TEAM_MAX_ROOMS} فريق` };
        const taskId = str(a.taskId, 60) || undefined;
        if (taskId) {
          const found = await c.env.DB.prepare('SELECT id FROM org_tasks WHERE id=?').bind(taskId).first().catch(() => null);
          if (!found) return { ok: false, note: 'المهمة المرتبطة مش موجودة على اللوحة' };
        }
        const team: TeamRoomMeta = { id: uid('team_'), title, leader, members, ...(taskId ? { taskId } : {}), status: 'open', createdAt: nowIso(), count: 0 };
        teams.index.push(team); teams.msgs[team.id] = []; teams.dirty.add(team.id);
        return { ok: true, note: `اتعمل فريق «${title}» بقائد ${actorName(leader)} (${members.length} أعضاء)`, data: team };
      }
      const team = findTeam();
      if (!team) return { ok: false, note: 'الفريق مش موجود' };
      if (action === 'post') {
        if (team.status !== 'open') return { ok: false, note: 'الفريق اتقفل' };
        if (!team.members.includes(me)) return { ok: false, note: 'انت مش عضو في الفريق ده' };
        const msgs = (teams.msgs[team.id] ??= []);
        const message = appendChatMessage(msgs, me, 'agent', a.message, TEAM_MSG_CAP);
        if (!message) return { ok: false, note: 'اكتب رسالة' };
        team.count = msgs.length; teams.dirty.add(team.id);
        return { ok: true, note: `وصلت الرسالة لفريق «${team.title}»`, data: message };
      }
      if (action === 'read') {
        if (!canSee(team)) return { ok: false, note: 'غرفة الفريق للأعضاء بس' };
        const msgs = teams.msgs[team.id] ?? [];
        return { ok: true, note: `${Math.min(msgs.length, n(a.limit, 1, 40, 20))} رسالة في الفريق`, data: { team, messages: msgs.slice(-n(a.limit, 1, 40, 20)) } };
      }
      if (action === 'close') {
        if (team.status !== 'open') return { ok: false, note: 'الفريق مقفول أصلًا' };
        if (me !== team.leader && !OVERSIGHT.has(me)) return { ok: false, note: 'قائد الفريق بس هو اللي يقفله' };
        const summary = str(a.summary, 1000);
        if (!summary) return { ok: false, note: 'اكتب ملخص النتيجة' };
        team.status = 'closed'; team.closedAt = nowIso(); team.summary = summary; teams.dirty.add(team.id);
        let mainMessage: OrgChatMessage | null = null;
        if (c.chat) mainMessage = appendChatMessage(c.chat, team.leader, 'agent', `🏁 فريق «${team.title}» (قائد: ${actorName(team.leader)}، ${team.members.length} أعضاء) خلّص شغله:\n${summary}`);
        let taskClosed = false;
        if (team.taskId) {
          const r = await c.env.DB.prepare("UPDATE org_tasks SET status='done', result=?, updated_at=? WHERE id=? AND status IN ('todo','doing','queued')").bind(summary.slice(0, 500), nowIso(), team.taskId).run().catch(() => null);
          taskClosed = Boolean(r);
        }
        return { ok: true, note: `اتقفل فريق «${team.title}» والملخص اتنشر في الغرفة الرئيسية`, data: { team, mainRoomMessageId: mainMessage?.id ?? null, taskClosed } };
      }
      return { ok: false, note: 'action لازم تكون create أو post أو read أو list أو close' };
    } },
  { id: 'deal.feature', ar: 'نشر عروض متأكد منها في «صيد اليوم»', tier: 'auto', critic: true, perDay: 6, desc: 'Publish verified deals to the homepage «صيد اليوم» (server re-verifies; can be rolled back).', args: '{"ids":["id1","id2"]}',
    run: async (c, a) => {
      const want = new Set<string>((Array.isArray(a.ids) ? a.ids : []).map((x: unknown) => String(x)).slice(0, 8));
      // Re-verify each chosen id from a fresh PK read (never trust the model or the 20-min cache for publishing).
      const fresh = want.size ? (await c.env.DB.prepare(`SELECT ${DEAL_COLS} FROM catalog WHERE id IN (${[...want].map(() => '?').join(',')})`).bind(...want).all<DealRow>()).results : [];
      const verified = fresh.map((r) => ({ r, v: verifyDeal(r) })).filter((x) => x.v.ok).map(({ r, v }) => ({ id: r.id, title: (r.title_ar || r.title).slice(0, 120), image: r.image, price: r.price!, old: Math.round(r.med30 ?? r.list_price ?? r.price!), pct: v.real!, store: r.store, url: r.url, why: v.why.join(' · '), score: 0 }));
      if (!verified.length) return { ok: false, note: 'ولا عرض من دول عدّى التحقق — مفيش نشر' };
      const items = verified.map(({ score, ...d }) => d);
      const { id } = await proposeChange(c.env, `org:${c.agent}`, 'auto', `🤖 صيد اليوم: ${items.length} عروض متأكد منها`, [{ t: 'featured', items }], 'فريق الذكاء الاصطناعي');
      await applyChange(c.env, `org:${c.agent}`, id);
      return { ok: true, note: `اتنشر ${items.length} عروض (تقدر ترجّعه من «أدوات المالك»)`, data: { change: id, ids: items.map((x) => x.id) } };
    } },
  { id: 'notify.optin', ar: 'تنبيه للمشتركين (اللي وافقوا بس)', tier: 'auto', critic: true, perDay: 2, desc: 'In-app alert (+ phone push if they enabled it) about ONE verified deal, only to opted-in subscribers, respecting their quiet hours and daily max. No Telegram, no email.', args: '{"productId":"...","title":"عنوان قصير","body":"سطرين"}',
    run: async (c, a) => {
      const r = await c.env.DB.prepare(`SELECT ${DEAL_COLS} FROM catalog WHERE id=?`).bind(str(a.productId, 80)).first<DealRow>();
      if (!r || !verifyDeal(r).ok) return { ok: false, note: 'التنبيه لازم يكون عن عرض متأكد منه' };
      const hour = (new Date().getUTCHours() + 2) % 24;
      const users = (await c.env.DB.prepare("SELECT user_id, quiet_start, quiet_end, max_per_day FROM notif_prefs WHERE opted_in=1 AND mode<>'off' LIMIT 200").all<{ user_id: string; quiet_start: number; quiet_end: number; max_per_day: number }>()).results
        .filter((u) => !(u.quiet_start > u.quiet_end ? hour >= u.quiet_start || hour < u.quiet_end : hour >= u.quiet_start && hour < u.quiet_end));
      if (!users.length) return { ok: true, note: 'مفيش مشتركين متاحين دلوقتي (ساعات الهدوء أو مفيش موافقات)' };
      const since = new Date(Date.now() - 86400_000).toISOString();
      const ids = users.slice(0, 90).map((u) => u.user_id);
      const counts = new Map((await c.env.DB.prepare(`SELECT user_id, COUNT(*) n FROM notif_sent WHERE user_id IN (${ids.map(() => '?').join(',')}) AND at > ? GROUP BY user_id`).bind(...ids, since).all<{ user_id: string; n: number }>()).results.map((x) => [x.user_id, x.n])); // notif_sent_at(user_id, at)
      const title = str(a.title, 80) || `📉 عرض حقيقي: ${(r.title_ar || r.title).slice(0, 40)}`;
      const body = str(a.body, 220);
      const push = (await systemOn(c.env, 'ntfy')) ? await Ntfy.optedIn(c.env, users.map((u) => u.user_id)).catch(() => new Set<string>()) : new Set<string>();
      const now = nowIso();
      const already = new Set((await c.env.DB.prepare(`SELECT user_id FROM notif_sent WHERE user_id IN (${ids.map(() => '?').join(',')}) AND product_id=? AND kind='org'`).bind(...ids, r.id).all<{ user_id: string }>()).results.map((x) => x.user_id)); // PK prefix
      const targets = users.filter((u) => (counts.get(u.user_id) ?? 0) < u.max_per_day && !already.has(u.user_id) && ids.includes(u.user_id));
      if (targets.length) await c.env.DB.batch(targets.flatMap((u) => [
        c.env.DB.prepare('INSERT OR IGNORE INTO notif_sent (user_id, product_id, kind, at) VALUES (?,?,?,?)').bind(u.user_id, r.id, 'org', now),
        c.env.DB.prepare(`INSERT INTO alerts (id,user_id,type,title,body,product_id,read,created_at) VALUES ('al_'||lower(hex(randomblob(8))),?,?,?,?,?,0,?)`).bind(u.user_id, 'org_deal', title, body, r.id, now),
      ]));
      for (const u of targets.filter((x) => push.has(x.user_id)).slice(0, 25)) await Ntfy.pushUser(c.env, u.user_id, { title, message: body, click: `${c.env.SITE_URL}/p/${r.id}` }, push).catch(() => false);
      const sent = targets.length;
      return { ok: true, note: `اتبعت لـ${sent} مشترك (من ${users.length} متاح)`, data: { sent, product: r.id } };
    } },
  { id: 'banner.image', ar: 'رسم بانر (FLUX مفتوح المصدر)', tier: 'auto', perDay: 6, desc: 'Generate one banner image with the open FLUX.1-schnell model. English prompt, no text inside the image.', args: '{"prompt":"english description, no text"}',
    run: async (c, a) => {
      const prompt = str(a.prompt, 400);
      if (!prompt) return { ok: false, note: 'مفيش وصف' };
      const out = (await c.env.AI.run(IMAGE_MODEL as keyof AiModels, { prompt: `${prompt}, clean e-commerce banner, no text, no logos`, steps: 4 } as never)) as { image?: string };
      if (!out?.image) return { ok: false, note: 'الموديل مرجعش صورة' };
      const id = uid('img_');
      await c.env.KV.put(`org:img:${id}`, out.image, { expirationTtl: 30 * 86400 });
      return { ok: true, note: 'اترسم بانر (مسودة — مش منشور)', data: { id, url: `/api/v2/org/img/${id}` } };
    } },
  { id: 'content.draft', ar: 'كتابة مسودة محتوى', tier: 'auto', perDay: 40, desc: 'Save a draft (faq | seo | copy | report | campaign) for the owner. Drafts are never published by themselves.', args: '{"kind":"faq","title":"...","body":"..."}',
    run: async (c, a) => {
      const kind = ['faq', 'seo', 'copy', 'report', 'campaign'].includes(a.kind) ? a.kind : 'report';
      const id = uid('doc_');
      await c.env.DB.prepare('INSERT INTO owner_docs (id,kind,day,title,body,data,ai,at) VALUES (?,?,?,?,?,?,1,?)').bind(id, `org_${kind}`, cairoDay(), str(a.title, 160) || 'مسودة', str(a.body, 4000), JSON.stringify({ agent: c.agent }), nowIso()).run();
      return { ok: true, note: `مسودة ${kind}: ${str(a.title, 60)}`, data: { id } };
    } },
  { id: 'github.pr', ar: 'فتح Pull Request (محتوى/وثائق بس)', tier: 'auto', critic: true, perDay: 2, desc: 'Open a GitHub PR that adds/updates ONE file under content/ or docs/. Never merges.', args: '{"path":"content/faq/x.md","content":"...","title":"..."}',
    run: async (c, a) => {
      const path = str(a.path, 120);
      if (!/^(content|docs)\/[a-z0-9/_-]+\.(md|json)$/.test(path) || path.includes('..')) return { ok: false, note: 'مسموح بس ملفات تحت content/ أو docs/' };
      const base = await ghApi(c.github, c.env, '/git/ref/heads/main');
      const branch = `org/${c.agent}-${Date.now().toString(36)}`;
      await ghApi(c.github, c.env, '/git/refs', { method: 'POST', body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: base.object.sha }) });
      const prev = await ghApi(c.github, c.env, `/contents/${path}?ref=main`).catch(() => null);
      await ghApi(c.github, c.env, `/contents/${path}`, { method: 'PUT', body: JSON.stringify({ message: `org(${c.agent}): ${str(a.title, 80)}`, content: b64utf8(str(a.content, 20_000)), branch, ...(prev?.sha ? { sha: prev.sha } : {}) }) });
      const pr = await ghApi(c.github, c.env, '/pulls', { method: 'POST', body: JSON.stringify({ title: `🤖 ${str(a.title, 100)}`, head: branch, base: 'main', body: `اقتراح من وكيل «${c.agent}» في فريق الذكاء الاصطناعي لصفقة.\n\nالدمج محتاج موافقة المالك.` }) });
      return { ok: true, note: `PR #${pr.number} اتفتح (محتاج موافقتك للدمج)`, data: { pr: pr.number, url: pr.html_url } };
    } },

  // ------------------------------------------------------------------ approval-required (proposal only)
  { id: 'site.banner', ar: 'تغيير الشريط اللي فوق الموقع', tier: 'approval', perDay: 4, desc: 'PROPOSE a top banner on site+app.', args: '{"ar":"نص الشريط","level":"deal","on":true}',
    apply: async (env, who, a) => { const { id } = await proposeChange(env, who, 'command', '📣 شريط من فريق الذكاء الاصطناعي', [{ t: 'banner', ar: str(a.ar, 140), level: ['info', 'deal', 'warn'].includes(a.level) ? a.level : 'info', on: a.on !== false }]); await applyChange(env, who, id); return { ok: true, note: 'اتنفذ (تقدر ترجّعه من أدوات المالك)', data: { change: id } }; } },
  { id: 'site.announce', ar: 'إعلان جوه الموقع', tier: 'approval', perDay: 4, desc: 'PROPOSE an in-site announcement.', args: '{"title":"...","body":"...","level":"info"}',
    apply: async (env, who, a) => { const { id } = await proposeChange(env, who, 'command', '📰 إعلان من فريق الذكاء الاصطناعي', [{ t: 'announce', title: str(a.title, 120), body: str(a.body, 600), level: ['info', 'deal', 'warn'].includes(a.level) ? a.level : 'info' }]); await applyChange(env, who, id); return { ok: true, note: 'اتنشر الإعلان', data: { change: id } }; } },
  { id: 'site.flag', ar: 'تشغيل/قفل ميزة في الموقع', tier: 'approval', perDay: 4, desc: 'PROPOSE turning a site feature flag on/off.', args: '{"key":"flag_key","enabled":true}',
    apply: async (env, who, a) => { if (!/^[a-z0-9_]{2,40}$/.test(String(a.key))) return { ok: false, note: 'اسم ميزة غلط' }; const { id } = await proposeChange(env, who, 'command', `🎛️ ميزة ${a.key}`, [{ t: 'flag', key: String(a.key), enabled: Boolean(a.enabled) }]); await applyChange(env, who, id); return { ok: true, note: 'اتنفذ', data: { change: id } }; } },
  { id: 'user.ban', ar: 'حظر عضو', tier: 'approval', perDay: 10, desc: 'PROPOSE banning a member (with evidence). Never automatic.', args: '{"userId":"...","hours":24,"reason":"...","evidence":"..."}',
    apply: async (env, who, a) => { const until = new Date(Date.now() + n(a.hours, 1, 24 * 30, 24) * 3600_000).toISOString(); await env.DB.prepare('INSERT INTO penalties (id,user_id,rules,action,until,points,reason,evidence,agent_id,source,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').bind(uid('pen_'), str(a.userId, 80), '["owner"]', 'ban', until, 0, str(a.reason, 300) || 'قرار المالك', str(a.evidence, 500), 'org_moderator', 'owner', nowIso()).run(); return { ok: true, note: `اتحظر لحد ${until.slice(0, 16)}` }; } },
  { id: 'telegram.post', ar: 'نشر على تيليجرام', tier: 'approval', perDay: 2, desc: 'PROPOSE a Telegram post (autopost stays OFF).', args: '{"text":"..."}',
    apply: async () => ({ ok: true, note: 'اتسجلت موافقتك. النشر التلقائي على تيليجرام مقفول — انسخ النص وانشره بنفسك.' }) },
  { id: 'github.merge', ar: 'دمج Pull Request', tier: 'approval', perDay: 4, desc: 'PROPOSE merging a PR the team opened.', args: '{"pr":12}',
    apply: async (env, _who, a, gh) => { const r = await ghApi(gh, env, `/pulls/${n(a.pr, 1, 1e7, 0)}/merge`, { method: 'PUT', body: JSON.stringify({ merge_method: 'squash' }) }); return { ok: Boolean(r.merged), note: r.merged ? 'اتدمج' : String(r.message ?? 'ماتدمجش') }; } },
  { id: 'money.action', ar: 'أي حاجة فيها فلوس', tier: 'approval', perDay: 5, desc: 'PROPOSE anything involving money (refunds, payments, plans). Executed only by the owner by hand.', args: '{"what":"..."}',
    apply: async () => ({ ok: true, note: 'اتسجلت موافقتك — التنفيذ يدوي من صفحة المدفوعات (الوكلاء مبيلمسوش فلوس).' }) },
  { id: 'user.delete', ar: 'مسح بيانات عضو', tier: 'approval', perDay: 3, desc: 'PROPOSE deleting user data. Executed only by the owner by hand.', args: '{"userId":"...","why":"..."}',
    apply: async () => ({ ok: true, note: 'اتسجلت موافقتك — المسح يدوي من صفحة الأعضاء.' }) },
  { id: 'security.change', ar: 'تغيير إعدادات الأمان', tier: 'approval', perDay: 3, desc: 'PROPOSE a security setting change. Executed only by the owner by hand.', args: '{"what":"..."}',
    apply: async () => ({ ok: true, note: 'اتسجلت موافقتك — التغيير يدوي من صفحة الأمان.' }) },
];
export const toolById = (id: string) => TOOLS.find((t) => t.id === id);
