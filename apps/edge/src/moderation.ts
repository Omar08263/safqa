// Strict AI moderator agents — what they may do on their own, and what waits for the owner.
//
//   Automatic (immediate):   warn · mute ≤ 24h · hide a message · remove spam/scam links · slow-mode (rate limit) ≤ 24h
//   Owner approval (Hub):    permanent ban · suspension longer than 24h · deleting a member's data
//
// Every penalty carries a reason, the evidence, an appeal link (the existing penalties.appeal_* flow, judged by
// «القاضية سلمى» + the owner) and lands in mod_log (audit). No retaliation of any kind: the only "weapons" are
// actions on our own platform against our own accounts.
import { audit } from './admin';
import { type Env, nowIso, str, uid } from './util';

export const MAX_AUTO_MINUTES = 24 * 60;
export type AutoAction = 'warn' | 'mute' | 'hide' | 'remove_link' | 'slow';
export type GatedAction = 'ban' | 'suspend' | 'delete_data';
export const AUTO_ACTIONS: AutoAction[] = ['warn', 'mute', 'hide', 'remove_link', 'slow'];
export const GATED_ACTIONS: GatedAction[] = ['ban', 'suspend', 'delete_data'];
export const ACTION_AR: Record<string, string> = {
  warn: 'إنذار', mute: 'كتم مؤقت', hide: 'إخفاء رسالة', remove_link: 'حذف رابط سبام/نصب', slow: 'تبطيء (حد رسايل)',
  ban: 'حظر نهائي', suspend: 'إيقاف حساب أكتر من 24 ساعة', delete_data: 'مسح بيانات العضو',
};
export const MOD_AGENTS = [
  { id: 'hares', emoji: '🛡️', name: 'حارس', role: 'روابط النصب والسبام' },
  { id: 'nabil', emoji: '⚖️', name: 'نبيل', role: 'قوانين المجتمع' },
  { id: 'reem', emoji: '🔎', name: 'ريم', role: 'البلاغات والمحادثات الخاصة' },
  { id: 'salma', emoji: '👩‍⚖️', name: 'القاضية سلمى', role: 'التظلمات' },
];

// ---------- link / scam scanner (offline, zero cost) ----------
const SHORTENERS = /\b(bit\.ly|tinyurl\.com|t\.co|cutt\.ly|rb\.gy|is\.gd|shorturl\.at|ow\.ly|rebrand\.ly|tiny\.cc|s\.id|v\.gd|goo\.su|clck\.ru|shorte\.st|adf\.ly|linktr\.ee)\b/i;
const INVITES = /\b(chat\.whatsapp\.com|wa\.me|t\.me\/\+|t\.me\/joinchat|discord\.gg|telegram\.me\/joinchat)\b/i;
const SCAM_WORDS = /(اربح|ربح مضمون|استثمار مضمون|دخل يومي|فودافون كاش|فوري كاش|حوّل|حول مبلغ|رسوم شحن مقدم|هدية مجانية|جايزة|سحب على|كلم(ني)? واتس|ابعت كود|كود التحقق|otp|crypto|usdt|binance|bitcoin|فلوس سريعة|free iphone|you won|claim your)/i;
const PHONE = /(?:\+?20|0)1[0125][\s-]?\d{3,4}[\s-]?\d{4}/;
const URL_RE = /(?:\bhttps?:\/\/|\bwww\.)[^\s<>"']+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:ly|gd|gg|me|ee|at|cc|id|su|ru|co|com|net|org|shop|xyz|top|link|click|eg|info|online|store)\/[^\s<>"']*/gi;
const SAFE_HOSTS = /(^|\.)(amazon\.eg|amazon\.com|noon\.com|jumia\.com\.eg|btech\.com|2b\.com\.eg|raneen\.com|carrefouregypt\.com|safqaeg\.pages\.dev|elarabygroup\.com|dream2000\.com|sharafdg\.com|cairosales\.com|select\.com\.eg|youtube\.com|youtu\.be|google\.com)$/i;

export interface ScanOut { spam: boolean; scam: boolean; links: string[]; bad: string[]; reasons: string[]; cleaned: string }
export function scanLinks(text: string): ScanOut {
  const links = [...text.matchAll(URL_RE)].map((m) => m[0]);
  const bad: string[] = [];
  const reasons: string[] = [];
  for (const l of links) {
    let host = '';
    try { host = new URL(l.startsWith('http') ? l : `https://${l}`).hostname; } catch { bad.push(l); reasons.push('رابط مش سليم'); continue; }
    if (SHORTENERS.test(host)) { bad.push(l); reasons.push(`رابط مختصر بيخبّي الوجهة (${host})`); }
    else if (INVITES.test(l)) { bad.push(l); reasons.push('دعوة لجروب/رقم برّه صفقة'); }
    else if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith('xn--') || host.includes('.xn--')) { bad.push(l); reasons.push('رابط بعنوان IP أو حروف مموّهة'); }
    else if (/(amaz0n|amazom|n00n|jumla|jumiaa|safqa(?!eg\.pages\.dev))/i.test(host) && !SAFE_HOSTS.test(host)) { bad.push(l); reasons.push(`تقليد اسم متجر معروف (${host})`); }
  }
  const scamWords = SCAM_WORDS.test(text);
  const scam = (scamWords && (PHONE.test(text) || links.length > 0)) || bad.some((b) => INVITES.test(b));
  if (scamWords && PHONE.test(text)) reasons.push('طلب تواصل/تحويل فلوس برّه الموقع');
  const spam = bad.length > 0 || links.length >= 4 || /(.)\1{14,}/u.test(text);
  if (links.length >= 4) reasons.push('روابط كتير في رسالة واحدة');
  let cleaned = text;
  for (const b of bad) cleaned = cleaned.split(b).join('[🛡️ رابط اتشال]');
  return { spam, scam, links, bad, reasons: [...new Set(reasons)], cleaned };
}

// ---------- applying actions ----------
export interface AutoIn { userId: string; action: AutoAction; minutes?: number; reason: string; evidence?: string; where?: string; ref?: string | null; agent?: string; by?: string }
export interface AutoOut { id: string; penaltyId: string | null; action: AutoAction; minutes: number; until: string | null; capped: boolean; proposalId: string | null; appeal: string; messageAr: string }

export const appealLink = (env: Env, penaltyId: string | null) => `${env.SITE_URL}/messages?tab=penalties${penaltyId ? `&appeal=${encodeURIComponent(penaltyId)}` : ''}`;

/** Runs an automatic action (never longer than 24h). Asking for more files an owner proposal for the rest. */
export async function applyAuto(env: Env, x: AutoIn): Promise<AutoOut> {
  if (!AUTO_ACTIONS.includes(x.action)) throw new Error('not an auto action');
  const want = Math.max(0, Math.round(x.minutes ?? (x.action === 'mute' ? 60 : x.action === 'slow' ? 60 : 0)));
  const minutes = x.action === 'mute' || x.action === 'slow' ? Math.min(MAX_AUTO_MINUTES, Math.max(5, want)) : 0;
  const capped = want > MAX_AUTO_MINUTES;
  const until = minutes ? new Date(Date.now() + minutes * 60_000).toISOString() : null;
  const agent = x.agent ?? 'nabil';
  const reason = str(x.reason, 400) || 'مخالفة قوانين المجتمع';
  const evidence = str(x.evidence ?? '', 400);
  const at = nowIso();
  // warn / mute / slow are user penalties (appealable). hide / remove_link act on content, plus a warning so it can be appealed.
  const penAction = x.action === 'mute' ? 'mute' : x.action === 'slow' ? 'slow' : 'warning';
  const penaltyId = uid('pen_');
  await env.DB.prepare('INSERT INTO penalties (id,user_id,rules,action,until,points,reason,evidence,agent_id,where_,content_id,source,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(penaltyId, x.userId, JSON.stringify([x.action === 'remove_link' ? '2.3' : '3.1']), penAction, until, x.action === 'mute' ? 3 : 1, reason, evidence, agent, x.where ?? 'chat', x.ref ?? null, x.by ?? 'auto', at).run();
  if ((x.action === 'hide' || x.action === 'remove_link') && x.ref) {
    await env.DB.prepare("UPDATE messages SET status='hidden' WHERE id=?").bind(x.ref).run().catch(() => undefined);
    await env.DB.prepare("UPDATE posts SET status='hidden' WHERE id=?").bind(x.ref).run().catch(() => undefined);
    await env.DB.prepare("UPDATE comments SET status='hidden' WHERE id=?").bind(x.ref).run().catch(() => undefined);
  }
  const id = uid('ml_');
  await env.DB.prepare('INSERT INTO mod_log (id,at,agent,user_id,action,minutes,reason,evidence,where_,ref,penalty_id,by_) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, at, agent, x.userId, x.action, minutes, reason, evidence, x.where ?? 'chat', x.ref ?? null, penaltyId, x.by ?? 'auto').run()
    .catch((e) => console.error('mod_log insert failed (penalty row still written)', String(e)));
  let proposalId: string | null = null;
  if (capped) proposalId = await propose(env, { userId: x.userId, action: 'suspend', minutes: want, reason: `${reason} (طلب ${Math.round(want / 60)} ساعة — الوكيل نفّذ 24 ساعة بس والباقي محتاج موافقتك)`, evidence, ref: x.ref ?? null, agent }).catch((e) => { console.error('proposal insert failed', String(e)); return null; });
  const ag = MOD_AGENTS.find((a) => a.id === agent);
  const dur = minutes ? ` لمدة ${minutes >= 60 ? `${Math.round(minutes / 60)} ساعة` : `${minutes} دقيقة`}` : '';
  const messageAr = `${ag?.emoji ?? '⚖️'} ${ag?.name ?? 'وكيل الإشراف'} (🤖 وكيل ذكي): ${ACTION_AR[x.action]}${dur}. السبب: ${reason}. لو شايف إن ده غلط تقدر تتظلم.`;
  return { id, penaltyId, action: x.action, minutes, until, capped, proposalId, appeal: appealLink(env, penaltyId), messageAr };
}

export interface ProposeIn { userId: string; action: GatedAction; minutes?: number; reason: string; evidence?: string; ref?: string | null; agent?: string }
/** Severe actions are never executed by an agent — they become a pending proposal in the Hub. */
export async function propose(env: Env, x: ProposeIn): Promise<string> {
  const dup = await env.DB.prepare("SELECT id FROM mod_proposals WHERE user_id=? AND action=? AND status='pending' LIMIT 1").bind(x.userId, x.action).first<{ id: string }>();
  if (dup) return dup.id;
  const id = uid('mp_');
  await env.DB.prepare('INSERT INTO mod_proposals (id,at,agent,user_id,action,minutes,reason,evidence,ref,status) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .bind(id, nowIso(), x.agent ?? 'nabil', x.userId, x.action, Math.max(0, Math.round(x.minutes ?? 0)), str(x.reason, 600), str(x.evidence ?? '', 600), x.ref ?? null, 'pending').run();
  return id;
}

/** Owner decision on a proposal (called only from a needAdmin route). */
export async function decide(env: Env, id: string, approve: boolean, who: string, note = '') {
  const p = await env.DB.prepare("SELECT * FROM mod_proposals WHERE id=? AND status='pending'").bind(id).first<Record<string, any>>();
  if (!p) return { ok: false, note: 'الاقتراح مش موجود أو اتقرر قبل كده' };
  let result = 'rejected';
  if (approve) {
    const at = nowIso();
    if (p.action === 'ban' || p.action === 'suspend') {
      const until = p.action === 'ban' ? '9999-12-31T00:00:00.000Z' : new Date(Date.now() + Math.max(1441, Number(p.minutes) || 10080) * 60_000).toISOString();
      const penaltyId = uid('pen_');
      await env.DB.prepare('INSERT INTO penalties (id,user_id,rules,action,until,points,reason,evidence,agent_id,where_,content_id,source,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .bind(penaltyId, p.user_id, '["owner"]', 'ban', until, 12, p.reason, p.evidence, p.agent, 'owner', p.ref, `owner:${who}`, at).run();
      await env.DB.prepare('INSERT INTO mod_log (id,at,agent,user_id,action,minutes,reason,evidence,where_,ref,penalty_id,by_) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
        .bind(uid('ml_'), at, p.agent, p.user_id, p.action, p.action === 'ban' ? -1 : Number(p.minutes) || 10080, p.reason, p.evidence, 'owner', p.ref, penaltyId, who).run();
      result = `applied:${penaltyId}`;
    } else if (p.action === 'delete_data') {
      // Removes the member's public content and E2E device keys. The account row itself stays (payments/audit history).
      await env.DB.batch([
        env.DB.prepare("UPDATE messages SET status='removed', text='[اتمسح بقرار الإدارة]' WHERE author_id=?").bind(p.user_id),
        env.DB.prepare("UPDATE posts SET status='removed', text='[اتمسح بقرار الإدارة]' WHERE author_id=?").bind(p.user_id),
        env.DB.prepare("UPDATE comments SET status='removed', text='[اتمسح بقرار الإدارة]' WHERE author_id=?").bind(p.user_id),
        env.DB.prepare('UPDATE e2e_devices SET revoked=1 WHERE owner=?').bind(p.user_id),
        env.DB.prepare("UPDATE users SET bio=NULL, city=NULL WHERE id=?").bind(p.user_id),
        env.DB.prepare('INSERT INTO mod_log (id,at,agent,user_id,action,minutes,reason,evidence,where_,ref,penalty_id,by_) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').bind(uid('ml_'), at, p.agent, p.user_id, 'delete_data', 0, p.reason, p.evidence, 'owner', p.ref, null, who),
      ]);
      result = 'applied:data_removed';
    }
  }
  await env.DB.prepare('UPDATE mod_proposals SET status=?, decided_by=?, decided_at=?, result=? WHERE id=?').bind(approve ? 'approved' : 'rejected', who, nowIso(), `${result}${note ? ` · ${str(note, 200)}` : ''}`, id).run();
  await audit(env, who, approve ? 'moderation.approve' : 'moderation.reject', { id, action: p.action, user: p.user_id }).catch(() => undefined);
  return { ok: true, result };
}

/** Active slow-mode for a member (null when none). */
export async function slowUntil(env: Env, userId: string): Promise<string | null> {
  const r = await env.DB.prepare("SELECT until FROM penalties WHERE user_id=? AND action='slow' AND until > ? AND COALESCE(appeal_status,'') <> 'accepted' ORDER BY until DESC LIMIT 1").bind(userId, nowIso()).first<{ until: string }>();
  return r?.until ?? null;
}
