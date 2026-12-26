// Report triage by the strict moderator agents + Hub chat/moderation management API.
// D1 budget: the Hub overview is cached in KV for 5 minutes; lists are LIMITed and indexed; no scheduled scans.
import { audit } from '../admin';
import { moderate, ruleById } from '../ai';
import { applyAuto, decide, GATED_ACTIONS, MOD_AGENTS, propose, scanLinks, ACTION_AR, AUTO_ACTIONS, type AutoAction, type GatedAction } from '../moderation';
import { type Env, fail, nowIso, safeDecode, str } from '../util';

type On = (m: string, path: string, h: (c: any) => unknown) => void;
type Deps = { need: (c: any) => Promise<{ user: { id: string } }>; needAdmin: (c: any) => Promise<string>; body: (c: any, max?: number) => Promise<Record<string, any>> };

const hideE2E = async (env: Env, ref: string) => {
  const [conv, msg] = ref.split('/');
  const ns = (env as unknown as { CHAT_DO?: DurableObjectNamespace }).CHAT_DO;
  if (!ns || !conv || !msg) return;
  const s = ns.get(ns.idFromName(conv)) as unknown as { hide(id: string): Promise<boolean> };
  await s.hide(msg);
};
const bust = (env: Env) => env.KV.delete('hub:chat:overview').catch(() => undefined);

/** Verified reports get an automatic action within the agent's limits; unverified ones wait for the owner. */
export async function triageReport(env: Env, id: string) {
  const r = await env.DB.prepare("SELECT * FROM chat_reports WHERE id=? AND status='open'").bind(id).first<Record<string, any>>();
  if (!r) return null;
  const scan = scanLinks(r.text);
  const findings = await moderate(env, r.text, { useAi: true }).catch(() => []);
  const sev = Math.max(0, ...findings.map((f) => ruleById(f.rule)?.severity ?? 1), scan.scam ? 5 : scan.spam ? 3 : 0);
  const reasons = [...scan.reasons, ...findings.map((f) => `المادة ${f.rule}: ${f.reason}`)];
  const verdict = { sev, reasons, scam: scan.scam, spam: scan.spam };
  await bust(env);
  if (!r.verified || sev < 2) {
    await env.DB.prepare('UPDATE chat_reports SET ai_verdict=? WHERE id=?').bind(JSON.stringify({ ...verdict, note: r.verified ? 'مفيش مخالفة واضحة — مستني مراجعتك' : 'بلاغ غير مؤكد (النص مش مطابق) — مفيش إجراء تلقائي' }), id).run();
    return verdict;
  }
  const action: AutoAction = scan.spam || scan.scam ? 'remove_link' : sev >= 3 ? 'mute' : 'warn';
  const minutes = sev >= 5 ? 24 * 60 : sev >= 3 ? 60 : 0;
  const reason = reasons[0] ?? 'مخالفة قوانين المجتمع في محادثة';
  const agent = scan.spam || scan.scam ? 'hares' : 'reem';
  const out = await applyAuto(env, { userId: r.target, action, minutes, reason, evidence: r.text.slice(0, 300), where: r.where_, ref: r.where_ === 'room' ? r.ref : null, agent });
  if (action === 'remove_link' && sev >= 3) await applyAuto(env, { userId: r.target, action: 'mute', minutes, reason, evidence: r.text.slice(0, 300), where: r.where_, agent });
  if (r.where_ !== 'room' && r.ref) await hideE2E(env, r.ref).catch(() => undefined);
  if (sev >= 5) await propose(env, { userId: r.target, action: 'suspend', minutes: 7 * 1440, reason: `مخالفة جسيمة متأكدة في بلاغ: ${reason}`, evidence: r.text.slice(0, 300), ref: r.ref, agent });
  await env.DB.prepare("UPDATE chat_reports SET ai_verdict=?, status='actioned', action_id=?, decided_by='agent', decided_at=? WHERE id=?").bind(JSON.stringify(verdict), out.id, nowIso(), id).run();
  return verdict;
}

export function registerChatAdmin(on: On, d: Deps) {
  // Public-room report (not E2E: the server reads the message itself, so it is verified by construction).
  on('POST', '/api/v2/chat/report', async (c) => {
    const a = await d.need(c);
    const b = await d.body(c, 4000);
    const m = await c.env.DB.prepare("SELECT id, room_id, author_id, text FROM messages WHERE id=? AND status='visible'").bind(str(b.messageId, 60)).first<Record<string, string>>();
    if (!m) fail(404, 'no_msg', 'الرسالة مش موجودة');
    if (m!.room_id.startsWith('dm:')) fail(400, 'private', 'للرسايل الخاصة استخدم الدردشة المشفّرة');
    if (m!.author_id === a.user.id || m!.author_id.startsWith('agent:')) fail(400, 'self', 'مينفعش');
    const id = `rp_${crypto.randomUUID().slice(0, 12)}`;
    await c.env.DB.prepare('INSERT INTO chat_reports (id,at,reporter,target,where_,ref,text,verified,reason,status) VALUES (?,?,?,?,?,?,?,1,?,?)').bind(id, nowIso(), a.user.id, m!.author_id, 'room', m!.id, m!.text.slice(0, 2000), str(b.reason, 300) || null, 'open').run();
    c.exec.waitUntil(triageReport(c.env, id).catch(() => null));
    return { ok: true, id };
  });

  on('GET', '/api/v2/hub/chat/overview', async (c) => {
    await d.needAdmin(c);
    const cached = await c.env.KV.get('hub:chat:overview', 'json').catch(() => null);
    if (cached && c.url.searchParams.get('fresh') !== '1') return { ...(cached as object), cached: true };
    const day = new Date(Date.now() - 86400_000).toISOString();
    const n = async (sql: string, ...b: unknown[]) => Number((await c.env.DB.prepare(sql).bind(...b).first<{ n: number }>().catch(() => null))?.n ?? 0);
    const rooms = (await c.env.DB.prepare("SELECT id, name, emoji, topic, host FROM rooms WHERE kind='room' LIMIT 50").all()).results;
    const out = {
      at: nowIso(),
      stats: {
        dmConvs: await n("SELECT COUNT(*) AS n FROM e2e_convs WHERE kind='dm'"),
        supportConvs: await n("SELECT COUNT(*) AS n FROM e2e_convs WHERE kind='support'"),
        devices: await n('SELECT COUNT(*) AS n FROM e2e_devices WHERE revoked=0'),
        supportDevices: await n("SELECT COUNT(*) AS n FROM e2e_devices WHERE owner='support' AND revoked=0"),
        reportsOpen: await n("SELECT COUNT(*) AS n FROM chat_reports WHERE status='open'"),
        actions24h: await n('SELECT COUNT(*) AS n FROM mod_log WHERE at > ?', day),
        proposalsPending: await n("SELECT COUNT(*) AS n FROM mod_proposals WHERE status='pending'"),
      },
      rooms, agents: MOD_AGENTS,
      limits: { auto: AUTO_ACTIONS.map((a) => ({ id: a, ar: ACTION_AR[a] })), gated: GATED_ACTIONS.map((a) => ({ id: a, ar: ACTION_AR[a] })), maxAutoHours: 24 },
    };
    await c.env.KV.put('hub:chat:overview', JSON.stringify(out), { expirationTtl: 300 }).catch(() => undefined);
    return out;
  });
  on('POST', '/api/v2/hub/chat/rooms', async (c) => {
    const who = await d.needAdmin(c);
    const b = await d.body(c, 4000);
    const name = str(b.name, 60);
    if (name.length < 2) fail(400, 'name', 'اكتب اسم الغرفة');
    const id = `r_${crypto.randomUUID().slice(0, 8)}`;
    await c.env.DB.prepare("INSERT INTO rooms (id,name,topic,emoji,host,kind,created_at) VALUES (?,?,?,?,?, 'room', ?)").bind(id, name, str(b.topic, 200) || null, str(b.emoji, 8) || '💬', str(b.host, 30) || 'sherif', nowIso()).run();
    await audit(c.env, who, 'chat.room.create', { id, name });
    await bust(c.env);
    return { ok: true, id };
  });
  on('GET', '/api/v2/hub/chat/rooms/:id/messages', async (c) => {
    await d.needAdmin(c);
    const room = safeDecode(c.p[0]!);
    if (room.startsWith('dm:')) fail(403, 'private', 'الرسايل الخاصة مش للعرض');
    return { items: (await c.env.DB.prepare('SELECT id, author_id, text, status, created_at FROM messages WHERE room_id=? ORDER BY seq DESC LIMIT 40').bind(room).all()).results };
  });
  on('POST', '/api/v2/hub/chat/messages/:id/hide', async (c) => {
    const who = await d.needAdmin(c);
    const m = await c.env.DB.prepare('SELECT id, room_id, author_id, text FROM messages WHERE id=?').bind(c.p[0]).first<Record<string, string>>();
    if (!m || m.room_id.startsWith('dm:')) fail(404, 'no_msg', 'مش موجودة');
    const out = await applyAuto(c.env, { userId: m!.author_id, action: 'hide', reason: 'اتخفت بواسطة الإدارة', evidence: m!.text.slice(0, 200), where: 'room', ref: m!.id, agent: 'nabil', by: who });
    await audit(c.env, who, 'chat.message.hide', { id: m!.id });
    return { ok: true, ...out };
  });
  on('GET', '/api/v2/hub/chat/reports', async (c) => {
    await d.needAdmin(c);
    const st = str(c.url.searchParams.get('status'), 20) || 'open';
    const rows = (await c.env.DB.prepare(`SELECT r.*, u.name AS target_name, u.handle AS target_handle, v.name AS reporter_name FROM chat_reports r LEFT JOIN users u ON u.id=r.target LEFT JOIN users v ON v.id=r.reporter ${st === 'all' ? '' : 'WHERE r.status=?'} ORDER BY r.at DESC LIMIT 60`).bind(...(st === 'all' ? [] : [st])).all()).results;
    return { items: rows };
  });
  on('POST', '/api/v2/hub/chat/reports/:id', async (c) => {
    const who = await d.needAdmin(c);
    const r = await c.env.DB.prepare('SELECT * FROM chat_reports WHERE id=?').bind(c.p[0]).first<Record<string, any>>();
    if (!r) fail(404, 'no_report', 'البلاغ مش موجود');
    const b = await d.body(c, 4000);
    const action = str(b.action, 30);
    const reason = str(b.reason, 300) || r!.reason || 'بلاغ اتراجع بواسطة الإدارة';
    let note = '';
    if (action === 'dismiss') note = 'dismissed';
    else if ((AUTO_ACTIONS as string[]).includes(action)) {
      const out = await applyAuto(c.env, { userId: r!.target, action: action as AutoAction, minutes: Number(b.minutes) || 60, reason, evidence: r!.text.slice(0, 300), where: r!.where_, ref: r!.where_ === 'room' ? r!.ref : null, agent: 'reem', by: who });
      if ((action === 'hide' || action === 'remove_link') && r!.where_ !== 'room' && r!.ref) await hideE2E(c.env, r!.ref).catch(() => undefined);
      note = `${action}:${out.id}`;
    } else if ((GATED_ACTIONS as string[]).includes(action)) {
      // The owner is the approver here: file + approve in one step (still recorded as a proposal for the audit trail).
      const pid = await propose(c.env, { userId: r!.target, action: action as GatedAction, minutes: Number(b.minutes) || 0, reason, evidence: r!.text.slice(0, 300), ref: r!.ref, agent: 'reem' });
      const res = await decide(c.env, pid, true, who, 'من مراجعة بلاغ');
      note = `${action}:${(res as { result?: string }).result ?? ''}`;
    } else fail(400, 'bad_action', 'إجراء غير معروف');
    await c.env.DB.prepare('UPDATE chat_reports SET status=?, decided_by=?, decided_at=?, action_id=COALESCE(action_id, ?) WHERE id=?').bind(action === 'dismiss' ? 'dismissed' : 'actioned', who, nowIso(), note, r!.id).run();
    await audit(c.env, who, 'chat.report.decide', { id: r!.id, action });
    await bust(c.env);
    return { ok: true, note };
  });
  on('GET', '/api/v2/hub/moderation/proposals', async (c) => {
    await d.needAdmin(c);
    const st = str(c.url.searchParams.get('status'), 20) || 'pending';
    return { items: (await c.env.DB.prepare(`SELECT p.*, u.name AS user_name, u.handle AS user_handle FROM mod_proposals p LEFT JOIN users u ON u.id=p.user_id ${st === 'all' ? '' : 'WHERE p.status=?'} ORDER BY p.at DESC LIMIT 60`).bind(...(st === 'all' ? [] : [st])).all()).results, labels: ACTION_AR };
  });
  on('POST', '/api/v2/hub/moderation/proposals/:id', async (c) => {
    const who = await d.needAdmin(c);
    const b = await d.body(c, 2000);
    const out = await decide(c.env, c.p[0]!, b.approve === true, who, str(b.note, 200));
    await bust(c.env);
    return out;
  });
  on('GET', '/api/v2/hub/moderation/log', async (c) => {
    await d.needAdmin(c);
    return { items: (await c.env.DB.prepare('SELECT l.*, u.name AS user_name, u.handle AS user_handle, p.appeal_status FROM mod_log l LEFT JOIN users u ON u.id=l.user_id LEFT JOIN penalties p ON p.id=l.penalty_id ORDER BY l.at DESC LIMIT 60').all()).results, labels: ACTION_AR };
  });
  // A member's own penalties (reason, evidence, appeal state) so every penalty shows an appeal button.
  on('GET', '/api/v2/me/penalties', async (c) => {
    const a = await d.need(c);
    return { items: (await c.env.DB.prepare('SELECT id, action, until, reason, evidence, agent_id, where_, created_at, appeal_status, appeal_reply FROM penalties WHERE user_id=? ORDER BY created_at DESC LIMIT 30').bind(a.user.id).all()).results };
  });
}
