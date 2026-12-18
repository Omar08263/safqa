// Safqa Multi-Type Verification System (Zero-D1, 100% KV-backed)
// Includes:
//   1. Exclusive Founder / Owner Verification ('founder' — STRICTLY OWNER-ONLY, never claimable or spoofable)
//   2. Five additional distinct verification types with real conditions & real perks:
//      - gold_hunter        (الصائد الذهبي الموثق)
//      - price_analyst      (محلل الأسعار الموثق — 2x weight on price checks + «تحليل موثق» pill)
//      - official_store     (متجر / علامة رسمية — Hub/Founder approval only)
//      - community_guardian (حارس المجتمع الموثق — Founder/Admin grant only)
//      - early_pioneer      (المبادر الأوائل — OG)
import type { Authed } from './auth';
import { isAdminEmail } from './auth';
import type { UserRestriction } from './community-guard';
import { type Env, nowIso, parseJ, uid } from './util';

export type VerificationType =
  | 'founder'
  | 'gold_hunter'
  | 'price_analyst'
  | 'official_store'
  | 'community_guardian'
  | 'early_pioneer';

export interface VerificationConditionCheck {
  key: string;
  labelAr: string;
  current: number | boolean;
  target: number | boolean;
  met: boolean;
}

export interface VerificationCatalogItem {
  type: VerificationType;
  nameAr: string;
  nameEn: string;
  taglineAr: string;
  mode: 'owner_only' | 'auto_earnable' | 'manual_approval';
  priority: number;
  accent: string;
  conditionsAr: string[];
  perksAr: string[];
}

export interface UserVerificationRecord {
  userId: string;
  types: VerificationType[];
  grantedAt: Record<string, string>;
}

export interface VerificationApplication {
  id: string;
  userId: string;
  userName: string;
  type: VerificationType;
  note: string;
  status: 'pending_hub_approval' | 'approved' | 'rejected';
  createdAt: string;
}

export interface VerificationStatusItem {
  type: VerificationType;
  earned: boolean;
  pending: boolean;
  eligible: boolean;
  progressPct: number;
  checks: VerificationConditionCheck[];
}

export interface UserActivityMetrics {
  totalPoints: number;
  tierLevel: number;
  verifiedPosts: number;
  helpfulVotes: number;
  storiesCount: number;
  pollsCount: number;
  hasActiveRestriction: boolean;
}

export const VERIFICATION_CATALOG: VerificationCatalogItem[] = [
  {
    type: 'founder',
    nameAr: 'توثيق المؤسس',
    nameEn: 'Founder Verification',
    taglineAr: 'حصري لصاحب ومؤسس موقع صفقة فقط — غير قابل للشراء أو الطلب',
    mode: 'owner_only',
    priority: 100,
    accent: '#f5b942',
    conditionsAr: ['حصري لهوية مؤسس ومالك منصة صفقة فقط (مربوط بسيرفر صفقة تلقائياً)'],
    perksAr: [
      'شارة التاج والعنقاء الذهبي المتوهج بتأثير لمعان هولوجرافي حصري',
      'تأثير اسم ذهبي معدني متحرك وهالة ضوئية فريدة في كل أرجاء الموقع',
      'إطار ستوري ملكي (ذهب × أوبسيديان) وستوري رسمية باسم المؤسس',
      'تثبيت الإعلانات الرسمية في أي قناة أو فيد + تجاوز فترات التهدئة + كل صلاحيات المستوى ٤',
      'حماية فورية من حارس القوانين ضد أي محاولة انتحال لشارة أو لقب المؤسس',
    ],
  },
  {
    type: 'gold_hunter',
    nameAr: 'الصائد الذهبي الموثق',
    nameEn: 'Verified Gold Hunter',
    taglineAr: 'لأقوى صائدي الصفقات الموثقين بدقة عالية وسجل نظيف',
    mode: 'auto_earnable',
    priority: 80,
    accent: '#fbbf24',
    conditionsAr: [
      'الوصول للمستوى ٣ على الأقل (300+ نقطة نشاط حقيقي)',
      'مشاركة صفقتين موثقتين على الأقل في فيد المجتمع',
      '3 تصويتات تحقق مفيدة على الأقل في المجتمع',
      'سجل قوانين نظيف بدون أي تقييد نشط من حارس القوانين',
    ],
    perksAr: [
      'شارة الدرع النجمي الذهبي + إطار ذهبي أنيق حول البروفايل والستوري',
      'فتح نشر ستوري الصفقات وإنشاء استطلاعات «تسوى ولا لأ؟»',
      'أولوية إبراز صفقاتك في الفيد + وسم صفقة ذهبية',
    ],
  },
  {
    type: 'price_analyst',
    nameAr: 'محلل الأسعار الموثق',
    nameEn: 'Verified Price Analyst',
    taglineAr: 'لخبراء كشف الخصومات الوهمية ومراجعة الأسعار الحقيقية',
    mode: 'auto_earnable',
    priority: 75,
    accent: '#10b981',
    conditionsAr: [
      '150+ نقطة نشاط حقيقي في صفقة',
      '5 تقييمات «السعر صادق / اتغير» أو تصويتات تحقق مفيدة',
      'سجل قوانين نظيف بدون أي تقييد نشط',
    ],
    perksAr: [
      'شارة الماسة الزمردية للتحقق السعري',
      'وزن مضاعف (2×) لصوتك في تقييم «السعر صادق ✅ / السعر اتغير ⚠️»',
      'وسم «تحليل موثق» يظهر تلقائياً على تعليقاتك وتحليلاتك',
    ],
  },
  {
    type: 'official_store',
    nameAr: 'متجر / علامة رسمية',
    nameEn: 'Official Store / Brand',
    taglineAr: 'للمتاجر والعلامات التجارية المصرية المعتمدة رسمياً في صفقة',
    mode: 'manual_approval',
    priority: 70,
    accent: '#3b82f6',
    conditionsAr: [
      'حساب تجاري رسمي لمتجر أو علامة موثقة في السوق المصري',
      'مراجعة واعتماد يدوي حصري من المؤسس عبر لوحة Hub',
    ],
    perksAr: [
      'ختم المتجر الرسمي الأزرق الملكي',
      'إطار بطاقة متجر رسمي مميز في الفيد والقنوات',
      'نشر عروض الفلاش الرسمية بعلامة المتجر المعتمدة',
    ],
  },
  {
    type: 'community_guardian',
    nameAr: 'حارس المجتمع الموثق',
    nameEn: 'Verified Community Guardian',
    taglineAr: 'لأعضاء الثقة المكلفين بالحفاظ على جودة وهدوء مجتمع صفقة',
    mode: 'manual_approval',
    priority: 65,
    accent: '#a855f7',
    conditionsAr: [
      'سجل قوانين نظيف بالكامل ونشاط إيجابي مستمر',
      'تعيين واعتماد مباشر من المؤسس أو الإدارة عبر Hub',
    ],
    perksAr: [
      'شارة الدرع البنفسجي (Amethyst Guardian)',
      'أولوية فورية للبلاغات المرسلة لحارس القوانين (Sentinel)',
      'صلاحية تثبيت الرسائل المهمة في القنوات',
    ],
  },
  {
    type: 'early_pioneer',
    nameAr: 'المبادر الأوائل — OG',
    nameEn: 'Early Pioneer — OG',
    taglineAr: 'لأوائل الصيادين النشطين الذين ساهموا في بناء مجتمع صفقة',
    mode: 'auto_earnable',
    priority: 50,
    accent: '#d97706',
    conditionsAr: [
      '50+ نقطة نشاط حقيقي في مجتمع صفقة',
      'مساهمة واحدة على الأقل (صفقة أو تصويت تحقق أو ستوري)',
      'سجل قوانين نظيف بدون أي تقييد نشط',
    ],
    perksAr: [
      'شارة الشعلة البرونزية (OG Pioneer)',
      'لمسة بروفايل خاصة بالمبادرين الأوائل',
      'أولوية تجربة الميزات الجديدة قبل إطلاقها العام',
    ],
  },
];

const KV_USER_VERIF = (userId: string) => `v2:verif:${userId}`;
const KV_VERIF_APPS = 'v2:verif:apps';

const FOUNDER_EMAILS = new Set(['omw90op@gmail.com']);
const FOUNDER_HANDLES = new Set(['omar08263']);

/**
 * Strictly server-side Founder identity check.
 * Never trusts client flags — only authenticated admin/owner identity.
 */
export function isFounderIdentity(env: Env, a: Authed | null): boolean {
  if (!a) return false;
  if (a.admin) return true;
  const email = (a.user.email ?? '').trim().toLowerCase();
  const handle = (a.user.handle ?? '').trim().toLowerCase();
  if (email && (FOUNDER_EMAILS.has(email) || isAdminEmail(env, email))) return true;
  if (handle && FOUNDER_HANDLES.has(handle)) return true;
  return false;
}

export async function readUserVerifications(env: Env, userId: string): Promise<UserVerificationRecord> {
  const raw = await env.KV.get(KV_USER_VERIF(userId)).catch(() => null);
  return parseJ<UserVerificationRecord>(raw, { userId, types: [], grantedAt: {} });
}

export async function grantUserVerification(
  env: Env,
  userId: string,
  type: VerificationType,
): Promise<UserVerificationRecord> {
  const rec = await readUserVerifications(env, userId);
  if (!rec.types.includes(type)) {
    rec.types.push(type);
    rec.grantedAt[type] = nowIso();
    await env.KV.put(KV_USER_VERIF(userId), JSON.stringify(rec), { expirationTtl: 365 * 24 * 3600 }).catch(() => undefined);
  }
  return rec;
}

export async function listVerificationApplications(env: Env): Promise<VerificationApplication[]> {
  const raw = await env.KV.get(KV_VERIF_APPS).catch(() => null);
  return parseJ<VerificationApplication[]>(raw, []);
}

export async function enqueueVerificationApplication(
  env: Env,
  input: { userId: string; userName: string; type: VerificationType; note: string },
): Promise<VerificationApplication> {
  const apps = await listVerificationApplications(env);
  const existing = apps.find(
    (x) => x.userId === input.userId && x.type === input.type && x.status === 'pending_hub_approval',
  );
  if (existing) return existing;
  const app: VerificationApplication = {
    id: uid('vapp_'),
    userId: input.userId,
    userName: input.userName,
    type: input.type,
    note: input.note.slice(0, 300),
    status: 'pending_hub_approval',
    createdAt: nowIso(),
  };
  await env.KV.put(KV_VERIF_APPS, JSON.stringify([app, ...apps].slice(0, 120)), { expirationTtl: 90 * 24 * 3600 }).catch(
    () => undefined,
  );
  return app;
}


export async function resolveVerificationApplication(
  env: Env,
  applicationId: string,
  approve: boolean,
): Promise<{ ok: boolean; application?: VerificationApplication; record?: UserVerificationRecord }> {
  const apps = await listVerificationApplications(env);
  const idx = apps.findIndex((x) => x.id === applicationId);
  if (idx < 0) return { ok: false };
  const target = apps[idx];
  if (approve && target.type === 'founder') return { ok: false };
  const updated: VerificationApplication = {
    ...target,
    status: approve ? 'approved' : 'rejected',
  };
  apps[idx] = updated;
  await env.KV.put(KV_VERIF_APPS, JSON.stringify(apps.slice(0, 120)), { expirationTtl: 90 * 24 * 3600 }).catch(
    () => undefined,
  );
  let record: UserVerificationRecord | undefined;
  if (approve) {
    record = await grantUserVerification(env, target.userId, target.type);
  }
  return { ok: true, application: updated, record };
}

export function pickPrimaryVerification(types: VerificationType[]): VerificationType | null {
  if (!types.length) return null;
  const byPrio = new Map(VERIFICATION_CATALOG.map((c) => [c.type, c.priority]));
  return [...types].sort((a, b) => (byPrio.get(b) ?? 0) - (byPrio.get(a) ?? 0))[0] ?? null;
}

export function evaluateVerificationChecks(
  type: VerificationType,
  m: UserActivityMetrics,
  isFounder: boolean,
): VerificationConditionCheck[] {
  if (type === 'founder') {
    return [{ key: 'owner', labelAr: 'هوية مؤسس ومالك صفقة', current: isFounder, target: true, met: isFounder }];
  }
  if (type === 'gold_hunter') {
    return [
      { key: 'tier', labelAr: 'المستوى ٣+ (300 نقطة)', current: m.totalPoints, target: 300, met: m.totalPoints >= 300 || m.tierLevel >= 3 },
      { key: 'posts', labelAr: 'صفقتان موثقتان في الفيد', current: m.verifiedPosts, target: 2, met: m.verifiedPosts >= 2 },
      { key: 'votes', labelAr: '3 تصويتات تحقق مفيدة', current: m.helpfulVotes, target: 3, met: m.helpfulVotes >= 3 },
      { key: 'clean', labelAr: 'سجل قوانين نظيف', current: !m.hasActiveRestriction, target: true, met: !m.hasActiveRestriction },
    ];
  }
  if (type === 'price_analyst') {
    return [
      { key: 'points', labelAr: '150 نقطة نشاط حقيقي', current: m.totalPoints, target: 150, met: m.totalPoints >= 150 },
      { key: 'votes', labelAr: '5 تقييمات تحقق سعري', current: m.helpfulVotes, target: 5, met: m.helpfulVotes >= 5 },
      { key: 'clean', labelAr: 'سجل قوانين نظيف', current: !m.hasActiveRestriction, target: true, met: !m.hasActiveRestriction },
    ];
  }
  if (type === 'early_pioneer') {
    const contrib = m.verifiedPosts + m.helpfulVotes + m.storiesCount + m.pollsCount;
    return [
      { key: 'points', labelAr: '50 نقطة نشاط حقيقي', current: m.totalPoints, target: 50, met: m.totalPoints >= 50 },
      { key: 'contrib', labelAr: 'مساهمة حقيقية واحدة على الأقل', current: contrib, target: 1, met: contrib >= 1 },
      { key: 'clean', labelAr: 'سجل قوانين نظيف', current: !m.hasActiveRestriction, target: true, met: !m.hasActiveRestriction },
    ];
  }
  if (type === 'official_store') {
    return [{ key: 'hub', labelAr: 'اعتماد يدوي من المؤسس عبر Hub', current: false, target: true, met: false }];
  }
  return [
    { key: 'clean', labelAr: 'سجل قوانين نظيف', current: !m.hasActiveRestriction, target: true, met: !m.hasActiveRestriction },
    { key: 'hub', labelAr: 'تعيين واعتماد من المؤسس عبر Hub', current: false, target: true, met: false },
  ];
}

export async function resolveUserVerificationSummary(
  env: Env,
  authed: Authed,
  metrics: UserActivityMetrics,
  restriction: UserRestriction | null,
): Promise<{
  activeTypes: VerificationType[];
  primary: VerificationType | null;
  isFounder: boolean;
  statuses: VerificationStatusItem[];
}> {
  const founder = isFounderIdentity(env, authed);
  const [rec, apps] = await Promise.all([
    readUserVerifications(env, authed.user.id),
    listVerificationApplications(env),
  ]);

  const activeSet = new Set<VerificationType>(rec.types.filter((t) => t !== 'founder'));
  if (founder) activeSet.add('founder');

  // If user has an active Guard suspension, temporarily hide non-founder earnable perks
  if (restriction?.kind === 'temp_suspend' && !founder) {
    activeSet.delete('gold_hunter');
    activeSet.delete('price_analyst');
  }

  const activeTypes = Array.from(activeSet);
  const userPending = new Set(
    apps
      .filter((a) => a.userId === authed.user.id && a.status === 'pending_hub_approval')
      .map((a) => a.type),
  );

  const statuses: VerificationStatusItem[] = VERIFICATION_CATALOG.map((item) => {
    const earned = activeSet.has(item.type);
    const pending = userPending.has(item.type);
    const checks = evaluateVerificationChecks(item.type, metrics, founder);
    const metCount = checks.filter((c) => c.met).length;
    const progressPct = earned ? 100 : checks.length ? Math.round((metCount / checks.length) * 100) : 0;
    const eligible = item.mode === 'auto_earnable' && !earned && checks.every((c) => c.met);
    return { type: item.type, earned, pending, eligible, progressPct, checks };
  });

  return {
    activeTypes,
    primary: pickPrimaryVerification(activeTypes),
    isFounder: founder,
    statuses,
  };
}
