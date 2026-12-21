// Unified Safqa Governance Core (Zero-D1, 100% KV + Web Crypto SHA-256)
// Ties together in ONE coherent identity layer:
//   1. Permanent Unique Safqa User ID (SFQ-FOUNDER for Omar's owner identity, SFQ-XXXXXX deterministic SHA-256 for all users)
//   2. Sealed Complaints & Reports System («منظومة الشكاوى والبلاغات») with SHA-256 cryptographic evidence seals + strict auto-triage
//   3. Unified Trust Score & Governance Passport (/api/v6/community/governance/me + /hub)
import {
  getUserRestriction,
  inspectCommunityAction,
  listBanRecommendations,
  scanCommunityContent,
  scanMediaAndLinks,
  type GuardResult,
  type UserRestriction,
} from './community-guard';
import { pushUserNotification } from './community-notifications';
import { applyPenaltyClawback, awardCommunityPoints, readRewardLedger } from './community-rewards';
import { type Env, nowIso, parseJ, sha256, uid } from './util';
import type { VerificationType } from './verification';

export type ComplaintTargetType = 'post' | 'story' | 'channel_message' | 'chat_message' | 'user' | 'appeal';
export type ComplaintCategory = 'scam' | 'abuse' | 'fake_price' | 'spam' | 'impersonation' | 'game_cheat' | 'reward_farming' | 'mission_sabotage' | 'appeal';

export interface ReportTruthAnalysis {
  truthScore: number; // 0..100
  verdict: 'verified_true' | 'needs_review' | 'false_malicious';
  reasoningAr: string;
  rewardAwarded?: number;
}
export type ComplaintStatus = 'action_taken' | 'under_review' | 'resolved' | 'dismissed';

export interface ComplaintTicket {
  id: string; // CMP-XXXXXX
  reporterId: string;
  reporterSafqaId: string;
  reporterName: string;
  targetUserId?: string | null;
  targetSafqaId: string;
  targetType: ComplaintTargetType;
  targetId?: string | null;
  category: ComplaintCategory;
  reason: string;
  evidenceText: string;
  evidenceHash: string; // SHA-256 cryptographic seal
  status: ComplaintStatus;
  corroborationCount: number;
  truthAnalysis?: ReportTruthAnalysis | null;
  enforcementSummaryAr?: string | null;
  resolutionNoteAr?: string | null;
  resolvedBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

const ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const KV_COMPLAINTS = 'gov:complaints:v1';
const KV_REPORT_RATE = (uidKey: string) => `gov:rep_rate:${uidKey}`;
const KV_CORROBORATE = (targetSfqId: string) => `gov:corrob:${targetSfqId}`;
const KV_STRIKES = (uidKey: string) => `cg:strikes:${uidKey}`;

/**
 * Deterministic, permanent, human-readable Safqa User ID (zero D1 writes).
 * Exclusively returns 'SFQ-FOUNDER' for Omar's owner identity.
 */
export async function deriveSafqaId(userId: string, isFounder = false): Promise<string> {
  if (isFounder) return 'SFQ-FOUNDER';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`safqa:id:v1:${userId}`));
  const bytes = new Uint8Array(digest);
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += ID_ALPHABET[bytes[i] % ID_ALPHABET.length];
  }
  return `SFQ-${code}`;
}

/** Unbiased cryptographic random code using rejection sampling (no modulo bias). */
function randomCode(len: number): string {
  const n = ID_ALPHABET.length;
  const max = 256 - (256 % n);
  let code = '';
  while (code.length < len) {
    const bytes = crypto.getRandomValues(new Uint8Array(len - code.length + 4));
    for (const b of bytes) {
      if (b < max) {
        code += ID_ALPHABET[b % n];
        if (code.length === len) break;
      }
    }
  }
  return code;
}

export async function generateTicketId(): Promise<string> {
  return `CMP-${randomCode(6)}`;
}

/**
 * Cryptographic SHA-256 Evidence Seal so deleted posts/messages preserve tamper-evident proof.
 */
export async function sealComplaintEvidence(input: {
  targetSafqaId: string;
  targetType: ComplaintTargetType;
  targetId?: string | null;
  evidenceText: string;
  createdAt: string;
}): Promise<string> {
  const payload = [
    'safqa:evidence:v1',
    input.targetSafqaId,
    input.targetType,
    input.targetId ?? '',
    input.evidenceText.trim(),
    input.createdAt,
  ].join('|');
  return sha256(payload);
}

export async function listComplaints(env: Env): Promise<ComplaintTicket[]> {
  const raw = await env.KV.get(KV_COMPLAINTS).catch(() => null);
  return parseJ<ComplaintTicket[]>(raw, []);
}

async function saveComplaints(env: Env, list: ComplaintTicket[]): Promise<void> {
  await env.KV.put(KV_COMPLAINTS, JSON.stringify(list.slice(0, 200)), { expirationTtl: 60 * 24 * 3600 }).catch(
    () => undefined,
  );
}

export async function getUserStrikesCount(env: Env, userId: string): Promise<number> {
  const raw = await env.KV.get(KV_STRIKES(userId)).catch(() => '0');
  return Number(raw ?? '0') || 0;
}

export function computeTrustScore(input: {
  isFounder: boolean;
  verifications: VerificationType[];
  helpfulVotes: number;
  verifiedPosts: number;
  strikes: number;
  restriction: UserRestriction | null;
}): number {
  if (input.isFounder) return 100;
  let score = 70;
  if (input.verifications.includes('gold_hunter')) score += 10;
  if (input.verifications.includes('price_analyst')) score += 8;
  if (input.verifications.includes('community_guardian')) score += 10;
  if (input.verifications.includes('official_store')) score += 10;
  if (input.verifications.includes('early_pioneer')) score += 5;
  score += Math.min(15, input.helpfulVotes * 2 + input.verifiedPosts * 3);
  score -= input.strikes * 10;
  if (input.restriction?.kind === 'temp_suspend') score -= 45;
  else if (input.restriction?.kind === 'feature_lock') score -= 25;
  return Math.max(0, Math.min(100, Math.round(score)));
}

/**
 * File a sealed complaint with anti-false-report rate limiting + strict real-time auto-triage.
 */

/**
 * Real-Time Report Truthfulness Analyzer («محلل صدق البلاغات اللحظي»).
 * Inspects multi-signal evidence across ANY surface (content, media/links,
 * rewards/point-farming logs, cooperation sabotage, actor strike history, corroboration).
 */
export async function analyzeReportTruthfulness(input: {
  env: Env;
  targetUserId?: string | null;
  targetSafqaId: string;
  category: ComplaintCategory;
  reason: string;
  evidenceText: string;
  corroborationCount: number;
}): Promise<ReportTruthAnalysis> {
  const { env, targetUserId, targetSafqaId, category, reason, evidenceText, corroborationCount } = input;
  const raw = (evidenceText || '').trim();

  // Fabricated / malicious report against Founder or empty/nonsense spam report
  if (targetSafqaId === 'SFQ-FOUNDER' && category !== 'appeal') {
    return {
      truthScore: 5,
      verdict: 'false_malicious',
      reasoningAr: 'بلاغ كيدي غير صالح ضد حساب مؤسس المنصة الرسمي بدون أي مخالفة حقيقية.',
    };
  }
  if (raw.length < 4 || /^(test|asdf|123+|ههه+|كذب|مزاح|بلاغ\s*وهمي)$/i.test(raw)) {
    return {
      truthScore: 12,
      verdict: 'false_malicious',
      reasoningAr: 'نص الدليل غير جاد أو عشوائي ويدل على بلاغ كيدي غير صادق.',
    };
  }

  let score = 40;
  const signals: string[] = [];

  // Signal 1: Direct rule or media/link violation match in evidence
  const mediaHit = scanMediaAndLinks({ text: raw, urls: raw.match(/https?:\/\/\S+/gi) ?? [] });
  const contentHit = scanCommunityContent({ text: raw });
  if (mediaHit || contentHit) {
    score += 45;
    signals.push(`تطابق فوري مع قاعدة (${(mediaHit ?? contentHit)!.ruleId})`);
  }

  // Signal 2: Target's reward-farming / clawback history & active strikes
  if (targetUserId) {
    const [strikes, ledger] = await Promise.all([
      getUserStrikesCount(env, targetUserId),
      readRewardLedger(env, targetUserId),
    ]);
    if (category === 'reward_farming' && ledger.clawbackTotal > 0) {
      score += 40;
      signals.push('تأكيد وجود سجل سحب نقاط بسبب تجميع وهمي سابق');
    } else if (strikes >= 2) {
      score += 20;
      signals.push(`سجل مخالفات نشط (${strikes} مخالفات)`);
    } else if (category === 'reward_farming' && ledger.clawbackTotal === 0 && strikes === 0 && /تزوير\s*وهمي\s*كاذب|ابلاغ\s*كيدي/i.test(reason)) {
      score -= 30;
    }
  }

  // Signal 3: Multi-user corroboration
  if (corroborationCount >= 2) {
    score += 35;
    signals.push(`تأكيد مستقل من ${corroborationCount} أعضاء مختلفين`);
  }

  // Signal 4: Explicit false-accusation / malicious keywords in reason
  if (/(انتقام|بكرهك|اخليه\s*يتحظر|مقلب|بجرب\s*البلاغ)/i.test(`${reason} ${raw}`)) {
    score = Math.min(score, 15);
    signals.push('مؤشر بلاغ كيدي أو انتقامي');
  }

  score = Math.max(0, Math.min(100, score));
  const verdict: ReportTruthAnalysis['verdict'] =
    score >= 70 ? 'verified_true' : score <= 25 ? 'false_malicious' : 'needs_review';
  const reasoningAr =
    verdict === 'verified_true'
      ? `تم التحقق الفوري من صدق البلاغ (${score}%): ${signals.join(' · ') || 'أدلة واضحة مطابقة للقوانين'}.`
      : verdict === 'false_malicious'
        ? `تم اكتشاف بلاغ غير صادق/كيدي (${score}%): ${signals.join(' · ') || 'دليل غير صحيح'}.`
        : `البلاغ قيد المراجعة الدقيقة (${score}%) ومختوم ببصمة SHA-256 لحين اعتماد المراقبين.`;

  return { truthScore: score, verdict, reasoningAr };
}

export async function fileSealedComplaint(input: {
  env: Env;
  reporterId: string;
  reporterSafqaId: string;
  reporterName: string;
  reporterIsFounder: boolean;
  targetUserId?: string | null;
  targetSafqaId: string;
  targetType: ComplaintTargetType;
  targetId?: string | null;
  category: ComplaintCategory;
  reason: string;
  evidenceText: string;
}): Promise<{ ok: true; ticket: ComplaintTicket; guardResult?: GuardResult } | { ok: false; status: number; messageAr: string; retryAfterSec?: number }> {
  const { env } = input;

  // Anti-false-report protection: max 5 complaints per 10 min for non-founders
  if (!input.reporterIsFounder) {
    const now = Date.now();
    const rateKey = KV_REPORT_RATE(input.reporterId);
    const recent = parseJ<number[]>(await env.KV.get(rateKey).catch(() => null), []).filter(
      (ts) => now - ts < 10 * 60 * 1000,
    );
    if (recent.length >= 5) {
      return {
        ok: false,
        status: 429,
        retryAfterSec: 120,
        messageAr: 'تم إيقاف البلاغات مؤقتاً لحماية النظام من البلاغات العشوائية المتكررة. حاول بعد دقيقتين.',
      };
    }
    recent.push(now);
    await env.KV.put(rateKey, JSON.stringify(recent), { expirationTtl: 660 }).catch(() => undefined);
  }

  // Multi-Complaint Aggregation Engine (deduplicated by reporterId so 1 user cannot spam-ban!)
  const bucketKey = KV_TARGET_COMPLAINTS(input.targetSafqaId);
  const bucket = parseJ<TargetComplaintBucket>(await env.KV.get(bucketKey).catch(() => null), {
    targetSafqaId: input.targetSafqaId,
    targetUserId: input.targetUserId ?? null,
    distinctReporterIds: [],
    ticketIds: [],
    escalationLevel: 'none',
    lastUpdatedAt: nowIso(),
  });
  if (bucket.distinctReporterIds.includes(input.reporterId) && !input.reporterIsFounder) {
    return {
      ok: false,
      status: 409,
      messageAr: 'لقد قدّمت شكوى مسبقة ضد هذا المستخدم بالفعل خلال آخر 24 ساعة — لا يمكن تكرار الشكوى من نفس الحساب.',
    };
  }
  bucket.distinctReporterIds.push(input.reporterId);
  if (input.targetUserId && !bucket.targetUserId) bucket.targetUserId = input.targetUserId;
  const corroborationCount = bucket.distinctReporterIds.length;

  const createdAt = nowIso();
  const [ticketId, evidenceHash] = await Promise.all([
    generateTicketId(),
    sealComplaintEvidence({
      targetSafqaId: input.targetSafqaId,
      targetType: input.targetType,
      targetId: input.targetId,
      evidenceText: input.evidenceText,
      createdAt,
    }),
  ]);

  // Real-time strict auto-triage: scan evidence text directly AND check corroboration
  let status: ComplaintStatus = 'under_review';
  let enforcementSummaryAr: string | null = null;
  let guardResult: GuardResult | undefined;

  // Run Real-Time Report Truthfulness Analyzer
  const truthAnalysis = await analyzeReportTruthfulness({
    env,
    targetUserId: input.targetUserId,
    targetSafqaId: input.targetSafqaId,
    category: input.category,
    reason: input.reason,
    evidenceText: input.evidenceText,
    corroborationCount,
  });

  if (truthAnalysis.verdict === 'false_malicious') {
    // Protect innocent target! Penalize malicious reporter immediately & notify them
    await applyPenaltyClawback(env, input.reporterId, 'warn');
    await pushUserNotification(env, input.reporterId, {
      category: 'reports',
      titleAr: '⚠️ تنبيه: تم رفض بلاغ غير صادق',
      bodyAr: `${truthAnalysis.reasoningAr} تم خصم 25 نقطة لحماية أعضاء صفقة من البلاغات الكيدية.`,
      critical: true,
    });
    const rejectedTicket: ComplaintTicket = {
      id: ticketId,
      reporterId: input.reporterId,
      reporterSafqaId: input.reporterSafqaId,
      reporterName: input.reporterName,
      targetUserId: input.targetUserId ?? null,
      targetSafqaId: input.targetSafqaId,
      targetType: input.targetType,
      targetId: input.targetId ?? null,
      category: input.category,
      reason: input.reason,
      evidenceText: input.evidenceText.slice(0, 600),
      evidenceHash,
      status: 'dismissed',
      corroborationCount: 0,
      truthAnalysis,
      enforcementSummaryAr: 'تم رفض البلاغ الكيدي وحماية العضو المُبلّغ عنه مع خصم نقاط من المُبلّغ.',
      resolutionNoteAr: null,
      resolvedBy: 'system:truth-analyzer',
      createdAt,
      updatedAt: createdAt,
    };
    const existing = await listComplaints(env);
    await saveComplaints(env, [rejectedTicket, ...existing]);
    return { ok: true, ticket: rejectedTicket };
  }

  const isTargetFounder = input.targetSafqaId === 'SFQ-FOUNDER';
  if (!isTargetFounder && input.category !== 'appeal') {
    const scanHit = scanCommunityContent({ text: input.evidenceText });
    const shouldEnforce = Boolean(scanHit) || corroborationCount >= 2;
    if (shouldEnforce) {
      const targetKey = input.targetUserId || `sfqid:${input.targetSafqaId}`;
      const syntheticEvidence = scanHit
        ? input.evidenceText
        : `بلاغ مؤكد من ${corroborationCount} مستخدمين ضد ${input.targetSafqaId} (${input.category})`;
      guardResult = await inspectCommunityAction({
        env,
        userId: targetKey,
        userName: input.targetSafqaId,
        isAdmin: false,
        actionKind: 'channel_message',
        text: syntheticEvidence,
      });

      if (corroborationCount >= 3) {
        // 3+ distinct complainants -> instant 24h temp_suspend + Hub permanent-ban recommendation!
        const suspSec = 24 * 3600;
        const until = new Date(Date.now() + suspSec * 1000).toISOString();
        const restriction: UserRestriction = {
          userId: targetKey,
          kind: 'temp_suspend',
          lockedFeatures: ['story', 'poll', 'feed_post', 'channel_message', 'chat_message', 'room_create'],
          ruleId: 'CG-MULTI-3',
          reasonAr: `تم تطبيق إيقاف مؤقت وقائي لمدة 24 ساعة ضد ${input.targetSafqaId} بعد تعدد الشكاوى من ${corroborationCount} أعضاء مختلفين ورفع توصية مراجعة للمالك في Hub.`,
          until,
          createdAt: nowIso(),
          banRecommended: true,
        };
        await env.KV.put(`cg:restrict:${targetKey}`, JSON.stringify(restriction), { expirationTtl: suspSec }).catch(() => undefined);
        const curQueue = await listBanRecommendations(env);
        const nextQueue = [
          {
            id: uid('banrec_'),
            userId: targetKey,
            userName: input.targetSafqaId,
            ruleId: 'CG-MULTI-3',
            reasonAr: restriction.reasonAr,
            actionKind: 'report' as const,
            excerpt: input.evidenceText.slice(0, 180),
            strikes: corroborationCount,
            createdAt: nowIso(),
            status: 'pending_hub_approval' as const,
          },
          ...curQueue.filter((x) => x.userId !== targetKey),
        ].slice(0, 80);
        await env.KV.put('cg:hub:ban_queue', JSON.stringify(nextQueue), { expirationTtl: 30 * 24 * 3600 }).catch(() => undefined);
        bucket.escalationLevel = 'temp_suspend_ban_queue';
        status = 'action_taken';
        enforcementSummaryAr = restriction.reasonAr;
      } else if (!guardResult.allowed) {
        status = 'action_taken';
        enforcementSummaryAr =
          guardResult.restriction?.reasonAr ??
          guardResult.warning?.messageAr ??
          guardResult.violation?.reasonAr ??
          'تم تطبيق إجراء وقائي فوري بواسطة حارس قوانين المجتمع.';
      } else if (corroborationCount >= 2) {
        // 2 distinct complainants -> instant feature_lock (2h) + automatic surprise inspection sweep!
        const lockSec = 2 * 3600;
        const until = new Date(Date.now() + lockSec * 1000).toISOString();
        const restriction: UserRestriction = {
          userId: targetKey,
          kind: 'feature_lock',
          lockedFeatures: ['story', 'poll', 'feed_post', 'channel_message', 'chat_message'],
          ruleId: 'CG-MULTI-2',
          reasonAr: `تم تطبيق تقييد وقائي فوري لمدة ساعتين + تفتيش مفاجئ تلقائي ضد ${input.targetSafqaId} بعد تأكيد الشكوى من ${corroborationCount} أعضاء مختلفين.`,
          until,
          createdAt: nowIso(),
        };
        await env.KV.put(`cg:restrict:${targetKey}`, JSON.stringify(restriction), { expirationTtl: lockSec }).catch(() => undefined);
        await runSurpriseInspectionSweep({
          env,
          inspectorId: 'system:auto-sweep',
          inspectorSafqaId: 'SFQ-GUARD',
          targetType: 'user',
          targetId: input.targetSafqaId,
        }).catch(() => undefined);
        bucket.escalationLevel = 'feature_lock';
        status = 'action_taken';
        enforcementSummaryAr = restriction.reasonAr;
      }
    }
  }

  // If verified_true -> immediately award matching reward to the honest reporter & send instant notification!
  if (truthAnalysis.verdict === 'verified_true' && input.category !== 'appeal') {
    const rw = await awardCommunityPoints({
      env,
      userId: input.reporterId,
      trigger: 'valid_complaint_confirmed',
      trustScore: 85,
      verifications: input.reporterIsFounder ? ['founder'] : [],
      context: { corroborated: corroborationCount >= 2, targetId: ticketId },
      bypassAntiFarm: true,
    });
    if (rw.ok) {
      truthAnalysis.rewardAwarded = rw.awarded;
      await pushUserNotification(env, input.reporterId, {
        category: 'rewards',
        titleAr: `🎉 مكافأة فورية +${rw.awarded} نقطة لصدق بلاغك!`,
        bodyAr: `شكراً لحمايتك مجتمع صفقة! تم التحقق من التذكرة ${ticketId} وتطبيق العقوبة الفورية على المخالف.`,
      });
    }
  }

  const ticket: ComplaintTicket = {
    id: ticketId,
    reporterId: input.reporterId,
    reporterSafqaId: input.reporterSafqaId,
    reporterName: input.reporterName,
    targetUserId: input.targetUserId ?? null,
    targetSafqaId: input.targetSafqaId,
    targetType: input.targetType,
    targetId: input.targetId ?? null,
    category: input.category,
    reason: input.reason,
    evidenceText: input.evidenceText.slice(0, 600),
    evidenceHash,
    status,
    corroborationCount,
    truthAnalysis,
    enforcementSummaryAr,
    resolutionNoteAr: null,
    resolvedBy: null,
    createdAt,
    updatedAt: createdAt,
  };

  bucket.ticketIds = [ticketId, ...bucket.ticketIds].slice(0, 50);
  bucket.lastUpdatedAt = createdAt;
  await env.KV.put(bucketKey, JSON.stringify(bucket), { expirationTtl: 24 * 3600 }).catch(() => undefined);
  const existing = await listComplaints(env);
  await saveComplaints(env, [ticket, ...existing]);
  return { ok: true, ticket, guardResult };
}

export async function resolveComplaintTicket(input: {
  env: Env;
  ticketId: string;
  resolverEmail: string;
  status: 'resolved' | 'dismissed' | 'action_taken';
  resolutionNoteAr?: string;
}): Promise<ComplaintTicket | null> {
  const list = await listComplaints(input.env);
  const idx = list.findIndex((t) => t.id === input.ticketId);
  if (idx < 0) return null;
  list[idx] = {
    ...list[idx],
    status: input.status,
    resolutionNoteAr: input.resolutionNoteAr?.slice(0, 300) ?? list[idx].resolutionNoteAr ?? null,
    resolvedBy: input.resolverEmail,
    updatedAt: nowIso(),
  };
  await saveComplaints(input.env, list);
  return list[idx];
}

export async function listUserComplaints(env: Env, reporterId: string): Promise<ComplaintTicket[]> {
  const all = await listComplaints(env);
  return all.filter((t) => t.reporterId === reporterId);
}

export function isKnownRestriction(r: UserRestriction | null): boolean {
  return Boolean(r && Date.parse(r.until) > Date.now());
}

export { getUserRestriction, uid };


export interface TargetComplaintBucket {
  targetSafqaId: string;
  targetUserId?: string | null;
  distinctReporterIds: string[];
  ticketIds: string[];
  escalationLevel: 'none' | 'feature_lock' | 'temp_suspend_ban_queue';
  lastUpdatedAt: string;
}

export interface InspectionViolationItem {
  surface: 'story' | 'feed_post' | 'channel_message';
  itemId: string;
  authorId: string;
  authorSafqaId: string;
  ruleId: string;
  reasonAr: string;
  enforcement: string;
  quarantined: boolean;
}

export interface InspectionReport {
  id: string; // INSP-XXXXXX
  inspectorId: string;
  inspectorSafqaId: string;
  targetType: 'user' | 'channel' | 'feed' | 'stories';
  targetId: string;
  itemsScanned: number;
  violationsFound: number;
  itemsQuarantined: number;
  punishmentsExecuted: number;
  violations: InspectionViolationItem[];
  sealHash: string; // SHA-256 cryptographic seal
  createdAt: string;
}

const KV_TARGET_COMPLAINTS = (sfqId: string) => `comm:v2:complaints:target:${sfqId}`;
const KV_INSPECTIONS = 'gov:inspections:v1';

export async function getTargetComplaintSummary(env: Env, targetSafqaId: string): Promise<{
  bucket: TargetComplaintBucket;
  tickets: ComplaintTicket[];
}> {
  const [raw, all] = await Promise.all([
    env.KV.get(KV_TARGET_COMPLAINTS(targetSafqaId)).catch(() => null),
    listComplaints(env),
  ]);
  const bucket = parseJ<TargetComplaintBucket>(raw, {
    targetSafqaId,
    distinctReporterIds: [],
    ticketIds: [],
    escalationLevel: 'none',
    lastUpdatedAt: nowIso(),
  });
  const tickets = all.filter((t) => t.targetSafqaId === targetSafqaId);
  return { bucket, tickets };
}

export async function listInspectionReports(env: Env): Promise<InspectionReport[]> {
  const raw = await env.KV.get(KV_INSPECTIONS).catch(() => null);
  return parseJ<InspectionReport[]>(raw, []);
}

async function generateInspectionId(): Promise<string> {
  return `INSP-${randomCode(6)}`;
}

/**
 * Live Surprise Inspection System («نظام التفتيش المفاجئ الفوري لمراقبي المجتمع»).
 * Synchronously scans real live KV stories, feed posts, and channel messages,
 * quarantines violating items immediately, enforces rules punishment on offenders,
 * and returns a SHA-256 sealed INSP-XXXXXX report.
 */
export async function runSurpriseInspectionSweep(input: {
  env: Env;
  inspectorId: string;
  inspectorSafqaId: string;
  targetType: 'user' | 'channel' | 'feed' | 'stories';
  targetId: string;
  channelSlugs?: string[];
}): Promise<InspectionReport> {
  const { env, targetType, targetId } = input;
  const violations: InspectionViolationItem[] = [];
  let itemsScanned = 0;
  let itemsQuarantined = 0;
  let punishmentsExecuted = 0;

  const inspectItem = async (
    surface: 'story' | 'feed_post' | 'channel_message',
    item: any,
    text: string,
    urls: string[],
  ): Promise<boolean> => {
    if (item.quarantined || item.official || item.authorSafqaId === 'SFQ-FOUNDER') return false;
    itemsScanned++;
    const mediaMeta = urls
      .filter(Boolean)
      .map((u) => ({ url: u, kind: /\.(mp4|webm|mov)(\?|$)/i.test(u) ? ('video' as const) : ('image' as const) }));
    const hit = scanMediaAndLinks({ text, urls, media: mediaMeta }) ?? scanCommunityContent({ text, extraUrls: urls });
    if (!hit) return false;

    item.quarantined = true;
    itemsQuarantined++;

    const g = await inspectCommunityAction({
      env,
      userId: item.authorId,
      userName: item.authorName || item.authorSafqaId,
      isAdmin: false,
      actionKind: surface === 'story' ? 'story' : surface === 'feed_post' ? 'feed_post' : 'channel_message',
      text,
      extraUrls: urls,
      media: mediaMeta,
    });
    if (!g.allowed) punishmentsExecuted++;

    violations.push({
      surface,
      itemId: item.id,
      authorId: item.authorId,
      authorSafqaId: item.authorSafqaId || item.authorId,
      ruleId: hit.ruleId,
      reasonAr: hit.reasonAr,
      enforcement: g.enforcement,
      quarantined: true,
    });
    return true;
  };

  // 1. Stories sweep
  if (targetType === 'stories' || targetType === 'user') {
    const stories = parseJ<any[]>(await env.KV.get('c2:stories:v1').catch(() => null), []);
    let changed = false;
    for (const s of stories) {
      if (targetType === 'user' && s.authorSafqaId !== targetId && s.authorId !== targetId) continue;
      const urls = [s.image, s.deal?.url].filter((x): x is string => typeof x === 'string');
      if (await inspectItem('story', s, s.caption ?? '', urls)) changed = true;
    }
    if (changed) await env.KV.put('c2:stories:v1', JSON.stringify(stories), { expirationTtl: 48 * 3600 }).catch(() => undefined);
  }

  // 2. Feed sweep
  if (targetType === 'feed' || targetType === 'user') {
    const posts = parseJ<any[]>(await env.KV.get('c2:feed:v1').catch(() => null), []);
    let changed = false;
    for (const p of posts) {
      if (targetType === 'user' && p.authorSafqaId !== targetId && p.authorId !== targetId) continue;
      const urls = [p.image, p.deal?.image, p.deal?.url].filter((x): x is string => typeof x === 'string');
      if (await inspectItem('feed_post', p, `${p.caption ?? ''} ${p.deal?.title ?? ''}`, urls)) changed = true;
    }
    if (changed) await env.KV.put('c2:feed:v1', JSON.stringify(posts), { expirationTtl: 30 * 24 * 3600 }).catch(() => undefined);
  }

  // 3. Channels sweep
  if (targetType === 'channel' || targetType === 'user') {
    const slugs = targetType === 'channel' ? [targetId] : input.channelSlugs ?? ['flash', 'electronics', 'mobiles', 'supermarket', 'perfumes', 'fashion', 'amazon-noon'];
    for (const slug of slugs) {
      const key = `c2:ch:${slug}:msgs`;
      const msgs = parseJ<any[]>(await env.KV.get(key).catch(() => null), []);
      let changed = false;
      for (const m of msgs) {
        if (targetType === 'user' && m.authorSafqaId !== targetId && m.authorId !== targetId) continue;
        const urls = [m.deal?.image, m.deal?.url].filter((x): x is string => typeof x === 'string');
        if (await inspectItem('channel_message', m, m.text ?? '', urls)) changed = true;
      }
      if (changed) await env.KV.put(key, JSON.stringify(msgs), { expirationTtl: 14 * 24 * 3600 }).catch(() => undefined);
    }
  }

  const createdAt = nowIso();
  const id = await generateInspectionId();
  const sealHash = await sha256(
    ['safqa:inspection:v1', id, input.inspectorSafqaId, targetType, targetId, itemsScanned, violations.length, createdAt].join('|'),
  );

  const report: InspectionReport = {
    id,
    inspectorId: input.inspectorId,
    inspectorSafqaId: input.inspectorSafqaId,
    targetType,
    targetId,
    itemsScanned,
    violationsFound: violations.length,
    itemsQuarantined,
    punishmentsExecuted,
    violations,
    sealHash,
    createdAt,
  };

  const prev = await listInspectionReports(env);
  await env.KV.put(KV_INSPECTIONS, JSON.stringify([report, ...prev].slice(0, 100)), { expirationTtl: 60 * 24 * 3600 }).catch(
    () => undefined,
  );
  return report;
}
