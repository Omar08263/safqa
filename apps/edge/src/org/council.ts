// «🏛️ مجلس الوكلاء» — a grounded multi-agent discussion. Patterns borrowed (ideas, not code) from AutoGen group chat
// (selector-led turns), CrewAI/MetaGPT roles with SOP-structured outputs, CAMEL role-play, ChatDev's critic loop,
// LangGraph's bounded state machine and Paperclip's board approval:
//   evidence → round 1 (each agent: claim + cited evidence ids + optional proposal) → round 2 (critique; NEW evidence
//   required) → «الناقد» reviews every proposal → «المدير» decides → real tools run (approval tools become proposals).
// Anti-repetition: a turn must cite evidence ids that came from its OWN tool results, round 2 must add an id it hasn't
// cited, near-duplicate claims (word-overlap ≥ 0.6) are dropped, hard caps: ≤4 speakers, ≤2 rounds, ≤2 executed actions.
import { extractJson } from '../ai';
import { type Env, nowIso } from '../util';
import { agentById, type OrgAgent } from './agents';
import { allowedTools, art, callToolPublic, enabled, proposePublic, type Session } from './engine';
import { chat } from './providers';

export interface CouncilMsg { agent: string; round: number; claim: string; cites: string[]; critique?: string; proposal?: { tool: string; args: Record<string, unknown>; why?: string } | null; dropped?: string; at: string }
export interface Council { id: string; topic: string; by: string; status: 'running' | 'done' | 'failed' | 'waiting'; at: string; participants: string[]; evidence: Record<string, string>; messages: CouncilMsg[]; decision?: { text: string; executed: string[] }; closedAt?: string }

const words = (t: string) => new Set(t.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 2));
export function overlap(a: string, b: string) { const A = words(a), B = words(b); if (!A.size || !B.size) return 0; let n = 0; for (const w of A) if (B.has(w)) n++; return n / Math.min(A.size, B.size); }
const clip = (v: unknown, n: number) => { const t = typeof v === 'string' ? v : JSON.stringify(v ?? null); return t.length > n ? `${t.slice(0, n)}…` : t; };

const PICK: [RegExp, string[]][] = [
  [/سعر|خصم|مضروب|عرض|صفق|deal|price/i, ['hunter', 'auditor', 'herald']],
  [/إشعار|اشعار|تنبيه|مشترك|notify/i, ['herald', 'auditor', 'hunter']],
  [/seo|زوار|محتوى|جوجل|بحث|ترافيك/i, ['seo', 'editor', 'hunter']],
  [/مجتمع|حظر|شتيمة|سبام|إساءة/i, ['moderator', 'support', 'editor']],
  [/دعم|سؤال|أسئلة|faq|شكوى/i, ['support', 'editor', 'seo']],
];
export function pickParticipants(s: Session, topic: string): string[] {
  const hit = PICK.find(([re]) => re.test(topic))?.[1] ?? ['hunter', 'auditor', 'editor', 'herald'];
  return hit.filter((id) => { const a = agentById(id); return a && enabled(s, a); }).slice(0, 4);
}

/** Runs one council. `tick` persists the live transcript (DO storage) so the Hub can watch it unfold. */
export async function runCouncil(env: Env, s: Session, c: Council, tick: () => Promise<void>): Promise<Council> {
  const mudir = agentById('mudir')!;
  const parts = c.participants.map((id) => agentById(id)!).filter(Boolean);
  // 1) evidence: every participant runs its own read tools (real data, logged like any tool call).
  const own: Record<string, string[]> = {};
  for (const a of parts) {
    own[a.id] = [];
    const reads = allowedTools(s, a).filter((t) => t.tier === 'read');
    for (const ctx of a.context) {
      const t = reads.find((x) => x.id === ctx.tool); if (!t) continue;
      const out = await callToolPublic(env, s, a, t, ctx.args ?? {}, null);
      const items = Array.isArray(out.data) ? out.data.slice(0, 5) : out.data && typeof out.data === 'object' ? [out.data] : [out.note];
      items.forEach((it, i) => { const id = `${a.id}.${t.id}.${i + 1}`; c.evidence[id] = clip(it, 260); own[a.id]!.push(id); });
    }
  }
  await tick();
  const transcript = () => c.messages.filter((m) => !m.dropped).map((m) => `${agentById(m.agent)?.ar ?? m.agent} (جولة ${m.round}): ${m.claim}${m.critique ? ` | نقد: ${m.critique}` : ''}${m.proposal ? ` | يقترح: ${m.proposal.tool}` : ''} [${m.cites.join(', ')}]`).join('\n');
  // 2) two bounded rounds
  for (const round of [1, 2]) {
    let critiques = 0;
    for (const a of parts) {
      const mine = own[a.id] ?? [];
      const cited = new Set(c.messages.filter((m) => m.agent === a.id).flatMap((m) => m.cites));
      const fresh = mine.filter((id) => !cited.has(id));
      if (round === 2 && !fresh.length) { c.messages.push({ agent: a.id, round, claim: '', cites: [], dropped: 'مفيش دليل جديد — اتخطّى دوره', at: nowIso() }); continue; }
      const acts = allowedTools(s, a).filter((t) => t.tier !== 'read').map((t) => `${t.id} (${t.tier === 'approval' ? 'بموافقة المالك' : 'تنفيذ'}): ${t.desc} args=${t.args}`).join('\n');
      const out = await chat(env, s.providers, s.use, { tier: 'fast', pin: s.cfg.agents[a.id]?.pin, maxTokens: 900, temperature: 0.4, messages: [
        { role: 'system', content: `انت «${a.ar}» في مجلس وكلاء صفقة. ${a.persona}\nالموضوع: ${c.topic}\nهدف الفريق: ${s.cfg.goal}\nقواعد المجلس: لازم تستشهد بأرقام أدلة من قايمتك بس (زي ${mine[0] ?? 'x.y.1'})، ممنوع تكرر كلام اتقال، ${round === 2 ? 'الجولة دي للنقد: انقد رأي وكيل تاني بالاسم وهات دليل جديد ماستخدمتوش.' : 'قول رأيك المبني على الأدلة.'} ممنوع تخترع أرقام. بالمصري، جملتين بالكتير.\nأدواتك للتنفيذ:\n${acts || 'مفيش'}\nرد JSON بس: {"claim":"...","cites":["id"],"critique":"(اختياري) نقد لوكيل تاني","proposal":{"tool":"<id>","args":{},"why":"..."} أو null}` },
        { role: 'user', content: `أدلتك:\n${(round === 2 ? fresh : mine).map((id) => `${id}: ${c.evidence[id]}`).join('\n') || 'مفيش'}\n\nالنقاش لحد دلوقتي:\n${transcript() || 'لسه محدش اتكلم'}` },
      ] }, s.hub);
      if (!out) { c.status = 'waiting'; c.messages.push({ agent: a.id, round, claim: '', cites: [], dropped: 'الحصص المجانية خلصت — المجلس هيكمل بعدين', at: nowIso() }); await tick(); return c; }
      const j = extractJson<{ claim?: string; cites?: unknown[]; critique?: string; proposal?: { tool?: string; args?: Record<string, unknown>; why?: string } | null }>(out.text);
      const claim = String(j?.claim ?? '').slice(0, 400);
      const cites = (Array.isArray(j?.cites) ? j!.cites : []).map(String).filter((id) => mine.includes(id));
      const prop = j?.proposal && allowedTools(s, a).some((t) => t.tier !== 'read' && t.id === j.proposal!.tool) ? { tool: String(j.proposal.tool), args: j.proposal.args ?? {}, why: String(j.proposal.why ?? '').slice(0, 200) } : null;
      const msg: CouncilMsg = { agent: a.id, round, claim, cites, critique: j?.critique ? String(j.critique).slice(0, 300) : undefined, proposal: prop, at: nowIso() };
      if (!claim) msg.dropped = 'رد مش مفهوم';
      else if (!cites.length) msg.dropped = 'من غير دليل من أدواته — اترفض';
      else if (round === 2 && !cites.some((id) => fresh.includes(id))) msg.dropped = 'مفيش دليل جديد';
      else if (c.messages.some((m) => !m.dropped && overlap(m.claim, claim) >= 0.6)) msg.dropped = 'تكرار لكلام اتقال';
      if (msg.critique && !msg.dropped) critiques++;
      c.messages.push(msg);
      art(s, a.id).lastRun = nowIso();
      await tick();
    }
    if (round === 1 && c.messages.filter((m) => !m.dropped).length < 2) break;
    if (round === 2 && !critiques) break;
  }
  // 3) critic + 4) manager decision
  const props = c.messages.filter((m) => !m.dropped && m.proposal).map((m, i) => ({ i, agent: m.agent, ...m.proposal! }));
  let verdicts: { i: number; ok: boolean; reason: string }[] = [];
  if (props.length) {
    const n = agentById('naqid')!;
    const out = enabled(s, n) ? await chat(env, s.providers, s.use, { tier: 'smart', maxTokens: 700, temperature: 0.1, messages: [
      { role: 'system', content: `انت «${n.ar}». ${n.persona}\nرد JSON بس: {"verdicts":[{"i":0,"ok":true,"reason":"..."}]}` },
      { role: 'user', content: `الموضوع: ${c.topic}\nالاقتراحات: ${clip(props, 2500)}\nالأدلة: ${clip(c.evidence, 2500)}` },
    ] }, s.hub) : null;
    verdicts = (extractJson<{ verdicts?: { i: number; ok: boolean; reason: string }[] }>(out?.text ?? '')?.verdicts ?? []).filter((v) => typeof v?.i === 'number');
    c.messages.push({ agent: 'naqid', round: 3, claim: verdicts.length ? verdicts.map((v) => `#${v.i + 1} ${v.ok ? '✅' : '⛔'} ${v.reason}`).join(' · ') : 'مقدرتش أراجع دلوقتي — أي تنفيذ هيتحول للمالك', cites: [], at: nowIso() });
    await tick();
  }
  const dec = await chat(env, s.providers, s.use, { tier: 'smart', pin: s.cfg.agents.mudir?.pin, maxTokens: 700, temperature: 0.2, messages: [
    { role: 'system', content: `انت «${mudir.ar}». ${mudir.persona}\nاقرأ النقاش وقرّر. رد JSON بس: {"decision":"القرار بالمصري في جملتين","execute":[أرقام الاقتراحات اللي تتنفذ، بحد أقصى 2]}` },
    { role: 'user', content: `الموضوع: ${c.topic}\nالنقاش:\n${transcript()}\nالاقتراحات: ${clip(props.map((p) => ({ n: p.i, agent: p.agent, tool: p.tool, why: p.why, critic: verdicts.find((v) => v.i === p.i) ?? null })), 2000)}` },
  ] }, s.hub);
  const dj = extractJson<{ decision?: string; execute?: number[] }>(dec?.text ?? '');
  const executed: string[] = [];
  for (const i of (Array.isArray(dj?.execute) ? dj!.execute : []).slice(0, 2)) {
    const p = props.find((x) => x.i === Number(i)); if (!p) continue;
    const a = agentById(p.agent)!; const t = allowedTools(s, a).find((x) => x.id === p.tool); if (!t) continue;
    const v = verdicts.find((x) => x.i === p.i);
    if (t.tier === 'approval' || (t.critic && !v?.ok)) { await proposePublic(env, a, t, p.args as Record<string, any>, `قرار المجلس: ${p.why ?? ''}`, v ? `${v.ok ? 'موافق' : 'رفض'}: ${v.reason}` : null); executed.push(`📝 ${t.ar} → مستني موافقتك`); }
    else { const r = await callToolPublic(env, s, a, t, p.args as Record<string, any>, dec ? `${dec.provider}|${dec.model}` : null); executed.push(`${r.ok ? '✅' : '⚠️'} ${t.ar}: ${r.note}`); }
  }
  c.decision = { text: String(dj?.decision ?? (dec ? dec.text.slice(0, 300) : 'مفيش قرار — الحصص خلصت')).slice(0, 500), executed };
  c.messages.push({ agent: 'mudir', round: 4, claim: `${c.decision.text}${executed.length ? ` — اتنفذ: ${executed.join(' · ')}` : ''}`, cites: [], at: nowIso() });
  c.status = dec ? 'done' : 'waiting'; c.closedAt = nowIso();
  await tick();
  await env.DB.prepare('INSERT OR REPLACE INTO org_council (id,at,topic,by,status,messages,decision,closed_at) VALUES (?,?,?,?,?,?,?,?)').bind(c.id, c.at, c.topic.slice(0, 300), c.by, c.status, JSON.stringify({ evidence: c.evidence, messages: c.messages, participants: c.participants }).slice(0, 60_000), JSON.stringify(c.decision), c.closedAt).run().catch((e) => console.log('council save', String(e).slice(0, 120)));
  return c;
}
export type { OrgAgent };
