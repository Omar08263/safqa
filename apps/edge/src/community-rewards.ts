// Safqa Composable Multi-Scenario Points, Rewards, Anti-Farming, Clawback,
// Cooperative Missions & Co-Development Lab (Zero-D1, 100% KV-backed).
import { getUserRestriction, type GuardEnforcementAction } from './community-guard';
import { type Env, nowIso, parseJ, uid } from './util';
import type { VerificationType } from './verification';

export type RewardTrigger =
  | 'deal_spotted'
  | 'fake_discount_caught'
  | 'price_verified'
  | 'story_posted'
  | 'poll_created'
  | 'poll_voted'
  | 'helpful_comment'
  | 'valid_complaint_confirmed'
  | 'daily_clean_checkin'
  | 'squad_mission_complete'
  | 'proposal_submitted'
  | 'proposal_approved'
  | 'new_member_helped'
  | 'bug_reported'
  | 'streak_milestone';

export interface RewardContext {
  firstInCategory?: boolean;
  corroborated?: boolean;
  flashWindow?: boolean;
  targetId?: string;
}

export interface UserRewardLedger {
  userId: string;
  points: number;
  cleanStreakDays: number;
  lastCheckinDay: string | null;
  claimedRewards: string[];
  clawbackTotal: number;
  recentEvents: {
    id: string;
    trigger: string;
    delta: number;
    multiplier: number;
    at: string;
  }[];
}

export interface RewardCatalogItem {
  id: string;
  nameAr: string;
  descAr: string;
  costPoints: number;
  category: 'frame' | 'boost' | 'badge' | 'slot' | 'builder';
  emoji: string;
}

export interface CooperativeMission {
  id: string;
  titleAr: string;
  descAr: string;
  emoji: string;
  targetCount: number;
  currentCount: number;
  contributors: Record<string, number>;
  rewardPoints: number;
  completed: boolean;
  completedAt?: string | null;
}

export interface CoDevProposal {
  id: string;
  authorId: string;
  authorSafqaId: string;
  authorName: string;
  category: 'feature' | 'store' | 'rule' | 'ux';
  title: string;
  description: string;
  votes: string[];
  status: 'open' | 'planned' | 'shipped' | 'declined';
  createdAt: string;
  updatedAt: string;
}

export const BASE_REWARD_POINTS: Record<RewardTrigger, number> = {
  deal_spotted: 25,
  fake_discount_caught: 40,
  price_verified: 8,
  story_posted: 18,
  poll_created: 14,
  poll_voted: 5,
  helpful_comment: 10,
  valid_complaint_confirmed: 35,
  daily_clean_checkin: 15,
  squad_mission_complete: 50,
  proposal_submitted: 20,
  proposal_approved: 120,
  new_member_helped: 16,
  bug_reported: 60,
  streak_milestone: 45,
};

export const CLAWBACK_PENALTIES: Record<Exclude<GuardEnforcementAction, 'allow'>, number> = {
  warn: 25,
  cooldown: 15,
  feature_lock: 75,
  temp_suspend: 200,
  ban_recommendation: 300,
};

export const REWARDS_CATALOG: RewardCatalogItem[] = [
  {
    id: 'frame_obsidian_gold',
    nameAr: 'إطار الصائد الذهبي',
    descAr: 'إطار فاخر حول صورتك في الفيد والقنوات.',
    costPoints: 150,
    category: 'frame',
    emoji: '🖼️',
  },
  {
    id: 'spotlight_boost',
    nameAr: 'تعزيز إبراز صفقة (24 ساعة)',
    descAr: 'يبرز صفقتك الموثقة في أعلى فيد «الرائج الآن».',
    costPoints: 120,
    category: 'boost',
    emoji: '🚀',
  },
  {
    id: 'extra_story_slot',
    nameAr: 'رصيد ستوري واستطلاعات إضافي',
    descAr: 'يفتحلك 3 ستوري واستطلاعات إضافية يومياً.',
    costPoints: 90,
    category: 'slot',
    emoji: '⚡',
  },
  {
    id: 'badge_discount_detective',
    nameAr: 'شارة كاشف الخصومات الوهمية',
    descAr: 'شارة نادرة لصائدي التلاعب في الأسعار.',
    costPoints: 220,
    category: 'badge',
    emoji: '🕵️',
  },
  {
    id: 'co_builder_honor',
    nameAr: 'لقب «شريك التطوير»',
    descAr: 'تقدير خاص للمساهمين في تطوير ميزات صفقة.',
    costPoints: 300,
    category: 'builder',
    emoji: '🛠️',
  },
];

export const DEFAULT_MISSIONS: CooperativeMission[] = [
  {
    id: 'mission_verify_prices',
    titleAr: 'مهمة التحقق الجماعي من الأسعار',
    descAr: 'تعاونوا للتحقق من 20 صفقة حقيقية («السعر صادق / اتغير») لحماية المشترين.',
    emoji: '✅',
    targetCount: 20,
    currentCount: 0,
    contributors: {},
    rewardPoints: 50,
    completed: false,
    completedAt: null,
  },
  {
    id: 'mission_catch_fake',
    titleAr: 'مهمة كشف الخصومات الوهمية',
    descAr: 'تعاونوا لرصد وتقييم 10 عروض مشكوك في خصمها في السوق المصري.',
    emoji: '🔎',
    targetCount: 10,
    currentCount: 0,
    contributors: {},
    rewardPoints: 65,
    completed: false,
    completedAt: null,
  },
  {
    id: 'mission_review_flash',
    titleAr: 'مهمة مراجعة صفقات الفلاش',
    descAr: 'شاركوا تقييماتكم وتصويتاتكم على 15 صفقة فلاش داخل القنوات.',
    emoji: '⚡',
    targetCount: 15,
    currentCount: 0,
    contributors: {},
    rewardPoints: 45,
    completed: false,
    completedAt: null,
  },
];

const KV_LEDGER = (uidKey: string) => `rw:ledger:${uidKey}`;
const KV_FARM = (uidKey: string, trigger: string) => `rw:farm:${uidKey}:${trigger}`;
const KV_MISSIONS = 'rw:missions:v1';
const KV_PROPOSALS = 'rw:proposals:v1';

/**
 * Composable Multi-Scenario Reward Calculator:
 * Base Points × Clean-Streak Multiplier (1.0x..2.5x) × Trust Tier Multiplier (0.5x..1.5x)
 * × Verification Tier Bonus (+0%..+35%) × Context Bonus (firstInCategory, corroborated, flashWindow).
 */
export function computeComposableReward(input: {
  trigger: RewardTrigger;
  cleanStreakDays: number;
  trustScore: number;
  verifications: VerificationType[];
  context?: RewardContext;
}): {
  basePoints: number;
  streakMult: number;
  trustMult: number;
  verifMult: number;
  contextMult: number;
  totalMultiplier: number;
  awardedPoints: number;
} {
  const basePoints = BASE_REWARD_POINTS[input.trigger] ?? 10;
  // Clean-streak multiplier: 1.0x -> up to 2.5x (+0.1x per clean day, capped at +1.5x)
  const streakMult = Number(Math.min(2.5, 1 + Math.max(0, input.cleanStreakDays) * 0.1).toFixed(2));
  // Trust tier multiplier: 0.5x (low trust) -> 1.5x (high trust 90+)
  const trustMult =
    input.trustScore >= 90 ? 1.5 : input.trustScore >= 75 ? 1.2 : input.trustScore >= 50 ? 1.0 : 0.5;
  // Verification tier bonus: +10% to +35%
  let verifBonus = 0;
  if (input.verifications.includes('founder')) verifBonus = 0.35;
  else if (input.verifications.includes('gold_hunter')) verifBonus = 0.25;
  else if (input.verifications.includes('price_analyst') || input.verifications.includes('community_guardian')) verifBonus = 0.2;
  else if (input.verifications.includes('early_pioneer') || input.verifications.includes('official_store')) verifBonus = 0.1;
  const verifMult = Number((1 + verifBonus).toFixed(2));

  // Context bonuses (composable across thousands of real scenario combinations)
  let ctxBonus = 0;
  if (input.context?.firstInCategory) ctxBonus += 0.2;
  if (input.context?.corroborated) ctxBonus += 0.25;
  if (input.context?.flashWindow) ctxBonus += 0.15;
  const contextMult = Number((1 + ctxBonus).toFixed(2));

  const totalMultiplier = Number((streakMult * trustMult * verifMult * contextMult).toFixed(2));
  const awardedPoints = Math.max(1, Math.round(basePoints * totalMultiplier));

  return { basePoints, streakMult, trustMult, verifMult, contextMult, totalMultiplier, awardedPoints };
}

export async function readRewardLedger(env: Env, userId: string): Promise<UserRewardLedger> {
  const raw = await env.KV.get(KV_LEDGER(userId)).catch(() => null);
  return parseJ<UserRewardLedger>(raw, {
    userId,
    points: 0,
    cleanStreakDays: 1,
    lastCheckinDay: null,
    claimedRewards: [],
    clawbackTotal: 0,
    recentEvents: [],
  });
}

async function saveRewardLedger(env: Env, ledger: UserRewardLedger): Promise<void> {
  await env.KV.put(KV_LEDGER(ledger.userId), JSON.stringify(ledger), { expirationTtl: 180 * 24 * 3600 }).catch(
    () => undefined,
  );
}

/**
 * Grant points with Anti-Farming & Collusion Guard.
 * Blocks rapid duplicate farming on the same trigger/target and claws back fraudulent bursts.
 */
export async function awardCommunityPoints(input: {
  env: Env;
  userId: string;
  trigger: RewardTrigger;
  trustScore: number;
  verifications: VerificationType[];
  context?: RewardContext;
  bypassAntiFarm?: boolean;
}): Promise<
  | { ok: true; awarded: number; multiplier: number; ledger: UserRewardLedger }
  | { ok: false; farmingDetected: true; clawedBack: number; messageAr: string }
> {
  const { env, userId, trigger } = input;

  // Anti-Farming & Collusion Guard: max 4 awards of same trigger within 60s, and no duplicate targetId farming
  if (!input.bypassAntiFarm) {
    const now = Date.now();
    const farmKey = KV_FARM(userId, trigger);
    const recent = parseJ<{ ts: number; targetId?: string }[]>(await env.KV.get(farmKey).catch(() => null), []).filter(
      (x) => now - x.ts < 60_000,
    );
    const dupTarget = Boolean(input.context?.targetId && recent.some((x) => x.targetId === input.context?.targetId));
    if (dupTarget || recent.length >= 4) {
      const ledger = await readRewardLedger(env, userId);
      const claw = Math.min(ledger.points, 25);
      ledger.points = Math.max(0, ledger.points - claw);
      ledger.clawbackTotal += claw;
      ledger.cleanStreakDays = 0;
      ledger.recentEvents = [
        { id: uid('rw_'), trigger: `clawback:anti_farm:${trigger}`, delta: -claw, multiplier: 1, at: nowIso() },
        ...ledger.recentEvents,
      ].slice(0, 40);
      await saveRewardLedger(env, ledger);
      return {
        ok: false,
        farmingDetected: true,
        clawedBack: claw,
        messageAr: 'تم رصد محاولة تجميع نقاط وهمي/متكرر! تم سحب النقاط المخالفة وتصفير سلسلة النظافة فوراً.',
      };
    }
    recent.push({ ts: now, targetId: input.context?.targetId });
    await env.KV.put(farmKey, JSON.stringify(recent), { expirationTtl: 90 }).catch(() => undefined);
  }

  const ledger = await readRewardLedger(env, userId);
  const calc = computeComposableReward({
    trigger,
    cleanStreakDays: ledger.cleanStreakDays,
    trustScore: input.trustScore,
    verifications: input.verifications,
    context: input.context,
  });

  ledger.points += calc.awardedPoints;
  if (trigger === 'daily_clean_checkin') {
    const today = new Date().toISOString().slice(0, 10);
    if (ledger.lastCheckinDay !== today) {
      ledger.cleanStreakDays = Math.min(30, ledger.cleanStreakDays + 1);
      ledger.lastCheckinDay = today;
    }
  }
  ledger.recentEvents = [
    { id: uid('rw_'), trigger, delta: calc.awardedPoints, multiplier: calc.totalMultiplier, at: nowIso() },
    ...ledger.recentEvents,
  ].slice(0, 40);
  await saveRewardLedger(env, ledger);
  return { ok: true, awarded: calc.awardedPoints, multiplier: calc.totalMultiplier, ledger };
}

/**
 * Automatic Penalty Clawback when a rule violation occurs.
 * Immediately deducts points and resets clean-record streak multiplier!
 */
export async function applyPenaltyClawback(
  env: Env,
  userId: string,
  enforcement: Exclude<GuardEnforcementAction, 'allow'>,
): Promise<{ deducted: number; ledger: UserRewardLedger }> {
  const ledger = await readRewardLedger(env, userId);
  const penalty = CLAWBACK_PENALTIES[enforcement] ?? 25;
  const deducted = Math.min(ledger.points, penalty);
  ledger.points = Math.max(0, ledger.points - penalty);
  ledger.clawbackTotal += penalty;
  ledger.cleanStreakDays = 0;
  ledger.recentEvents = [
    { id: uid('rw_'), trigger: `penalty:${enforcement}`, delta: -penalty, multiplier: 1, at: nowIso() },
    ...ledger.recentEvents,
  ].slice(0, 40);
  await saveRewardLedger(env, ledger);
  return { deducted: penalty, ledger };
}

export async function claimRewardItem(input: {
  env: Env;
  userId: string;
  rewardId: string;
  isFounder?: boolean;
}): Promise<{ ok: true; ledger: UserRewardLedger; item: RewardCatalogItem } | { ok: false; status: number; messageAr: string }> {
  const item = REWARDS_CATALOG.find((x) => x.id === input.rewardId);
  if (!item) return { ok: false, status: 404, messageAr: 'المكافأة غير موجودة' };

  if (!input.isFounder) {
    const restriction = await getUserRestriction(input.env, input.userId);
    if (restriction) {
      return { ok: false, status: 403, messageAr: 'استبدال المكافآت مقفل مؤقتاً أثناء وجود تقييد نشط من حارس القوانين.' };
    }
  }

  const ledger = await readRewardLedger(input.env, input.userId);
  if (ledger.claimedRewards.includes(item.id)) {
    return { ok: false, status: 400, messageAr: 'قمت بتفعيل هذه المكافأة بالفعل.' };
  }
  if (!input.isFounder && ledger.points < item.costPoints) {
    return { ok: false, status: 400, messageAr: `تحتاج ${item.costPoints} نقطة لتفعيل «${item.nameAr}» (رصيدك الحالي ${ledger.points}).` };
  }
  if (!input.isFounder) ledger.points -= item.costPoints;
  ledger.claimedRewards.push(item.id);
  ledger.recentEvents = [
    { id: uid('rw_'), trigger: `claim:${item.id}`, delta: input.isFounder ? 0 : -item.costPoints, multiplier: 1, at: nowIso() },
    ...ledger.recentEvents,
  ].slice(0, 40);
  await saveRewardLedger(input.env, ledger);
  return { ok: true, ledger, item };
}

// ---------- Cooperative Community Missions ----------

export async function listMissions(env: Env): Promise<CooperativeMission[]> {
  const raw = await env.KV.get(KV_MISSIONS).catch(() => null);
  const saved = parseJ<CooperativeMission[] | null>(raw, null);
  if (saved && saved.length) return saved;
  return DEFAULT_MISSIONS.map((m) => ({ ...m, contributors: { ...m.contributors } }));
}

export async function contributeToMission(input: {
  env: Env;
  missionId: string;
  userId: string;
  amount?: number;
}): Promise<{ ok: true; mission: CooperativeMission; justCompleted: boolean } | { ok: false; status: number; messageAr: string }> {
  const missions = await listMissions(input.env);
  const idx = missions.findIndex((m) => m.id === input.missionId);
  if (idx < 0) return { ok: false, status: 404, messageAr: 'المهمة غير موجودة' };
  const m = missions[idx];
  if (m.completed) return { ok: false, status: 400, messageAr: 'تم إكمال هذه المهمة الجماعية بالفعل!' };

  const step = Math.max(1, Math.min(5, Math.round(input.amount ?? 1)));
  m.currentCount = Math.min(m.targetCount, m.currentCount + step);
  m.contributors[input.userId] = (m.contributors[input.userId] ?? 0) + step;

  let justCompleted = false;
  if (m.currentCount >= m.targetCount) {
    m.completed = true;
    m.completedAt = nowIso();
    justCompleted = true;
    // Grant shared mission completion reward to every contributor!
    await Promise.all(
      Object.keys(m.contributors).map(async (cid) => {
        const l = await readRewardLedger(input.env, cid);
        l.points += m.rewardPoints;
        l.recentEvents = [
          { id: uid('rw_'), trigger: 'squad_mission_complete', delta: m.rewardPoints, multiplier: 1, at: nowIso() },
          ...l.recentEvents,
        ].slice(0, 40);
        await saveRewardLedger(input.env, l);
      }),
    );
  }
  missions[idx] = m;
  await input.env.KV.put(KV_MISSIONS, JSON.stringify(missions), { expirationTtl: 30 * 24 * 3600 }).catch(() => undefined);
  return { ok: true, mission: m, justCompleted };
}

// ---------- Safqa Co-Development Lab («مختبر تطوير صفقة») ----------

export async function listProposals(env: Env): Promise<CoDevProposal[]> {
  const raw = await env.KV.get(KV_PROPOSALS).catch(() => null);
  return parseJ<CoDevProposal[]>(raw, []);
}

export async function createProposal(input: {
  env: Env;
  authorId: string;
  authorSafqaId: string;
  authorName: string;
  category: CoDevProposal['category'];
  title: string;
  description: string;
}): Promise<CoDevProposal> {
  const existing = await listProposals(input.env);
  const now = nowIso();
  const prop: CoDevProposal = {
    id: uid('prop_'),
    authorId: input.authorId,
    authorSafqaId: input.authorSafqaId,
    authorName: input.authorName,
    category: input.category,
    title: input.title,
    description: input.description,
    votes: [input.authorId],
    status: 'open',
    createdAt: now,
    updatedAt: now,
  };
  await input.env.KV.put(KV_PROPOSALS, JSON.stringify([prop, ...existing].slice(0, 120)), { expirationTtl: 90 * 24 * 3600 }).catch(
    () => undefined,
  );
  return prop;
}

export async function toggleProposalVote(
  env: Env,
  proposalId: string,
  userId: string,
): Promise<CoDevProposal | null> {
  const list = await listProposals(env);
  const idx = list.findIndex((p) => p.id === proposalId);
  if (idx < 0) return null;
  const p = list[idx];
  if (p.votes.includes(userId)) p.votes = p.votes.filter((u) => u !== userId);
  else p.votes.push(userId);
  p.updatedAt = nowIso();
  list[idx] = p;
  await env.KV.put(KV_PROPOSALS, JSON.stringify(list), { expirationTtl: 90 * 24 * 3600 }).catch(() => undefined);
  return p;
}

export async function updateProposalStatus(input: {
  env: Env;
  proposalId: string;
  status: CoDevProposal['status'];
}): Promise<{ proposal: CoDevProposal; coBuilderRewarded: boolean } | null> {
  const list = await listProposals(input.env);
  const idx = list.findIndex((p) => p.id === input.proposalId);
  if (idx < 0) return null;
  const prevStatus = list[idx].status;
  list[idx] = { ...list[idx], status: input.status, updatedAt: nowIso() };
  await input.env.KV.put(KV_PROPOSALS, JSON.stringify(list), { expirationTtl: 90 * 24 * 3600 }).catch(() => undefined);

  let coBuilderRewarded = false;
  if ((input.status === 'planned' || input.status === 'shipped') && prevStatus === 'open') {
    const ledger = await readRewardLedger(input.env, list[idx].authorId);
    const bonus = input.status === 'shipped' ? 180 : 120;
    ledger.points += bonus;
    if (!ledger.claimedRewards.includes('co_builder_honor')) {
      ledger.claimedRewards.push('co_builder_honor');
    }
    ledger.recentEvents = [
      { id: uid('rw_'), trigger: 'proposal_approved', delta: bonus, multiplier: 1, at: nowIso() },
      ...ledger.recentEvents,
    ].slice(0, 40);
    await saveRewardLedger(input.env, ledger);
    coBuilderRewarded = true;
  }

  return { proposal: list[idx], coBuilderRewarded };
}
