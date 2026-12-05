import { b64, b64url, fail, json as jsonResponse, nowIso, parseJ, rateLimit, readJson, sha256, str, uid, type Env, cairoDay } from '../util';
import { isTursoPrimary } from '../infra/tursodb';
import { enforce as enforceSafqaRules } from '../community';
import { getUser } from '../auth';
import { toolById } from '../org/tools';
import { chatViaConn, connHost, findDeepseekConn } from '../connections';
import { AGENT_BLUEPRINTS, DEFAULT_PERMISSIONS, DEFAULT_TEAM_CONCURRENCY, DEFAULT_TEAM_MAX_SIZE, FEATURES, MAX_DAILY_AI_RUNS, MAX_FEATURES, MAX_FILE_BYTES, MAX_MEMBERS, MAX_ROOM_FILE_BYTES, MAX_ROOM_FILES, MAX_TEAM_CONCURRENCY, MAX_TEAM_SIZE, MIN_TEAM_SIZE, PERMISSIONS, agentBlueprint, estimateTeamRun, featureEnabled, hasPermission, normalizeAgentKey, safeFeatures, safePermissions, validFeaturePatch } from './catalog';

type Ctx = { req: Request; env: Env; url: URL; p: string[]; exec: ExecutionContext };
type Handler = (c: Ctx) => unknown;
type On = (method: string, path: string, handler: Handler) => void;
type Deps = { needAdmin: (c: Ctx) => Promise<string> };
type Member = { id: string; room_id: string; agent_key: string; display_name: string; role: 'coordinator' | 'agent'; permissions_json: string; status: string };
const ROOM = 'main';
const FILE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf', 'text/plain', 'text/markdown', 'application/json', 'text/csv']);
const SAFE_DEFAULT = JSON.stringify(DEFAULT_PERMISSIONS);
const LEVELS = new Set(['info', 'deal', 'warn']);

function serviceOnly(env: Env) {
  if (!isTursoPrimary(env)) fail(503, 'turso_primary_required', 'الغرفة الجديدة غير متاحة قبل تفعيل Turso كمصدر الخدمة الأساسي.');
}
async function assertRoom(env: Env) {
  serviceOnly(env);
  const row = await env.DB.prepare('SELECT id,title,max_members,features_json,github_repo,github_branch,ai_enabled,ai_daily_limit,ai_team_max_size,ai_team_concurrency,created_at,updated_at FROM ai_agent_rooms WHERE id=?').bind(ROOM).first<Record<string, any>>();
  if (!row) fail(503, 'room_migration_required', 'الغرفة الجديدة لم تُجهّز بعد؛ يلزم تطبيق ترحيل قاعدة البيانات أولًا.');
  return row;
}
async function owner(c: Ctx, d: Deps) {
  serviceOnly(c.env);
  const who = await d.needAdmin(c);
  if (who === 'ops-secret') fail(403, 'owner_only', 'هذه العمليات متاحة لمالك Hub فقط.');
  return who;
}
const jsonObj = (raw: unknown) => parseJ<Record<string, any>>(raw, {});
async function activity(env: Env, actor: string, action: string, target: string | null, detail: string | null = null) {
  await env.DB.prepare('INSERT INTO ai_agent_room_activity (id,room_id,actor,action,target,detail,created_at) VALUES (?,?,?,?,?,?,?)')
    .bind(uid('ara_'), ROOM, str(actor, 60) || 'agent', str(action, 60), target ? str(target, 120) : null, detail ? str(detail, 300) : null, nowIso()).run();
}
async function limitOrFail(env: Env, key: string, limit: number, seconds: number, code = 'room_rate_limited') {
  if (!await rateLimit(env, key, limit, seconds)) fail(429, code, 'وصلت للحد المؤقت لهذه العملية داخل الغرفة.');
}
function tokenFrom(c: Ctx) { return (c.req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim(); }
async function memberAuth(c: Ctx): Promise<Member> {
  serviceOnly(c.env);
  const token = tokenFrom(c);
  if (!/^safqa_agent_[A-Za-z0-9_-]{36,60}$/.test(token)) fail(401, 'agent_token_required', 'رمز عضو الغرفة مطلوب.');
  const tokenHash = await sha256(token);
  const member = await c.env.DB.prepare("SELECT id,room_id,agent_key,display_name,role,permissions_json,status FROM ai_agent_room_members WHERE token_hash=? AND status='active' AND room_id=? LIMIT 1")
    .bind(tokenHash, ROOM).first<Member>();
  if (!member) fail(401, 'agent_token_invalid', 'رمز عضو الغرفة غير صالح أو أُلغي.');
  await c.env.DB.prepare('UPDATE ai_agent_room_members SET last_seen=? WHERE id=?').bind(nowIso(), member.id).run();
  return member;
}
function requirePerm(member: Member, perm: Parameters<typeof hasPermission>[1]) {
  if (!hasPermission(jsonObj(member.permissions_json), perm)) fail(403, 'agent_permission_denied', `الصلاحية المطلوبة غير ممنوحة: ${perm}`);
}
function requireFeature(room: Record<string, any>, feature: string) {
  if (!featureEnabled(safeFeatures(jsonObj(room.features_json)), feature)) fail(403, 'room_feature_disabled', 'الميزة متوقفة من إعدادات الغرفة.');
}
function toMember(row: Record<string, any>) { return { ...row, permissions: safePermissions(jsonObj(row.permissions_json)) }; }
function toInvite(row: Record<string, any>) { return row; }
function randomToken(prefix: string) { return `${prefix}${b64(crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')}`; }
function decodeBase64(input: unknown): Uint8Array {
  let text = String(input ?? '').trim();
  if (text.startsWith('data:')) text = text.slice(text.indexOf(',') + 1);
  if (!text || text.length > Math.ceil(MAX_FILE_BYTES * 4 / 3) + 8 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) fail(400, 'invalid_file', 'محتوى الملف غير صالح.');
  let bin = '';
  try { bin = atob(text); } catch { fail(400, 'invalid_file', 'محتوى الملف غير صالح.'); }
  if (bin.length < 1 || bin.length > MAX_FILE_BYTES) fail(413, 'file_too_large', 'الحد الأقصى للملف 2 ميجابايت.');
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
function safeName(raw: unknown) {
  const name = String(raw ?? 'file').replace(/[\\/\u0000-\u001f\u007f]/g, '_').trim().slice(0, 120);
  return name || 'file';
}
async function createFile(env: Env, memberId: string | null, nameInput: unknown, mimeInput: unknown, content: unknown) {
  const mime = String(mimeInput ?? '').toLowerCase().split(';')[0]!.trim();
  if (!FILE_MIMES.has(mime)) fail(415, 'file_type_not_allowed', 'نوع الملف غير مدعوم. المسموح: صور، PDF، نص، Markdown، JSON وCSV.');
  const bytes = decodeBase64(content);
  const id = uid('arf_'); const name = safeName(nameInput); const digest = b64url(await crypto.subtle.digest('SHA-256', bytes)); const at = nowIso();
  const inserted = await env.DB.prepare(`INSERT INTO ai_agent_room_files (id,room_id,member_id,name,mime,size,sha256,bytes,created_at)
    SELECT ?,?,?,?,?,?,?,?,? WHERE (SELECT COALESCE(SUM(size),0) FROM ai_agent_room_files WHERE room_id=?) + ? <= ?
    AND (SELECT COUNT(*) FROM ai_agent_room_files WHERE room_id=?) < ?`)
    .bind(id, ROOM, memberId, name, mime, bytes.byteLength, digest, bytes, at, ROOM, bytes.byteLength, MAX_ROOM_FILE_BYTES, ROOM, MAX_ROOM_FILES).run();
  if (Number(inserted.meta?.changes ?? 0) !== 1) fail(413, 'room_file_storage_limit', `وصلت الغرفة إلى حد التخزين (${Math.round(MAX_ROOM_FILE_BYTES / 1024 / 1024)} MB) أو حد عدد الملفات (${MAX_ROOM_FILES}).`);
  await activity(env, memberId ?? 'owner-console', 'file.upload', id, `${name} · ${bytes.byteLength} bytes`);
  return { id, name, mime, size: bytes.byteLength, sha256: digest, created_at: at };
}
async function filePayload(env: Env, id: string) {
  const row = await env.DB.prepare('SELECT id,name,mime,size,sha256,bytes,created_at FROM ai_agent_room_files WHERE id=? AND room_id=?').bind(id, ROOM).first<Record<string, any>>();
  if (!row) fail(404, 'file_not_found', 'الملف غير موجود.');
  const bytes = row.bytes instanceof Uint8Array ? row.bytes : new Uint8Array(row.bytes ?? []);
  return { id: row.id, name: row.name, mime: row.mime, size: row.size, sha256: row.sha256, created_at: row.created_at, contentBase64: b64(bytes) };
}
function deepseekSummary(conn: Awaited<ReturnType<typeof findDeepseekConn>>) {
  return conn ? { linked: true, name: str(conn.name, 80), provider: conn.provider, model: conn.model || 'deepseek-chat', host: connHost(conn), hasKey: Boolean(conn.keySealed) } : { linked: false, name: null, provider: null, model: null, host: null, hasKey: false };
}
function agentSystem(member: Pick<Member, 'agent_key' | 'display_name' | 'role'>, phase: 'work' | 'plan' | 'synthesis' = 'work') {
  const profile = agentBlueprint(member.agent_key);
  const identity = profile?.instructions ?? `أنت الوكيل ${member.display_name} في غرفة صفقة؛ قدّم مساعدة دقيقة ومحترمة، وميّز الحقائق عن التخمين.`;
  const lead = member.role === 'coordinator' ? 'أنت المنسق الوحيد Cue. وزّع العمل على الوكلاء المتخصصين في مرحلة التخطيط، ثم راجع مساهماتهم وأنتج الإجابة النهائية.' : 'اعمل ضمن فريق يقوده Cue، وقدّم رأيًا متخصصًا مستقلًا ومختصرًا.';
  const stage = phase === 'plan' ? 'اكتب خطة قصيرة وتوزيع زوايا العمل على أعضاء الفريق، بلا ادعاء أن أي وكيل تواصل فعلًا قبل تشغيله.' : phase === 'synthesis' ? 'ادمج النتائج في إجابة نهائية عربية، مع توضيح الاختلافات والنواقص وعدم اليقين.' : 'أجب من زاوية تخصصك فقط، وأشر إلى الافتراضات وما يحتاج تحققًا.';
  return `${identity}\n${lead}\n${stage}\nلا تنفذ أو تدّع نشرًا أو دفعًا أو حظرًا أو حذفًا خارجيًا؛ أدوات الغرفة وحدها هي التي تنفذ العمليات المصرح بها. لا تطلب أسرارًا ولا تعرض مفاتيح API. أجب بالعربية ما لم يطلب غير ذلك.`;
}

export function registerAgentRoom(on: On, d: Deps) {
  // Owner console is independent from membership. All room participants still need accepted invitations.
  on('GET', '/api/v2/hub/agent-room', async (c) => {
    const who = await owner(c, d); const room = await assertRoom(c.env); const day = cairoDay();
    const [invites, members, messages, tasks, files, events, proposals, runCount, deepseek] = await Promise.all([
      c.env.DB.prepare('SELECT id,invitee_key,display_name,role,invited_by,status,expires_at,created_at,responded_at FROM ai_agent_room_invites WHERE room_id=? ORDER BY created_at DESC LIMIT 80').bind(ROOM).all<Record<string, any>>(),
      c.env.DB.prepare('SELECT id,agent_key,display_name,role,permissions_json,status,joined_at,last_seen FROM ai_agent_room_members WHERE room_id=? ORDER BY joined_at DESC LIMIT 150').bind(ROOM).all<Record<string, any>>(),
      c.env.DB.prepare('SELECT id,member_id,author,text,created_at FROM ai_agent_room_messages WHERE room_id=? ORDER BY created_at DESC LIMIT 80').bind(ROOM).all<Record<string, any>>(),
      c.env.DB.prepare('SELECT id,title,detail,assigned_to,created_by,status,result,created_at,updated_at FROM ai_agent_room_tasks WHERE room_id=? ORDER BY updated_at DESC LIMIT 80').bind(ROOM).all<Record<string, any>>(),
      c.env.DB.prepare('SELECT id,member_id,name,mime,size,sha256,created_at FROM ai_agent_room_files WHERE room_id=? ORDER BY created_at DESC LIMIT 80').bind(ROOM).all<Record<string, any>>(),
      c.env.DB.prepare('SELECT id,actor,action,target,detail,created_at FROM ai_agent_room_activity WHERE room_id=? ORDER BY created_at DESC LIMIT 100').bind(ROOM).all<Record<string, any>>(),
      c.env.DB.prepare('SELECT id,member_id,kind,title,detail,risk,status,created_at,decided_by,decided_at FROM ai_agent_room_proposals WHERE room_id=? ORDER BY created_at DESC LIMIT 50').bind(ROOM).all<Record<string, any>>(),
      c.env.DB.prepare('SELECT COUNT(*) AS n FROM ai_agent_room_runs WHERE room_id=? AND day=?').bind(ROOM, day).first<{ n: number }>(),
      findDeepseekConn(c.env).catch(() => null),
    ]);
    return {
      room: { ...room, features: safeFeatures(jsonObj(room.features_json)), aiEnabled: Boolean(room.ai_enabled), aiDailyLimit: Number(room.ai_daily_limit) || 0 },
      features: FEATURES, featureCount: FEATURES.length, maxFeatures: MAX_FEATURES,
      agentCatalog: AGENT_BLUEPRINTS, agentCount: Number(members.results.filter((m) => m.status === 'active').length),
      permissions: PERMISSIONS, defaultPermissions: safePermissions(DEFAULT_PERMISSIONS),
      invites: invites.results.map(toInvite), members: members.results.map(toMember),
      messages: messages.results.reverse(), tasks: tasks.results, files: files.results, activity: events.results,
      proposals: proposals.results, connectedAs: who, maxMembers: Math.min(MAX_MEMBERS, Number(room.max_members) || MAX_MEMBERS),
      ai: { ...deepseekSummary(deepseek), enabled: Boolean(room.ai_enabled), dailyLimit: Number(room.ai_daily_limit) || 0, usedToday: Number(runCount?.n ?? 0), hardDailyMax: MAX_DAILY_AI_RUNS, maxTeamSize: Number(room.ai_team_max_size) || DEFAULT_TEAM_MAX_SIZE, concurrency: Number(room.ai_team_concurrency) || DEFAULT_TEAM_CONCURRENCY, maxTeamSizeLimit: MAX_TEAM_SIZE, maxConcurrencyLimit: MAX_TEAM_CONCURRENCY, defaultTeamSize: DEFAULT_TEAM_MAX_SIZE, defaultConcurrency: DEFAULT_TEAM_CONCURRENCY },
      github: room.github_repo ? { repo: room.github_repo, branch: room.github_branch, url: `https://github.com/${room.github_repo}`, issues: `https://github.com/${room.github_repo}/issues`, pulls: `https://github.com/${room.github_repo}/pulls`, actions: `https://github.com/${room.github_repo}/actions`, mode: 'links-and-in-room-drafts' } : null,
    };
  });

  on('POST', '/api/v2/hub/agent-room/messages', async (c) => {
    const who = await owner(c, d); const room = await assertRoom(c.env); requireFeature(room, 'chat.agent-messages');
    const b = await readJson<Record<string, any>>(c.req); const text = str(b.text, 4000).replaceAll('\u0000', '').trim();
    if (!text) fail(400, 'message_required', 'اكتب رسالة للغرفة.');
    await limitOrFail(c.env, 'agent-room-owner-message', 60, 3600);
    const id = uid('armg_'); const at = nowIso();
    await c.env.DB.prepare('INSERT INTO ai_agent_room_messages (id,room_id,member_id,author,text,created_at) VALUES (?,?,NULL,?,?,?)').bind(id, ROOM, 'المالك', text, at).run();
    await activity(c.env, who, 'owner.message.sent', id, text.slice(0, 120));
    return { ok: true, message: { id, author: 'المالك', text, created_at: at } };
  });
  on('DELETE', '/api/v2/hub/agent-room/messages/:id', async (c) => {
    const who = await owner(c, d); await assertRoom(c.env); const id = c.p[0]!;
    const row = await c.env.DB.prepare('SELECT author FROM ai_agent_room_messages WHERE id=? AND room_id=?').bind(id, ROOM).first<{ author: string }>();
    if (!row) fail(404, 'message_not_found', 'الرسالة غير موجودة داخل الغرفة.');
    await c.env.DB.prepare('DELETE FROM ai_agent_room_messages WHERE id=? AND room_id=?').bind(id, ROOM).run();
    await activity(c.env, who, 'message.deleted', id, `حذف رسالة ${row.author}`); return { ok: true };
  });

  on('POST', '/api/v2/hub/agent-room/invites', async (c) => {
    const who = await owner(c, d); const room = await assertRoom(c.env); const b = await readJson<Record<string, any>>(c.req);
    const displayName = str(b.displayName, 40).trim(); const inviteeKey = normalizeAgentKey(b.agentKey || displayName);
    if (b.role === 'coordinator' && inviteeKey !== 'cue') fail(400, 'coordinator_must_be_cue', 'Cue وحده هو قائد الغرفة؛ بقية الوكلاء دورهم agent.');
    const role = inviteeKey === 'cue' ? 'coordinator' : 'agent';
    if (displayName.length < 2 || !inviteeKey) fail(400, 'invalid_invitee', 'اكتب اسم الوكيل أو معرّفه.');
    await c.env.DB.prepare("UPDATE ai_agent_room_invites SET status='expired' WHERE room_id=? AND status='pending' AND expires_at<=?").bind(ROOM, nowIso()).run();
    const [count, pending, duplicate] = await Promise.all([
      c.env.DB.prepare("SELECT COUNT(*) AS n FROM ai_agent_room_members WHERE room_id=? AND status='active'").bind(ROOM).first<{ n: number }>(),
      c.env.DB.prepare("SELECT COUNT(*) AS n FROM ai_agent_room_invites WHERE room_id=? AND status='pending'").bind(ROOM).first<{ n: number }>(),
      c.env.DB.prepare("SELECT id FROM ai_agent_room_members WHERE room_id=? AND agent_key=? AND status='active' UNION ALL SELECT id FROM ai_agent_room_invites WHERE room_id=? AND invitee_key=? AND status='pending' LIMIT 1").bind(ROOM, inviteeKey, ROOM, inviteeKey).first(),
    ]);
    if (duplicate) fail(409, 'already_invited_or_member', 'هذا الوكيل عضو أو لديه دعوة معلّقة بالفعل.');
    if (Number(count?.n ?? 0) + Number(pending?.n ?? 0) >= Math.min(MAX_MEMBERS, Number(room.max_members) || MAX_MEMBERS)) fail(409, 'member_limit', 'وصلت الغرفة إلى حد الأعضاء أو الدعوات المعلّقة.');
    if (role === 'coordinator' && await c.env.DB.prepare("SELECT id FROM ai_agent_room_invites WHERE room_id=? AND role='coordinator' AND status IN ('pending','accepted') LIMIT 1").bind(ROOM).first()) fail(409, 'coordinator_exists', 'هناك دعوة أو عضوية نشطة لـCue بالفعل؛ ألغها أولًا إن أردت إعادة الدعوة.');
    const inviteId = uid('ari_'); const token = randomToken('safqa_invite_'); const tokenHash = await sha256(token); const at = nowIso();
    const expires = new Date(Date.now() + 7 * 86400_000).toISOString();
    await c.env.DB.prepare('INSERT INTO ai_agent_room_invites (id,room_id,invitee_key,display_name,role,token_hash,invited_by,status,expires_at,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .bind(inviteId, ROOM, inviteeKey, displayName, role, tokenHash, who.slice(0, 60), 'pending', expires, at).run();
    await activity(c.env, who, 'invite.created', inviteId, `دعوة ${displayName} · ${role}`);
    return jsonResponse({ ok: true, invite: { id: inviteId, invitee_key: inviteeKey, display_name: displayName, role, status: 'pending', expires_at: expires }, token, shownOnce: true }, 200, { 'cache-control': 'no-store, max-age=0' });
  });

  on('POST', '/api/v2/hub/agent-room/team-invites', async (c) => {
    const who = await owner(c, d); const room = await assertRoom(c.env); const b = await readJson<Record<string, any>>(c.req);
    const requested = Array.isArray(b.agentKeys) ? [...new Set(b.agentKeys.filter((x): x is string => typeof x === 'string'))] : [];
    const selected = requested.map((id) => AGENT_BLUEPRINTS.find((a) => a.id === id)).filter((x): x is (typeof AGENT_BLUEPRINTS)[number] => Boolean(x));
    if (!selected.length || selected.length > AGENT_BLUEPRINTS.length) fail(400, 'invalid_team', 'اختَر وكيلًا واحدًا على الأقل من كتالوج الغرفة.');
    await c.env.DB.prepare("UPDATE ai_agent_room_invites SET status='expired' WHERE room_id=? AND status='pending' AND expires_at<=?").bind(ROOM, nowIso()).run();
    const [count, pending] = await Promise.all([
      c.env.DB.prepare("SELECT COUNT(*) AS n FROM ai_agent_room_members WHERE room_id=? AND status='active'").bind(ROOM).first<{ n: number }>(),
      c.env.DB.prepare("SELECT COUNT(*) AS n FROM ai_agent_room_invites WHERE room_id=? AND status='pending'").bind(ROOM).first<{ n: number }>(),
    ]);
    const capacity = Math.min(MAX_MEMBERS, Number(room.max_members) || MAX_MEMBERS) - Number(count?.n ?? 0) - Number(pending?.n ?? 0);
    if (selected.length > capacity) fail(409, 'member_limit', `المتاح حاليًا ${Math.max(0, capacity)} دعوة فقط.`);
    const created: Record<string, any>[] = []; const skipped: { agentKey: string; reason: string }[] = [];
    for (const profile of selected) {
      const duplicate = await c.env.DB.prepare("SELECT id FROM ai_agent_room_members WHERE room_id=? AND agent_key=? AND status='active' UNION ALL SELECT id FROM ai_agent_room_invites WHERE room_id=? AND invitee_key=? AND status='pending' LIMIT 1").bind(ROOM, profile.id, ROOM, profile.id).first();
      if (duplicate) { skipped.push({ agentKey: profile.id, reason: 'عضو أو لديه دعوة معلّقة' }); continue; }
      const role = profile.id === 'cue' ? 'coordinator' : 'agent';
      if (role === 'coordinator' && await c.env.DB.prepare("SELECT id FROM ai_agent_room_invites WHERE room_id=? AND role='coordinator' AND status IN ('pending','accepted') LIMIT 1").bind(ROOM).first()) {
        skipped.push({ agentKey: profile.id, reason: 'Cue قائد موجود أو لديه دعوة معلّقة' }); continue;
      }
      const inviteId = uid('ari_'); const token = randomToken('safqa_invite_'); const at = nowIso(); const expires = new Date(Date.now() + 7 * 86400_000).toISOString();
      await c.env.DB.prepare('INSERT INTO ai_agent_room_invites (id,room_id,invitee_key,display_name,role,token_hash,invited_by,status,expires_at,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
        .bind(inviteId, ROOM, profile.id, profile.name, role, await sha256(token), who.slice(0, 60), 'pending', expires, at).run();
      await activity(c.env, who, 'invite.created', inviteId, `دعوة ${profile.name} · ${role}`);
      created.push({ invite: { id: inviteId, invitee_key: profile.id, display_name: profile.name, role, status: 'pending', expires_at: expires }, token, shownOnce: true });
    }
    return jsonResponse({ ok: true, created, skipped, explicitAcceptanceRequired: true, tokensShownOnce: true }, 200, { 'cache-control': 'no-store, max-age=0' });
  });

  on('POST', '/api/v2/hub/agent-room/invites/:id/revoke', async (c) => {
    const who = await owner(c, d); await assertRoom(c.env);
    const id = c.p[0]!; const res = await c.env.DB.prepare("UPDATE ai_agent_room_invites SET status='revoked',responded_at=? WHERE id=? AND room_id=? AND status='pending'").bind(nowIso(), id, ROOM).run();
    if (!Number(res.meta?.changes ?? 0)) fail(409, 'invite_not_pending', 'الدعوة لم تعد معلّقة.');
    await activity(c.env, who, 'invite.revoked', id); return { ok: true };
  });

  on('POST', '/api/v2/agent-room/invitations/respond', async (c) => {
    serviceOnly(c.env); await limitOrFail(c.env, `room-invite:${c.req.headers.get('cf-connecting-ip') ?? 'unknown'}`, 30, 3600);
    const b = await readJson<Record<string, any>>(c.req, 12_000);
    const inviteToken = String(b.inviteToken ?? '').trim(); const decision = String(b.decision ?? 'inspect');
    if (!/^safqa_invite_[A-Za-z0-9_-]{40,60}$/.test(inviteToken)) fail(401, 'invite_invalid', 'رمز الدعوة غير صالح.');
    const row = await c.env.DB.prepare('SELECT id,room_id,invitee_key,display_name,role,status,expires_at,created_at FROM ai_agent_room_invites WHERE token_hash=? AND room_id=? LIMIT 1').bind(await sha256(inviteToken), ROOM).first<Record<string, any>>();
    if (!row) fail(404, 'invite_not_found', 'الدعوة غير موجودة أو الرمز غير صحيح.');
    if (row.status !== 'pending' || Date.parse(row.expires_at) <= Date.now()) {
      if (row.status === 'pending') await c.env.DB.prepare("UPDATE ai_agent_room_invites SET status='expired' WHERE id=? AND status='pending'").bind(row.id).run();
      fail(409, 'invite_not_pending', 'الدعوة منتهية أو تم الرد عليها بالفعل.');
    }
    if (decision === 'inspect') return jsonResponse({ invitation: { room: 'غرفة وكلاء صفقة المستقلة', invitee: row.display_name, agentKey: row.invitee_key, role: row.role, expiresAt: row.expires_at, needsExplicitDecision: true }, choices: ['accept','decline'] }, 200, { 'cache-control': 'no-store, max-age=0' });
    if (decision !== 'accept' && decision !== 'decline') fail(400, 'invalid_decision', 'الاختيار لازم يكون accept أو decline.');
    const at = nowIso();
    if (decision === 'decline') {
      const res = await c.env.DB.prepare("UPDATE ai_agent_room_invites SET status='rejected',responded_at=? WHERE id=? AND status='pending' AND expires_at>?").bind(at, row.id, at).run();
      if (!Number(res.meta?.changes ?? 0)) fail(409, 'invite_not_pending', 'الدعوة لم تعد معلّقة.');
      await activity(c.env, row.display_name, 'invite.rejected', row.id); return jsonResponse({ ok: true, status: 'rejected', joined: false }, 200, { 'cache-control': 'no-store, max-age=0' });
    }
    const room = await assertRoom(c.env);
    const maxMembers = Math.min(MAX_MEMBERS, Number(room.max_members) || MAX_MEMBERS);
    const count = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM ai_agent_room_members WHERE room_id=? AND status='active'").bind(ROOM).first<{ n: number }>();
    if (Number(count?.n ?? 0) >= maxMembers) fail(409, 'member_limit', 'الغرفة ممتلئة حاليًا.');
    const token = randomToken('safqa_agent_'); const memberId = uid('arm_'); const tokenHash = await sha256(token);
    const statements = [
      c.env.DB.prepare("UPDATE ai_agent_room_invites SET status='accepted',responded_at=? WHERE id=? AND status='pending' AND expires_at>? AND (SELECT COUNT(*) FROM ai_agent_room_members WHERE room_id=? AND status='active')<? AND NOT EXISTS (SELECT 1 FROM ai_agent_room_members WHERE room_id=? AND agent_key=? AND status='active')").bind(at, row.id, at, ROOM, maxMembers, ROOM, row.invitee_key),
      c.env.DB.prepare("INSERT INTO ai_agent_room_members (id,room_id,invite_id,agent_key,display_name,role,token_hash,permissions_json,status,joined_at) SELECT ?,?,?,?,?,?,?,?, 'active', ? WHERE changes()=1")
        .bind(memberId, ROOM, row.id, row.invitee_key, row.display_name, row.role, tokenHash, SAFE_DEFAULT, at),
      c.env.DB.prepare("INSERT INTO ai_agent_room_activity (id,room_id,actor,action,target,detail,created_at) SELECT ?,?,?,?,?,?,? WHERE changes()=1")
        .bind(uid('ara_'), ROOM, row.display_name, 'member.joined', memberId, 'الدعوة قُبلت صراحةً', at),
    ];
    try {
      const result = await c.env.DB.batch(statements);
      if (!Number((result[0] as { meta?: { changes?: number } } | undefined)?.meta?.changes ?? 0)) {
        const currentCount = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM ai_agent_room_members WHERE room_id=? AND status='active'").bind(ROOM).first<{ n: number }>();
        if (Number(currentCount?.n ?? 0) >= maxMembers) fail(409, 'member_limit', 'الغرفة امتلأت قبل قبول الدعوة؛ لم تُنشأ عضوية.');
        fail(409, 'invite_not_pending', 'الدعوة لم تعد معلّقة أو للوكيل عضوية نشطة بالفعل.');
      }
      if (!Number((result[1] as { meta?: { changes?: number } } | undefined)?.meta?.changes ?? 0)) fail(409, 'invite_not_pending', 'لم تُنشأ العضوية؛ الدعوة لم تعد صالحة.');
    } catch (e) {
      if (['invite_not_pending', 'member_limit'].includes((e as { code?: string }).code ?? '')) throw e;
      fail(409, 'invite_not_pending', 'تعذّر قبول الدعوة؛ قد تم الرد عليها بالفعل.');
    }
    return jsonResponse({ ok: true, status: 'accepted', joined: true, memberId, accessToken: token, tokenShownOnce: true, permissions: safePermissions(DEFAULT_PERMISSIONS), note: 'احتفظ بالرمز؛ لن يظهر مرة أخرى. الصلاحيات الحساسة مقفولة افتراضيًا.' }, 200, { 'cache-control': 'no-store, max-age=0' });
  });

  on('POST', '/api/v2/hub/agent-room/members/:id/permissions', async (c) => {
    const who = await owner(c, d); await assertRoom(c.env); const id = c.p[0]!; const b = await readJson<Record<string, any>>(c.req);
    const permissions = safePermissions(b.permissions);
    const exists = await c.env.DB.prepare("SELECT id FROM ai_agent_room_members WHERE id=? AND room_id=? AND status='active'").bind(id, ROOM).first();
    if (!exists) fail(404, 'member_not_found', 'العضو غير موجود أو غير نشط.');
    await c.env.DB.prepare('UPDATE ai_agent_room_members SET permissions_json=? WHERE id=? AND room_id=?').bind(JSON.stringify(permissions), id, ROOM).run();
    await activity(c.env, who, 'permissions.updated', id, Object.entries(permissions).filter(([, v]) => v).map(([k]) => k).join(',') || 'كل الصلاحيات مقفولة');
    return { ok: true, permissions };
  });
  on('POST', '/api/v2/hub/agent-room/members/:id/revoke', async (c) => {
    const who = await owner(c, d); await assertRoom(c.env); const id = c.p[0]!;
    const member = await c.env.DB.prepare("SELECT invite_id FROM ai_agent_room_members WHERE id=? AND room_id=? AND status='active'").bind(id, ROOM).first<{ invite_id: string }>();
    if (!member) fail(404, 'member_not_found', 'العضو غير موجود أو أُلغي بالفعل.');
    const res = await c.env.DB.prepare("UPDATE ai_agent_room_members SET status='revoked',token_hash=? WHERE id=? AND room_id=? AND status='active'")
      .bind(`revoked:${uid('')}`, id, ROOM).run();
    if (!Number(res.meta?.changes ?? 0)) fail(404, 'member_not_found', 'العضو غير موجود أو أُلغي بالفعل.');
    await c.env.DB.prepare("UPDATE ai_agent_room_invites SET status='revoked',responded_at=? WHERE id=? AND status='accepted'").bind(nowIso(), member.invite_id).run();
    await activity(c.env, who, 'member.revoked', id); return { ok: true };
  });

  on('POST', '/api/v2/hub/agent-room/features', async (c) => {
    const who = await owner(c, d); const room = await assertRoom(c.env); const b = await readJson<Record<string, any>>(c.req);
    const patch = validFeaturePatch(b);
    if (!patch) fail(400, 'feature_locked', 'الميزة غير جاهزة أو لا تقبل التبديل بعد.');
    const current = safeFeatures(jsonObj(room.features_json)); current[patch.id] = patch.enabled;
    if (Object.keys(current).length > MAX_FEATURES) fail(400, 'feature_cap', 'تجاوزت الغرفة الحد الأقصى 150 ميزة.');
    await c.env.DB.prepare('UPDATE ai_agent_rooms SET features_json=?,updated_at=? WHERE id=?').bind(JSON.stringify(current), nowIso(), ROOM).run();
    await activity(c.env, who, 'feature.toggled', patch.id, patch.enabled ? 'مفعّلة' : 'متوقفة'); return { ok: true, features: current };
  });

  on('POST', '/api/v2/hub/agent-room/ai', async (c) => {
    const who = await owner(c, d); const room = await assertRoom(c.env); const b = await readJson<Record<string, any>>(c.req);
    if (typeof b.enabled !== 'boolean') fail(400, 'invalid_ai_setting', 'اختيار تشغيل الوكلاء لازم يكون تشغيلًا أو إيقافًا.');
    const limit = Math.round(Number(b.dailyLimit));
    if (!Number.isFinite(limit) || limit < 0 || limit > MAX_DAILY_AI_RUNS || (b.enabled && limit < 1)) fail(400, 'invalid_ai_limit', `الحد اليومي لازم يكون بين 0 و${MAX_DAILY_AI_RUNS}، ولازم يكون أكبر من صفر عند التشغيل.`);
    const maxTeamSize = Math.round(Number(b.maxTeamSize ?? room.ai_team_max_size ?? DEFAULT_TEAM_MAX_SIZE));
    const concurrency = Math.round(Number(b.concurrency ?? room.ai_team_concurrency ?? DEFAULT_TEAM_CONCURRENCY));
    if (!Number.isFinite(maxTeamSize) || maxTeamSize < MIN_TEAM_SIZE || maxTeamSize > MAX_TEAM_SIZE) fail(400, 'invalid_team_size_limit', `الحجم الأقصى للفريق لازم يكون بين ${MIN_TEAM_SIZE} و${MAX_TEAM_SIZE}.`);
    if (!Number.isFinite(concurrency) || concurrency < 1 || concurrency > Math.min(MAX_TEAM_CONCURRENCY, maxTeamSize - 1)) fail(400, 'invalid_team_concurrency', `التوازي لازم يكون بين 1 و${Math.min(MAX_TEAM_CONCURRENCY, maxTeamSize - 1)}.`);
    if (b.enabled) {
      const conn = await findDeepseekConn(c.env).catch(() => null);
      if (!conn) fail(409, 'deepseek_not_connected', 'فعّل اتصال Numes المحفوظ على موديل DeepSeek منتهي بـ :free ومتاح للوكلاء؛ لم يتم تشغيل أي طلب.');
      const features = await c.env.DB.prepare('SELECT features_json FROM ai_agent_rooms WHERE id=?').bind(ROOM).first<{ features_json: string }>();
      requireFeature({ features_json: features?.features_json }, 'workspace.deepseek-run');
    }
    await c.env.DB.prepare('UPDATE ai_agent_rooms SET ai_enabled=?,ai_daily_limit=?,ai_team_max_size=?,ai_team_concurrency=?,updated_at=? WHERE id=?').bind(b.enabled ? 1 : 0, limit, maxTeamSize, concurrency, nowIso(), ROOM).run();
    await activity(c.env, who, 'ai.settings.updated', ROOM, `${b.enabled ? 'enabled' : 'disabled'} · dailyLimit=${limit} · teamMax=${maxTeamSize} · concurrency=${concurrency}`);
    return { ok: true, enabled: b.enabled, dailyLimit: limit, hardDailyMax: MAX_DAILY_AI_RUNS, maxTeamSize, concurrency };
  });

  on('POST', '/api/v2/hub/agent-room/tasks', async (c) => {
    const who = await owner(c, d); const room = await assertRoom(c.env); requireFeature(room, 'tasks.task-board');
    const b = await readJson<Record<string, any>>(c.req); const title = str(b.title, 120).trim(); const detail = str(b.detail, 2000).trim();
    if (!title) fail(400, 'task_title_required', 'اكتب عنوان المهمة.');
    let assigned = b.assignedTo ? str(b.assignedTo, 80) : null;
    if (assigned && !await c.env.DB.prepare("SELECT id FROM ai_agent_room_members WHERE id=? AND room_id=? AND status='active'").bind(assigned, ROOM).first()) fail(400, 'invalid_assignee', 'اختر عضوًا نشطًا من الغرفة.');
    const id = uid('art_'); const at = nowIso();
    await c.env.DB.prepare('INSERT INTO ai_agent_room_tasks (id,room_id,title,detail,assigned_to,created_by,status,result,created_at,updated_at) VALUES (?,?,?,?,?,?,?,NULL,?,?)')
      .bind(id, ROOM, title, detail, assigned, who.slice(0, 60), 'todo', at, at).run();
    await activity(c.env, who, 'task.created', id, title); return { ok: true, taskId: id };
  });
  on('POST', '/api/v2/hub/agent-room/tasks/:id', async (c) => {
    const who = await owner(c, d); await assertRoom(c.env); const b = await readJson<Record<string, any>>(c.req); const id = c.p[0]!;
    const status = ['todo','doing','blocked','done'].includes(String(b.status)) ? String(b.status) : null;
    if (!status) fail(400, 'invalid_status', 'حالة المهمة غير صالحة.');
    const res = await c.env.DB.prepare('UPDATE ai_agent_room_tasks SET status=?,result=?,updated_at=? WHERE id=? AND room_id=?')
      .bind(status, typeof b.result === 'string' ? str(b.result, 2000) : null, nowIso(), id, ROOM).run();
    if (!Number(res.meta?.changes ?? 0)) fail(404, 'task_not_found', 'المهمة غير موجودة.');
    await activity(c.env, who, 'task.updated', id, status); return { ok: true };
  });
  on('DELETE', '/api/v2/hub/agent-room/tasks/:id', async (c) => {
    const who = await owner(c, d); await assertRoom(c.env); const id = c.p[0]!;
    const row = await c.env.DB.prepare('SELECT title FROM ai_agent_room_tasks WHERE id=? AND room_id=?').bind(id, ROOM).first<{ title: string }>();
    if (!row) fail(404, 'task_not_found', 'المهمة غير موجودة.');
    await c.env.DB.prepare('DELETE FROM ai_agent_room_tasks WHERE id=? AND room_id=?').bind(id, ROOM).run();
    await activity(c.env, who, 'task.deleted', id, row.title); return { ok: true };
  });

  on('POST', '/api/v2/hub/agent-room/github', async (c) => {
    const who = await owner(c, d); await assertRoom(c.env); const b = await readJson<Record<string, any>>(c.req);
    const repo = String(b.repo ?? '').trim().replace(/^https:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/\/$/, '');
    if (!/^[A-Za-z0-9_.-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/.test(repo) || repo.includes('..')) fail(400, 'invalid_github_repo', 'اكتب المستودع بصيغة owner/repo أو رابط github.com.');
    const branch = String(b.branch ?? 'main').trim().slice(0, 80);
    if (!/^[A-Za-z0-9._/-]{1,80}$/.test(branch) || branch.startsWith('-') || branch.includes('..')) fail(400, 'invalid_branch', 'اسم الفرع غير صالح.');
    await c.env.DB.prepare('UPDATE ai_agent_rooms SET github_repo=?,github_branch=?,updated_at=? WHERE id=?').bind(repo, branch, nowIso(), ROOM).run();
    await activity(c.env, who, 'github.repository_linked', repo, `فرع ${branch} · روابط ومسودات داخل الغرفة فقط`);
    return { ok: true, repo, branch, mode: 'links-and-in-room-drafts', note: 'تم حفظ روابط المستودع فقط؛ لم يُربط توكن GitHub، ولا يوجد دمج أو نشر على GitHub.' };
  });

  on('POST', '/api/v2/hub/agent-room/proposals/:id', async (c) => {
    const who = await owner(c, d); await assertRoom(c.env); const b = await readJson<Record<string, any>>(c.req); const decision = b.decision;
    if (decision !== 'approve' && decision !== 'reject') fail(400, 'invalid_decision', 'القرار لازم يكون approve أو reject.');
    const status = decision === 'approve' ? 'accepted' : 'rejected'; const at = nowIso();
    const res = await c.env.DB.prepare("UPDATE ai_agent_room_proposals SET status=?,decided_by=?,decided_at=? WHERE id=? AND room_id=? AND status='pending'")
      .bind(status, who.slice(0, 60), at, c.p[0]!, ROOM).run();
    if (!Number(res.meta?.changes ?? 0)) fail(409, 'proposal_not_pending', 'المسودة لم تعد معلّقة.');
    await activity(c.env, who, `github.draft.${status}`, c.p[0]!, 'قرار داخل الغرفة فقط؛ لم تُنشأ Issue أو PR على GitHub.');
    return { ok: true, status, executed: false, note: 'هذا قبول/رفض لمسودة داخل الغرفة فقط، وليس إنشاءً أو دمجًا على GitHub.' };
  });

  on('POST', '/api/v2/hub/agent-room/files', async (c) => {
    const who = await owner(c, d); const room = await assertRoom(c.env); requireFeature(room, 'files.file-sharing');
    await limitOrFail(c.env, `agent-room-file-owner:${who}`, 30, 3600);
    const b = await readJson<Record<string, any>>(c.req, 3_100_000);
    const file = await createFile(c.env, null, b.name, b.mime, b.contentBase64); await activity(c.env, who, 'file.upload.owner', file.id, file.name); return { ok: true, file };
  });
  on('GET', '/api/v2/hub/agent-room/files/:id', async (c) => { await owner(c, d); await assertRoom(c.env); return filePayload(c.env, c.p[0]!); });
  on('DELETE', '/api/v2/hub/agent-room/files/:id', async (c) => {
    const who = await owner(c, d); await assertRoom(c.env); const id = c.p[0]!;
    const row = await c.env.DB.prepare('SELECT name FROM ai_agent_room_files WHERE id=? AND room_id=?').bind(id, ROOM).first<{ name: string }>();
    if (!row) fail(404, 'file_not_found', 'الملف غير موجود.');
    await c.env.DB.prepare('DELETE FROM ai_agent_room_files WHERE id=? AND room_id=?').bind(id, ROOM).run();
    await activity(c.env, who, 'file.deleted', id, row.name); return { ok: true };
  });

  // Only three existing, reversible site-content tools are callable here. The delegated permission is the authorization;
  // no per-action owner approval is inserted. No deployments, payment processing, arbitrary user deletion or bans.
  on('POST', '/api/v2/agent-room/actions/site', async (c) => {
    const member = await memberAuth(c); requirePerm(member, 'site.publish'); const room = await assertRoom(c.env); const b = await readJson<Record<string, any>>(c.req);
    await limitOrFail(c.env, `agent-room-site:${member.id}`, 20, 86400);
    const toolId = String(b.action ?? '');
    if (!['site.banner','site.announce','site.flag'].includes(toolId)) fail(400, 'site_action_not_supported', 'المتاح هنا نشر شريط أو إعلان أو تغيير علم ميزة فقط.');
    const tool = toolById(toolId);
    if (!tool?.apply) fail(503, 'site_action_unavailable', 'إجراء النشر غير متاح حاليًا.');
    let args: Record<string, any>;
    if (toolId === 'site.banner') {
      const text = str(b.ar, 140).trim(); if (!text) fail(400, 'banner_required', 'اكتب نص الشريط.');
      args = { ar: text, level: LEVELS.has(String(b.level)) ? String(b.level) : 'info', on: b.on !== false };
    } else if (toolId === 'site.announce') {
      const title = str(b.title, 120).trim(); const body = str(b.body, 600).trim();
      if (!title || !body) fail(400, 'announcement_required', 'العنوان ونص الإعلان مطلوبان.');
      args = { title, body, level: LEVELS.has(String(b.level)) ? String(b.level) : 'info' };
    } else {
      const key = String(b.key ?? ''); if (!/^[a-z0-9_]{2,40}$/.test(key) || typeof b.enabled !== 'boolean') fail(400, 'invalid_flag', 'اسم الميزة أو حالتها غير صالحة.');
      args = { key, enabled: b.enabled };
    }
    try {
      const result = await tool.apply(c.env, `agent-room:${member.agent_key}`, args, null);
      await activity(c.env, member.display_name, result.ok ? 'site.action.executed' : 'site.action.failed', toolId, `${toolId} · ${str(result.note, 180)}`);
      return { ok: result.ok, action: toolId, result };
    } catch (e) {
      await activity(c.env, member.display_name, 'site.action.failed', toolId, `${toolId} · ${String(e).slice(0, 180)}`);
      fail(502, 'site_action_failed', 'تعذّر تنفيذ إجراء صفقة؛ سجّلت الغرفة المحاولة والنتيجة.');
    }
  });

  // Moderation must reference actual published Safqa content. The existing rules engine decides the applicable
  // penalty; its established severity limits and appeal/proposal process remain in force.
  on('POST', '/api/v2/agent-room/moderation/check', async (c) => {
    const member = await memberAuth(c); requirePerm(member, 'moderation.enforce'); await assertRoom(c.env);
    const b = await readJson<Record<string, any>>(c.req); const kind = String(b.kind ?? ''); const contentId = str(b.contentId, 80);
    const types: Record<string, { table: string; where: string }> = { post: { table: 'posts', where: 'community' }, comment: { table: 'comments', where: 'community' }, message: { table: 'messages', where: 'chat' } };
    const type = types[kind]; if (!type || !contentId) fail(400, 'moderation_target_required', 'اختَر منشورًا أو تعليقًا أو رسالة موجودة في صفقة.');
    await limitOrFail(c.env, `agent-room-moderation:${member.id}`, 30, 86400);
    const content = await c.env.DB.prepare(`SELECT id,author_id,text,status FROM ${type.table} WHERE id=? LIMIT 1`).bind(contentId).first<{ id: string; author_id: string; text: string; status: string }>();
    if (!content || content.status !== 'visible') fail(404, 'moderation_content_not_found', 'المحتوى غير موجود أو لم يعد ظاهرًا.');
    if (!content.author_id || content.author_id.startsWith('agent:')) fail(400, 'moderation_target_not_user', 'هذا المسار مخصص لمحتوى أعضاء صفقة فقط.');
    const target = await getUser(c.env, content.author_id);
    if (!target) fail(404, 'moderation_user_not_found', 'صاحب المحتوى غير موجود.');
    try {
      const result = await enforceSafqaRules(c.env, { user: target, admin: false }, str(content.text, 5000), type.where, [], contentId);
      if (!result) {
        await activity(c.env, member.display_name, 'moderation.no_violation', contentId, `${kind} · لم ترصد قواعد صفقة مخالفة`);
        return { ok: true, violation: false, action: null, note: 'لم يرصد محرك قواعد صفقة مخالفة؛ لم تُفرض عقوبة.' };
      }
      const p = result.penalty;
      await activity(c.env, member.display_name, 'moderation.rule_enforced', contentId, `${kind} · ${p.rules.join(',')} · ${p.action} · ${str(p.source, 40)}`);
      return { ok: true, violation: true, blocked: result.blocked, penalty: p, policy: 'تم تطبيق ما يسمح به محرك قواعد صفقة؛ الإجراءات الأشد تظل خاضعة لمسار التظلم/المراجعة المعتمد.' };
    } catch (e) {
      await activity(c.env, member.display_name, 'moderation.check_failed', contentId, `${kind} · ${String(e).slice(0, 140)}`);
      fail(502, 'moderation_check_failed', 'تعذّر فحص المحتوى وفق قواعد صفقة؛ لم تُعلن الغرفة عن عقوبة غير مؤكدة.');
    }
  });

  on('POST', '/api/v2/agent-room/ai/respond', async (c) => {
    const member = await memberAuth(c); requirePerm(member, 'agents.run'); const room = await assertRoom(c.env); requireFeature(room, 'workspace.deepseek-run');
    if (!room.ai_enabled || Number(room.ai_daily_limit) < 1) fail(403, 'ai_room_disabled', 'تشغيل الوكلاء متوقف أو حدّه اليومي صفر.');
    const conn = await findDeepseekConn(c.env).catch(() => null);
    if (!conn) fail(503, 'deepseek_not_connected', 'لا يوجد اتصال Numes متوافق مع DeepSeek :free ومتاح للوكلاء؛ لم يُرسل أي طلب.');
    const b = await readJson<Record<string, any>>(c.req, 12_000); const prompt = str(b.text, 4000).replaceAll('\u0000', '').trim();
    if (!prompt) fail(400, 'prompt_required', 'اكتب ما تريد من الوكيل إنجازه.');
    await limitOrFail(c.env, `agent-room-ai:${member.id}`, 20, 3600);
    const day = cairoDay(); const runId = uid('arr_'); const at = nowIso(); const limit = Math.min(MAX_DAILY_AI_RUNS, Number(room.ai_daily_limit));
    const reservation = await c.env.DB.prepare("INSERT INTO ai_agent_room_runs (id,room_id,member_id,day,status,model,created_at,completed_at) SELECT ?,?,?,?,'running',NULL,?,NULL WHERE (SELECT COUNT(*) FROM ai_agent_room_runs WHERE room_id=? AND day=?) < ?")
      .bind(runId, ROOM, member.id, day, at, ROOM, day, limit).run();
    if (!Number(reservation.meta?.changes ?? 0)) fail(429, 'ai_daily_limit_reached', 'وصلت الغرفة لحد طلبات DeepSeek الذي حدده المالك اليوم.');
    const system = agentSystem(member);
    let answer: Awaited<ReturnType<typeof chatViaConn>> = null;
    try {
      answer = await chatViaConn(c.env, conn, [{ role: 'system', content: system }, { role: 'user', content: prompt }], 700, 0.3);
    } catch { answer = null; }
    if (!answer?.text) {
      await c.env.DB.prepare("UPDATE ai_agent_room_runs SET status='failed',completed_at=? WHERE id=? AND room_id=?").bind(nowIso(), runId, ROOM).run();
      await activity(c.env, member.display_name, 'agent.ai_failed', runId, 'DeepSeek لم يُرجع ردًا صالحًا');
      fail(502, 'deepseek_request_failed', 'لم يصل رد صالح من DeepSeek؛ احتُسبت المحاولة ضمن الحد اليومي للحماية من التكرار.');
    }
    const response = str(answer.text, 5000).replaceAll('\u0000', '').trim(); const doneAt = nowIso();
    const userMessageId = uid('armg_'); const answerMessageId = uid('armg_');
    await c.env.DB.batch([
      c.env.DB.prepare('INSERT INTO ai_agent_room_messages (id,room_id,member_id,author,text,created_at) VALUES (?,?,?,?,?,?)').bind(userMessageId, ROOM, member.id, member.display_name, prompt, at),
      c.env.DB.prepare('INSERT INTO ai_agent_room_messages (id,room_id,member_id,author,text,created_at) VALUES (?,?,?,?,?,?)').bind(answerMessageId, ROOM, member.id, `DeepSeek · ${member.display_name}`, response, doneAt),
      c.env.DB.prepare("UPDATE ai_agent_room_runs SET status='complete',model=?,completed_at=? WHERE id=? AND room_id=?").bind(str(answer.model, 120), doneAt, runId, ROOM),
      c.env.DB.prepare('INSERT INTO ai_agent_room_activity (id,room_id,actor,action,target,detail,created_at) VALUES (?,?,?,?,?,?,?)').bind(uid('ara_'), ROOM, member.display_name, 'agent.ai.responded', runId, `${str(answer.model, 100)} · ${day}`, doneAt),
    ]);
    const used = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM ai_agent_room_runs WHERE room_id=? AND day=?').bind(ROOM, day).first<{ n: number }>();
    return { ok: true, runId, model: answer.model, answer: response, usedToday: Number(used?.n ?? 0), dailyLimit: limit };
  });

  on('POST', '/api/v2/hub/agent-room/ai/team-run', async (c) => {
    const who = await owner(c, d); const room = await assertRoom(c.env); requireFeature(room, 'workspace.deepseek-run');
    if (!room.ai_enabled || Number(room.ai_daily_limit) < 1) fail(403, 'ai_room_disabled', 'تشغيل الفريق متوقف أو حدّه اليومي صفر.');
    const b = await readJson<Record<string, any>>(c.req, 12_000); const prompt = str(b.text, 4000).replaceAll('\u0000', '').trim();
    const teamSize = Math.round(Number(b.teamSize));
    const maxTeamSize = Math.min(MAX_TEAM_SIZE, Number(room.ai_team_max_size) || DEFAULT_TEAM_MAX_SIZE);
    const concurrency = Math.min(MAX_TEAM_CONCURRENCY, Number(room.ai_team_concurrency) || DEFAULT_TEAM_CONCURRENCY);
    if (!prompt) fail(400, 'prompt_required', 'اكتب المطلوب من الفريق.');
    if (!Number.isFinite(teamSize) || teamSize < MIN_TEAM_SIZE || teamSize > maxTeamSize) fail(400, 'invalid_team_size', `حجم الجولة لازم يكون بين ${MIN_TEAM_SIZE} و${maxTeamSize} وكلاء وفق الحد المحفوظ.`);
    await limitOrFail(c.env, 'agent-room-team-run', 6, 3600);
    const conn = await findDeepseekConn(c.env).catch(() => null);
    if (!conn) fail(503, 'deepseek_not_connected', 'لا يوجد اتصال Numes متوافق مع DeepSeek :free ومتاح للوكلاء؛ لم يُرسل أي طلب.');
    const roster = (await c.env.DB.prepare("SELECT id,room_id,agent_key,display_name,role,permissions_json,status FROM ai_agent_room_members WHERE room_id=? AND status='active' ORDER BY role DESC,joined_at ASC LIMIT 150").bind(ROOM).all<Member>()).results;
    const eligible = roster.filter((m) => hasPermission(jsonObj(m.permissions_json), 'agents.run'));
    const cue = eligible.find((m) => m.role === 'coordinator' && m.agent_key === 'cue');
    if (!cue) fail(409, 'cue_not_ready', 'اقبل دعوة Cue كمنسق وامنحه agents.run أولًا.');
    const team = [cue, ...eligible.filter((m) => m.id !== cue.id).slice(0, teamSize - 1)];
    if (team.length < teamSize) fail(409, 'team_not_ready', `الجولة تحتاج Cue و${teamSize - 1} وكلاء نشطين لديهم agents.run؛ المتاح الآن ${eligible.length}.`);
    const day = cairoDay(); const limit = Math.min(MAX_DAILY_AI_RUNS, Number(room.ai_daily_limit)); const estimate = estimateTeamRun(teamSize); const callsNeeded = estimate.calls;
    const usedBefore = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM ai_agent_room_runs WHERE room_id=? AND day=?').bind(ROOM, day).first<{ n: number }>();
    if (Number(usedBefore?.n ?? 0) + callsNeeded > limit) fail(429, 'ai_daily_limit_reached', `هذه الجولة تحتاج ${callsNeeded} نداءات DeepSeek، والمتبقي اليوم ${Math.max(0, limit - Number(usedBefore?.n ?? 0))}.`);
    const slots = [cue, ...team.slice(1), cue]; const runIds = slots.map(() => uid('arr_')); const at = nowIso();
    const reservationRows = slots.map((member, i) => `SELECT ?,?,?,?,'running',NULL,?,NULL`).join(' UNION ALL ');
    const reservationArgs = slots.flatMap((member, i) => [runIds[i], ROOM, member.id, day, at]);
    const reservation = await c.env.DB.prepare(`INSERT INTO ai_agent_room_runs (id,room_id,member_id,day,status,model,created_at,completed_at) SELECT * FROM (${reservationRows}) AS pending WHERE (SELECT COUNT(*) FROM ai_agent_room_runs WHERE room_id=? AND day=?) + ? <= ?`)
      .bind(...reservationArgs, ROOM, day, callsNeeded, limit).run();
    if (Number(reservation.meta?.changes ?? 0) !== callsNeeded) fail(429, 'ai_daily_limit_reached', 'تغيّر حد DeepSeek اليومي أثناء تجهيز الجولة؛ لم يُرسل أي طلب.');

    const runOne = async (member: Member, phase: 'plan' | 'work' | 'synthesis', content: string, runId: string) => {
      let answer: Awaited<ReturnType<typeof chatViaConn>> = null;
      try { answer = await chatViaConn(c.env, conn, [{ role: 'system', content: agentSystem(member, phase) }, { role: 'user', content }], phase === 'synthesis' ? 750 : 500, 0.3); } catch { answer = null; }
      const completedAt = nowIso();
      await c.env.DB.prepare("UPDATE ai_agent_room_runs SET status=?,model=?,completed_at=? WHERE id=? AND room_id=?")
        .bind(answer?.text ? 'complete' : 'failed', answer?.model ? str(answer.model, 120) : null, completedAt, runId, ROOM).run();
      return answer?.text ? { member, text: str(answer.text, 4500).replaceAll('\u0000', '').trim(), model: str(answer.model, 120) } : null;
    };
    const plan = await runOne(cue, 'plan', `طلب المالك: ${prompt}\nخطط لتوزيع العمل على الوكلاء النشطين التاليين: ${team.slice(1).map((m) => `${m.display_name} (${m.agent_key})`).join('، ')}. أخرج خطة قصيرة وزوايا محددة لكل وكيل.`, runIds[0]!);
    if (!plan) {
      await c.env.DB.prepare(`DELETE FROM ai_agent_room_runs WHERE room_id=? AND id IN (${runIds.slice(1).map(() => '?').join(',')})`)
        .bind(ROOM, ...runIds.slice(1)).run();
      await activity(c.env, who, 'agent.team.failed', runIds[0]!, 'Cue لم يرجع خطة صالحة');
      fail(502, 'deepseek_team_failed', 'Cue لم يرجع خطة صالحة؛ لم يبدأ الوكلاء الآخرون.');
    }
    const specialists = team.slice(1); const specialistResults: (Awaited<ReturnType<typeof runOne>>)[] = [];
    for (let start = 0; start < specialists.length; start += concurrency) {
      const batch = specialists.slice(start, start + concurrency);
      const results = await Promise.all(batch.map((member, offset) => {
        const index = start + offset;
        return runOne(member, 'work', `طلب المالك: ${prompt}\nخطة Cue: ${plan.text}\nقدّم تحليلًا من تخصصك، مع النتائج والمخاطر وما يحتاج تحققًا.`, runIds[index + 1]!);
      }));
      specialistResults.push(...results);
    }
    const reports = specialistResults.map((result, i) => `${team[i + 1]!.display_name}: ${result?.text ?? 'لم يصل رد صالح'}`).join('\n\n');
    const final = await runOne(cue, 'synthesis', `طلب المالك: ${prompt}\nخطة Cue: ${plan.text}\nتقارير الوكلاء:\n${reports}\n\nقدّم خلاصة نهائية موحدة، وافصل المعلومة المؤكدة عن عدم اليقين.`, runIds[callsNeeded - 1]!);
    const doneAt = nowIso(); const outputRows = [plan, ...specialistResults.filter(Boolean), ...(final ? [final] : [])];
    const statements = [c.env.DB.prepare('INSERT INTO ai_agent_room_messages (id,room_id,member_id,author,text,created_at) VALUES (?,?,NULL,?,?,?)').bind(uid('armg_'), ROOM, 'المالك', prompt, at)];
    for (const [i, result] of outputRows.entries()) statements.push(c.env.DB.prepare('INSERT INTO ai_agent_room_messages (id,room_id,member_id,author,text,created_at) VALUES (?,?,?,?,?,?)')
      .bind(uid('armg_'), ROOM, result.member.id, i === 0 ? 'Cue · خطة' : result.member.id === cue.id ? 'Cue · الخلاصة' : result.member.display_name, result.text, doneAt));
    await c.env.DB.batch(statements);
    await activity(c.env, who, final ? 'agent.team.completed' : 'agent.team.partial', runIds[0]!, `${team.map((m) => m.display_name).join('، ')} · ${callsNeeded} نداءات DeepSeek`);
    const used = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM ai_agent_room_runs WHERE room_id=? AND day=?').bind(ROOM, day).first<{ n: number }>();
    return { ok: Boolean(final), runIds, team: team.map((m) => ({ key: m.agent_key, name: m.display_name, role: m.role })), plan: plan.text, specialists: specialistResults.map((result, i) => ({ name: team[i + 1]!.display_name, answer: result?.text ?? null })), answer: final?.text ?? 'لم يرجع Cue خلاصة نهائية؛ النتائج الجزئية محفوظة في رسائل الغرفة.', callsUsed: callsNeeded, maxOutputTokens: estimate.maxOutputTokens, specialistConcurrency: concurrency, usedToday: Number(used?.n ?? 0), dailyLimit: limit };
  });

  // Agent API: independent access tokens are issued only after explicit acceptance; no owner bypass.
  on('GET', '/api/v2/agent-room/state', async (c) => {
    const member = await memberAuth(c); requirePerm(member, 'room.read'); const room = await assertRoom(c.env); const p = jsonObj(member.permissions_json);
    const [messages, tasks, files, events, proposals, members] = await Promise.all([
      hasPermission(p, 'messages.read') ? c.env.DB.prepare('SELECT id,author,text,created_at FROM ai_agent_room_messages WHERE room_id=? ORDER BY created_at DESC LIMIT 80').bind(ROOM).all() : Promise.resolve({ results: [] }),
      hasPermission(p, 'tasks.read') ? c.env.DB.prepare('SELECT id,title,detail,assigned_to,created_by,status,result,created_at,updated_at FROM ai_agent_room_tasks WHERE room_id=? ORDER BY updated_at DESC LIMIT 80').bind(ROOM).all() : Promise.resolve({ results: [] }),
      hasPermission(p, 'files.read') ? c.env.DB.prepare('SELECT id,name,mime,size,sha256,created_at FROM ai_agent_room_files WHERE room_id=? ORDER BY created_at DESC LIMIT 80').bind(ROOM).all() : Promise.resolve({ results: [] }),
      hasPermission(p, 'activity.read') ? c.env.DB.prepare('SELECT actor,action,target,detail,created_at FROM ai_agent_room_activity WHERE room_id=? ORDER BY created_at DESC LIMIT 80').bind(ROOM).all() : Promise.resolve({ results: [] }),
      hasPermission(p, 'github.read') ? c.env.DB.prepare("SELECT id,kind,title,detail,risk,status,created_at FROM ai_agent_room_proposals WHERE room_id=? ORDER BY created_at DESC LIMIT 50").bind(ROOM).all() : Promise.resolve({ results: [] }),
      c.env.DB.prepare("SELECT id,agent_key,display_name,role,status FROM ai_agent_room_members WHERE room_id=? AND status='active' ORDER BY role DESC,display_name LIMIT 150").bind(ROOM).all(),
    ]);
    const github = hasPermission(p, 'github.read') && room.github_repo ? { repo: room.github_repo, branch: room.github_branch, url: `https://github.com/${room.github_repo}`, issues: `https://github.com/${room.github_repo}/issues`, pulls: `https://github.com/${room.github_repo}/pulls`, actions: `https://github.com/${room.github_repo}/actions`, mode: 'links-and-in-room-drafts' } : null;
    return { room: { id: ROOM, title: room.title, features: safeFeatures(jsonObj(room.features_json)), github, aiEnabled: Boolean(room.ai_enabled), aiDailyLimit: Number(room.ai_daily_limit) || 0 }, member: { id: member.id, key: member.agent_key, name: member.display_name, role: member.role, permissions: safePermissions(p) }, members: members.results, messages: messages.results.reverse(), tasks: tasks.results, files: files.results, activity: events.results, githubDrafts: proposals.results };
  });
  on('POST', '/api/v2/agent-room/messages', async (c) => {
    const member = await memberAuth(c); requirePerm(member, 'messages.send'); const room = await assertRoom(c.env); requireFeature(room, 'chat.agent-messages');
    const b = await readJson<Record<string, any>>(c.req); const text = String(b.text ?? '').replaceAll('\u0000', '').trim().slice(0, 4000);
    if (!text) fail(400, 'message_required', 'اكتب رسالة.');
    await limitOrFail(c.env, `agent-room-message:${member.id}`, 60, 3600);
    const id = uid('armg_'); const at = nowIso();
    await c.env.DB.prepare('INSERT INTO ai_agent_room_messages (id,room_id,member_id,author,text,created_at) VALUES (?,?,?,?,?,?)').bind(id, ROOM, member.id, member.display_name, text, at).run();
    await activity(c.env, member.display_name, 'message.sent', id, text.slice(0, 120)); return { ok: true, message: { id, author: member.display_name, text, created_at: at } };
  });
  on('DELETE', '/api/v2/agent-room/messages/:id', async (c) => {
    const member = await memberAuth(c); await assertRoom(c.env); const id = c.p[0]!;
    const row = await c.env.DB.prepare('SELECT member_id,author FROM ai_agent_room_messages WHERE id=? AND room_id=?').bind(id, ROOM).first<{ member_id: string; author: string }>();
    if (!row) fail(404, 'message_not_found', 'الرسالة غير موجودة.');
    if (row.member_id === member.id) requirePerm(member, 'messages.delete'); else requirePerm(member, 'room.data.delete');
    await c.env.DB.prepare('DELETE FROM ai_agent_room_messages WHERE id=? AND room_id=?').bind(id, ROOM).run();
    await activity(c.env, member.display_name, 'message.deleted', id, `حذف رسالة ${row.author}`); return { ok: true };
  });
  on('POST', '/api/v2/agent-room/tasks', async (c) => {
    const member = await memberAuth(c); requirePerm(member, 'tasks.create'); const room = await assertRoom(c.env); requireFeature(room, 'tasks.task-board');
    const b = await readJson<Record<string, any>>(c.req); const title = str(b.title, 120).trim(); const detail = str(b.detail, 2000).trim();
    if (!title) fail(400, 'task_title_required', 'اكتب عنوان المهمة.');
    let assigned: string | null = null;
    if (b.assignedTo) {
      requirePerm(member, 'tasks.assign'); assigned = str(b.assignedTo, 80);
      if (!await c.env.DB.prepare("SELECT id FROM ai_agent_room_members WHERE id=? AND room_id=? AND status='active'").bind(assigned, ROOM).first()) fail(400, 'invalid_assignee', 'العضو المعيّن غير موجود.');
    }
    const id = uid('art_'); const at = nowIso();
    await c.env.DB.prepare('INSERT INTO ai_agent_room_tasks (id,room_id,title,detail,assigned_to,created_by,status,result,created_at,updated_at) VALUES (?,?,?,?,?,?,?,NULL,?,?)').bind(id, ROOM, title, detail, assigned, member.id, 'todo', at, at).run();
    await activity(c.env, member.display_name, 'task.created', id, title); return { ok: true, taskId: id };
  });
  on('POST', '/api/v2/agent-room/tasks/:id', async (c) => {
    const member = await memberAuth(c); const b = await readJson<Record<string, any>>(c.req); const id = c.p[0]!;
    const task = await c.env.DB.prepare('SELECT id,assigned_to FROM ai_agent_room_tasks WHERE id=? AND room_id=?').bind(id, ROOM).first<{ id: string; assigned_to: string | null }>();
    if (!task) fail(404, 'task_not_found', 'المهمة غير موجودة.');
    if (task.assigned_to !== member.id) requirePerm(member, 'tasks.assign'); else requirePerm(member, 'tasks.update');
    const status = ['todo','doing','blocked','done'].includes(String(b.status)) ? String(b.status) : null;
    if (!status) fail(400, 'invalid_status', 'حالة المهمة غير صالحة.');
    if (status === 'done') requirePerm(member, 'tasks.complete');
    const result = typeof b.result === 'string' ? str(b.result, 2000) : null;
    await c.env.DB.prepare('UPDATE ai_agent_room_tasks SET status=?,result=?,updated_at=? WHERE id=? AND room_id=?').bind(status, result, nowIso(), id, ROOM).run();
    await activity(c.env, member.display_name, 'task.updated', id, status); return { ok: true };
  });
  on('DELETE', '/api/v2/agent-room/tasks/:id', async (c) => {
    const member = await memberAuth(c); requirePerm(member, 'room.data.delete'); await assertRoom(c.env); const id = c.p[0]!;
    const row = await c.env.DB.prepare('SELECT title FROM ai_agent_room_tasks WHERE id=? AND room_id=?').bind(id, ROOM).first<{ title: string }>();
    if (!row) fail(404, 'task_not_found', 'المهمة غير موجودة.');
    await c.env.DB.prepare('DELETE FROM ai_agent_room_tasks WHERE id=? AND room_id=?').bind(id, ROOM).run();
    await activity(c.env, member.display_name, 'task.deleted', id, row.title); return { ok: true };
  });
  on('POST', '/api/v2/agent-room/files', async (c) => {
    const member = await memberAuth(c); requirePerm(member, 'files.upload'); const room = await assertRoom(c.env); requireFeature(room, 'files.file-sharing');
    await limitOrFail(c.env, `agent-room-file:${member.id}`, 15, 3600);
    const b = await readJson<Record<string, any>>(c.req, 3_100_000); return { ok: true, file: await createFile(c.env, member.id, b.name, b.mime, b.contentBase64) };
  });
  on('GET', '/api/v2/agent-room/files/:id', async (c) => {
    const member = await memberAuth(c); requirePerm(member, 'files.read'); await assertRoom(c.env); return filePayload(c.env, c.p[0]!);
  });
  on('DELETE', '/api/v2/agent-room/files/:id', async (c) => {
    const member = await memberAuth(c); await assertRoom(c.env); const id = c.p[0]!;
    const row = await c.env.DB.prepare('SELECT member_id,name FROM ai_agent_room_files WHERE id=? AND room_id=?').bind(id, ROOM).first<{ member_id: string | null; name: string }>();
    if (!row) fail(404, 'file_not_found', 'الملف غير موجود.');
    if (row.member_id === member.id) requirePerm(member, 'files.delete'); else requirePerm(member, 'room.data.delete');
    await c.env.DB.prepare('DELETE FROM ai_agent_room_files WHERE id=? AND room_id=?').bind(id, ROOM).run();
    await activity(c.env, member.display_name, 'file.deleted', id, row.name); return { ok: true };
  });
  on('POST', '/api/v2/agent-room/proposals', async (c) => {
    const member = await memberAuth(c); requirePerm(member, 'github.read'); const room = await assertRoom(c.env); requireFeature(room, 'github.repository-link');
    const b = await readJson<Record<string, any>>(c.req); const kind = String(b.kind ?? 'issue_draft');
    if (!['issue_draft','pr_draft'].includes(kind)) fail(400, 'invalid_draft_kind', 'المتاح مسودة Issue أو PR داخل الغرفة فقط.');
    const title = str(b.title, 140).trim(); const detail = str(b.detail, 3000).trim(); if (!title || !detail) fail(400, 'draft_required', 'اكتب عنوان المسودة وتفاصيلها.');
    const id = uid('arp_'); const at = nowIso();
    await c.env.DB.prepare('INSERT INTO ai_agent_room_proposals (id,room_id,member_id,kind,title,detail,risk,status,created_at) VALUES (?,?,?,?,?,?,?,?,?)').bind(id, ROOM, member.id, kind, title, detail, 'review', 'pending', at).run();
    await activity(c.env, member.display_name, 'github.draft.created', id, `${kind}: ${title}`);
    return { ok: true, proposalId: id, status: 'pending', executed: false, note: 'مسودة داخل الغرفة فقط؛ لم يُنشأ شيء على GitHub.' };
  });
}
