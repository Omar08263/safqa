// Safqa Community v2 («مجتمع صفقة») — 100% Safqa-native, ZERO D1 reads/writes!
// All ephemeral community state (Stories, Channel messages, Polls, Feed posts,
// Reactions, Bookmarks, User stats, Unlock state, Chat upgrades) lives in Cloudflare KV.
// Real live deals are pulled directly from HOME_DEALS_KEY ('home:deals:v1') in KV —
// zero fake users, zero stale seeded claims.
// Every write passes through community-guard.ts in real time.
import type { Authed } from './auth';
import { HOME_DEALS_KEY, type HomeCard, type HomeDeals } from './catalog/home-deals';
import {
  getUserRestriction,
  inspectCommunityAction,
  listBanRecommendations,
  listRecentGuardEvents,
  registerClawbackHook,
  type GuardResult,
  type UserRestriction,
} from './community-guard';
import {
  enqueueVerificationApplication,
  evaluateVerificationChecks,
  grantUserVerification,
  isFounderIdentity,
  listVerificationApplications,
  pickPrimaryVerification,
  readUserVerifications,
  resolveVerificationApplication,
  resolveUserVerificationSummary,
  VERIFICATION_CATALOG,
  type VerificationType,
} from './verification';
import {
  computeTrustScore,
  deriveSafqaId,
  fileSealedComplaint,
  getTargetComplaintSummary,
  getUserStrikesCount,
  listComplaints,
  listInspectionReports,
  runSurpriseInspectionSweep,
  listUserComplaints,
  resolveComplaintTicket,
  type ComplaintCategory,
  type ComplaintTargetType,
} from './governance';
import {
  applyPenaltyClawback,
  awardCommunityPoints,
  claimRewardItem,
  contributeToMission,
  createProposal,
  listMissions,
  listProposals,
  readRewardLedger,
  REWARDS_CATALOG,
  toggleProposalVote,
  updateProposalStatus,
  type CoDevProposal,
} from './community-rewards';
import {
  listMergedNotifications,
  markNotificationsRead,
  pushBroadcastNotification,
  pushUserNotification,
  readNotificationPrefs,
  saveNotificationPrefs,
  type NotificationCategory,
} from './community-notifications';
import { type Env, fail, json, nowIso, parseJ, str, uid } from './util';

// ---------- Shared Types ----------

export interface DealEmbed {
  id: string;
  title: string;
  price: number;
  wasPrice?: number | null;
  discountPct?: number | null;
  store: string;
  storeAr: string;
  image?: string | null;
  url?: string | null;
  category?: string | null;
}

export interface DealStory {
  id: string;
  authorId: string;
  authorName: string;
  authorHandle?: string | null;
  authorSafqaId?: string;
  authorTier: number;
  authorVerification?: VerificationType | null;
  official?: boolean;
  founderStory?: boolean;
  caption: string;
  accent: string;
  image?: string | null;
  deal?: DealEmbed | null;
  reactions: Record<string, string[]>;
  createdAt: string;
  expiresAt: string;
}

export interface ChannelDef {
  slug: string;
  nameAr: string;
  nameEn: string;
  emoji: string;
  descriptionAr: string;
  accent: string;
  temporary?: boolean;
  createdBy?: string;
  expiresAt?: string;
  keywords: string[];
}

export interface QuoteRef {
  id: string;
  authorName: string;
  excerpt: string;
}

export interface ChannelMessage {
  id: string;
  channelSlug: string;
  authorId: string;
  authorSafqaId?: string;
  authorName: string;
  authorTier: number;
  authorVerification?: VerificationType | null;
  official?: boolean;
  pinned?: boolean;
  text: string;
  replyTo?: QuoteRef | null;
  deal?: DealEmbed | null;
  reactions: Record<string, string[]>;
  createdAt: string;
}

export interface ChannelPoll {
  id: string;
  channelSlug: string;
  authorId: string;
  authorName: string;
  question: string;
  deal?: DealEmbed | null;
  options: { id: string; label: string; votes: string[] }[];
  createdAt: string;
  expiresAt: string;
}

export interface FeedComment {
  id: string;
  parentId?: string | null;
  authorId: string;
  authorSafqaId?: string;
  authorName: string;
  authorTier: number;
  authorVerification?: VerificationType | null;
  text: string;
  mentions: string[];
  createdAt: string;
}

export interface FeedPost {
  id: string;
  channelSlug: string;
  authorId: string;
  authorSafqaId?: string;
  authorName: string;
  authorTier: number;
  authorVerification?: VerificationType | null;
  official?: boolean;
  pinned?: boolean;
  caption: string;
  image?: string | null;
  deal: DealEmbed;
  priceCheck: {
    accurate: string[];
    changed: string[];
  };
  reactions: Record<string, string[]>;
  comments: FeedComment[];
  createdAt: string;
}

export interface ChatV2Message {
  id: string;
  roomId: string;
  authorId: string;
  authorSafqaId?: string;
  authorName: string;
  authorTier: number;
  authorVerification?: VerificationType | null;
  text: string;
  replyTo?: QuoteRef | null;
  deal?: DealEmbed | null;
  reactions: Record<string, string[]>;
  status: 'sent' | 'delivered';
  createdAt: string;
}

export interface UserCommunityStats {
  points: number;
  verifiedPosts: number;
  helpfulVotes: number;
  storiesCount: number;
  pollsCount: number;
}

export type AbilityKey =
  | 'browse_channels'
  | 'vote_polls'
  | 'react'
  | 'comment'
  | 'post_feed'
  | 'save_collections'
  | 'create_story'
  | 'create_poll'
  | 'create_room'
  | 'flash_priority';

export interface HunterTierState {
  level: 1 | 2 | 3 | 4;
  nameAr: string;
  nameEn: string;
  badge: string;
  totalPoints: number;
  nextLevelPoints: number | null;
  progressPct: number;
  stats: UserCommunityStats;
  unlockedAbilities: AbilityKey[];
  lockedByTier: AbilityKey[];
  lockedByGuard: AbilityKey[];
  restriction: UserRestriction | null;
}

// ---------- Built-in Safqa Channels (100% Safqa-native) ----------

export const DEFAULT_CHANNELS: ChannelDef[] = [
  {
    slug: 'flash',
    nameAr: 'صفقات الفلاش',
    nameEn: 'Flash Drops',
    emoji: '⚡',
    descriptionAr: 'أقوى نزولات الأسعار اللحظية والتنبيهات السريعة من رادار صفقة.',
    accent: '#f59e0b',
    keywords: ['flash', 'drop', 'عرض', 'خصم'],
  },
  {
    slug: 'electronics',
    nameAr: 'إلكترونيات',
    nameEn: 'Electronics',
    emoji: '💻',
    descriptionAr: 'لاب توب، شاشات، سماعات، إكسسوارات تقنية، وأجهزة ألعاب.',
    accent: '#38bdf8',
    keywords: ['laptop', 'tv', 'headphone', 'speaker', 'gaming', 'monitor', 'لابتوب', 'شاشة', 'سماعة', 'إلكترون'],
  },
  {
    slug: 'mobiles',
    nameAr: 'موبايلات',
    nameEn: 'Mobiles',
    emoji: '📱',
    descriptionAr: 'هواتف ذكية، تابلت، ساعات ذكية، وشواحن أصلية بأفضل سعر في مصر.',
    accent: '#818cf8',
    keywords: ['phone', 'mobile', 'iphone', 'samsung', 'xiaomi', 'realme', 'موبايل', 'هاتف', 'تليفون', 'ايفون'],
  },
  {
    slug: 'supermarket',
    nameAr: 'سوبرماركت',
    nameEn: 'Supermarket',
    emoji: '🛒',
    descriptionAr: 'مقاضي البيت، القهوة، المنظفات، وعروض البقالة اليومية.',
    accent: '#34d399',
    keywords: ['grocery', 'food', 'coffee', 'supermarket', 'بقالة', 'قهوة', 'سوبرماركت', 'منظف'],
  },
  {
    slug: 'perfumes',
    nameAr: 'عطور',
    nameEn: 'Perfumes',
    emoji: '✨',
    descriptionAr: 'عطور أصلية، برفانات، وعروض العناية الشخصية.',
    accent: '#f472b6',
    keywords: ['perfume', 'fragrance', 'eau de', 'عطر', 'برفان', 'عناية'],
  },
  {
    slug: 'fashion',
    nameAr: 'أزياء',
    nameEn: 'Fashion',
    emoji: '👟',
    descriptionAr: 'ملابس، أحذية رياضية، شنط، وخصومات البراندات.',
    accent: '#fb7185',
    keywords: ['shoe', 'sneaker', 'shirt', 'jacket', 'fashion', 'حذاء', 'ملابس', 'أزياء', 'كوتشي'],
  },
  {
    slug: 'amazon-noon',
    nameAr: 'أمازون ونون',
    nameEn: 'Amazon & Noon',
    emoji: '📦',
    descriptionAr: 'أفضل صفقات أمازون مصر ونون وتصفيات المستودعات الموثقة.',
    accent: '#fbbf24',
    keywords: ['amazon', 'noon', 'أمازون', 'نون'],
  },
];

// ---------- KV Keys ----------

const KV_STORIES = 'c2:stories:v1';
const KV_CUSTOM_ROOMS = 'c2:rooms:v1';
const KV_CH_MSGS = (slug: string) => `c2:ch:${slug}:msgs`;
const KV_CH_POLLS = (slug: string) => `c2:ch:${slug}:polls`;
const KV_FEED = 'c2:feed:v1';
const KV_CHAT = (roomId: string) => `c2:chat:${roomId}:msgs`;
const KV_STATS = (userId: string) => `c2:stats:${userId}`;
const KV_PREFS = (userId: string) => `c2:prefs:${userId}`;
const KV_BOOKMARKS = (userId: string) => `c2:bookmarks:${userId}`;
const KV_REPORTS = 'c2:reports:v1';

const STORY_TTL_MS = 24 * 3600 * 1000;
const STORY_EMOJIS = ['🔥', '👏', '🤯', '💸'];
const MSG_EMOJIS = ['🔥', '❤️', '👏', '🤯', '💸', '✅', '😂'];

interface UserCommunityPrefs {
  followedChannels: string[];
  mutedChannels: string[];
  blockedUsers: string[];
}

interface BookmarkEntry {
  postId: string;
  collection: string;
  savedAt: string;
}

// ---------- Progressive Unlocks & Hunter Tiers ----------

export const TIER_LADDER = [
  {
    level: 1 as const,
    nameAr: 'صائد جديد',
    nameEn: 'New Hunter',
    badge: '🧭',
    minPoints: 0,
    abilities: ['browse_channels', 'vote_polls', 'react', 'comment'] as AbilityKey[],
  },
  {
    level: 2 as const,
    nameAr: 'صائد نشط',
    nameEn: 'Active Hunter',
    badge: '🔥',
    minPoints: 100,
    abilities: ['post_feed', 'save_collections'] as AbilityKey[],
  },
  {
    level: 3 as const,
    nameAr: 'صائد موثق',
    nameEn: 'Verified Hunter',
    badge: '✅',
    minPoints: 300,
    abilities: ['create_story', 'create_poll'] as AbilityKey[],
  },
  {
    level: 4 as const,
    nameAr: 'قائد مجتمع',
    nameEn: 'Community Leader',
    badge: '👑',
    minPoints: 700,
    abilities: ['create_room', 'flash_priority'] as AbilityKey[],
  },
];

const ALL_ABILITIES: AbilityKey[] = TIER_LADDER.flatMap((t) => t.abilities);

export function computeHunterTier(input: {
  baseXp: number;
  stats: UserCommunityStats;
  isAdmin?: boolean;
  restriction: UserRestriction | null;
}): HunterTierState {
  const totalPoints = Math.max(0, Math.round((input.baseXp || 0) + (input.stats.points || 0)));
  let level: 1 | 2 | 3 | 4 = 1;
  if (input.isAdmin || totalPoints >= 700) level = 4;
  else if (totalPoints >= 300 || input.stats.helpfulVotes >= 5) level = 3;
  else if (totalPoints >= 100 || input.stats.verifiedPosts >= 2 || input.stats.helpfulVotes >= 2) level = 2;

  const current = TIER_LADDER.find((t) => t.level === level) ?? TIER_LADDER[0];
  const next = TIER_LADDER.find((t) => t.level === level + 1) ?? null;
  const progressPct = next
    ? Math.min(100, Math.max(0, Math.round(((totalPoints - current.minPoints) / (next.minPoints - current.minPoints)) * 100)))
    : 100;

  const tierUnlocked = new Set<AbilityKey>();
  for (const t of TIER_LADDER) {
    if (t.level <= level) for (const ab of t.abilities) tierUnlocked.add(ab);
  }

  const lockedByGuard = new Set<AbilityKey>();
  if (input.restriction) {
    if (input.restriction.kind === 'temp_suspend') {
      for (const ab of ['comment', 'post_feed', 'create_story', 'create_poll', 'create_room'] as AbilityKey[]) {
        lockedByGuard.add(ab);
      }
    } else {
      for (const f of input.restriction.lockedFeatures) {
        if (f === 'story') lockedByGuard.add('create_story');
        if (f === 'poll') lockedByGuard.add('create_poll');
        if (f === 'feed_post') lockedByGuard.add('post_feed');
        if (f === 'room_create') lockedByGuard.add('create_room');
        if (f === 'channel_message') lockedByGuard.add('comment');
      }
    }
  }

  const unlockedAbilities = ALL_ABILITIES.filter((ab) => tierUnlocked.has(ab) && !lockedByGuard.has(ab));
  const lockedByTier = ALL_ABILITIES.filter((ab) => !tierUnlocked.has(ab));

  return {
    level,
    nameAr: current.nameAr,
    nameEn: current.nameEn,
    badge: current.badge,
    totalPoints,
    nextLevelPoints: next ? next.minPoints : null,
    progressPct,
    stats: input.stats,
    unlockedAbilities,
    lockedByTier,
    lockedByGuard: Array.from(lockedByGuard),
    restriction: input.restriction,
  };
}

// ---------- KV Helpers ----------

async function readStats(env: Env, userId: string): Promise<UserCommunityStats> {
  const raw = await env.KV.get(KV_STATS(userId)).catch(() => null);
  return parseJ<UserCommunityStats>(raw, { points: 0, verifiedPosts: 0, helpfulVotes: 0, storiesCount: 0, pollsCount: 0 });
}

async function addPoints(
  env: Env,
  userId: string,
  delta: Partial<UserCommunityStats>,
): Promise<UserCommunityStats> {
  const cur = await readStats(env, userId);
  const next: UserCommunityStats = {
    points: cur.points + (delta.points ?? 0),
    verifiedPosts: cur.verifiedPosts + (delta.verifiedPosts ?? 0),
    helpfulVotes: cur.helpfulVotes + (delta.helpfulVotes ?? 0),
    storiesCount: cur.storiesCount + (delta.storiesCount ?? 0),
    pollsCount: cur.pollsCount + (delta.pollsCount ?? 0),
  };
  await env.KV.put(KV_STATS(userId), JSON.stringify(next), { expirationTtl: 90 * 24 * 3600 }).catch(() => undefined);
  return next;
}

async function readPrefs(env: Env, userId: string): Promise<UserCommunityPrefs> {
  const raw = await env.KV.get(KV_PREFS(userId)).catch(() => null);
  return parseJ<UserCommunityPrefs>(raw, { followedChannels: ['flash', 'amazon-noon'], mutedChannels: [], blockedUsers: [] });
}

async function readBookmarks(env: Env, userId: string): Promise<BookmarkEntry[]> {
  const raw = await env.KV.get(KV_BOOKMARKS(userId)).catch(() => null);
  return parseJ<BookmarkEntry[]>(raw, []);
}

async function loadRealLiveDeals(env: Env): Promise<DealEmbed[]> {
  const raw = await env.KV.get(HOME_DEALS_KEY).catch(() => null);
  const hd = parseJ<HomeDeals | null>(raw, null);
  if (!hd) return [];
  const seen = new Set<string>();
  const out: DealEmbed[] = [];
  const pushCard = (c: HomeCard | undefined) => {
    if (!c || !c.id || seen.has(c.id)) return;
    seen.add(c.id);
    const price = Number((c as any).price ?? (c as any).bestPrice ?? 0);
    if (!Number.isFinite(price) || price <= 0) return;
    const wasPrice = Number((c as any).listPrice ?? (c as any).was ?? 0) || null;
    const discountPct =
      Number((c as any).discountPct ?? (c as any).pct ?? 0) ||
      (wasPrice && wasPrice > price ? Math.round(((wasPrice - price) / wasPrice) * 100) : null);
    out.push({
      id: String(c.id),
      title: String((c as any).title ?? (c as any).name ?? 'صفقة صفقة'),
      price,
      wasPrice,
      discountPct,
      store: String((c as any).store?.id ?? (c as any).store ?? 'safqa'),
      storeAr: String((c as any).store?.nameAr ?? (c as any).storeAr ?? (c as any).store ?? 'متجر موثق'),
      image: (c as any).image ?? (c as any).img ?? null,
      url: `/product/${encodeURIComponent(String(c.id))}`,
      category: (c as any).category ?? (c as any).cat ?? null,
    });
  };
  for (const d of hd.drops ?? []) pushCard(d.card);
  for (const b of hd.best ?? []) pushCard(b);
  for (const n of hd.newest ?? []) pushCard(n);
  return out.slice(0, 30);
}

function buildOfficialFlashStories(deals: DealEmbed[]): DealStory[] {
  const now = Date.now();
  const expiresAt = new Date(now + STORY_TTL_MS).toISOString();
  const accents = ['#f59e0b', '#38bdf8', '#34d399', '#f472b6'];
  return deals.slice(0, 4).map((d, i) => ({
    id: `official-story-${d.id}`,
    authorId: 'safqa:official',
    authorName: 'إعلان صفقة الرسمي',
    authorHandle: 'safqa_official',
    authorTier: 4,
    official: true,
    caption: d.discountPct
      ? `⚡ هبوط سعر حقيقي بنسبة ${d.discountPct}% على ${d.title.slice(0, 65)}`
      : `⚡ صفقة موثقة الآن بسعر ${d.price.toLocaleString('en-US')} ج.م`,
    accent: accents[i % accents.length],
    image: d.image ?? null,
    deal: d,
    reactions: {},
    createdAt: new Date(now - i * 600_000).toISOString(),
    expiresAt,
  }));
}

function matchDealForChannel(ch: ChannelDef, deals: DealEmbed[]): DealEmbed | null {
  if (!deals.length) return null;
  if (ch.slug === 'flash') return deals[0] ?? null;
  const hit = deals.find((d) => {
    const hay = `${d.title} ${d.store} ${d.storeAr} ${d.category ?? ''}`.toLowerCase();
    return ch.keywords.some((kw) => hay.includes(kw.toLowerCase()));
  });
  return hit ?? deals[0] ?? null;
}

function guardErrorResponse(g: GuardResult): Response {
  const headers: Record<string, string> = {};
  if (g.retryAfterSec) headers['retry-after'] = String(g.retryAfterSec);
  return json(
    {
      ok: false,
      error: {
        code: `guard_${g.enforcement}`,
        message:
          g.warning?.messageAr ??
          g.violation?.reasonAr ??
          g.restriction?.reasonAr ??
          'تم إيقاف هذا الإجراء بواسطة حارس قوانين المجتمع.',
      },
      guard: g,
    },
    g.status || 403,
    headers,
  );
}

function sanitizeDealEmbed(raw: any): DealEmbed | null {
  if (!raw || typeof raw !== 'object') return null;
  const price = Number(raw.price);
  if (!Number.isFinite(price) || price <= 0) return null;
  const wasPrice = raw.wasPrice != null ? Number(raw.wasPrice) : null;
  const discountPct =
    raw.discountPct != null
      ? Number(raw.discountPct)
      : wasPrice && wasPrice > price
        ? Math.round(((wasPrice - price) / wasPrice) * 100)
        : null;
  return {
    id: str(raw.id, 80) || uid('deal_'),
    title: str(raw.title, 160) || 'صفقة صفقة',
    price,
    wasPrice: wasPrice && Number.isFinite(wasPrice) && wasPrice > 0 ? wasPrice : null,
    discountPct: discountPct && Number.isFinite(discountPct) ? Math.min(95, Math.max(0, discountPct)) : null,
    store: str(raw.store, 60) || 'safqa',
    storeAr: str(raw.storeAr, 60) || str(raw.store, 60) || 'متجر موثق',
    image: typeof raw.image === 'string' && /^https?:\/\//.test(raw.image) ? raw.image.slice(0, 500) : null,
    url: typeof raw.url === 'string' ? raw.url.slice(0, 300) : null,
    category: raw.category ? str(raw.category, 50) : null,
  };
}

function toggleEmoji(map: Record<string, string[]>, emoji: string, userId: string): Record<string, string[]> {
  const next = { ...map };
  const list = Array.isArray(next[emoji]) ? [...next[emoji]] : [];
  const idx = list.indexOf(userId);
  if (idx >= 0) list.splice(idx, 1);
  else list.push(userId);
  if (list.length === 0) delete next[emoji];
  else next[emoji] = list;
  return next;
}

// ---------- Route Registration ----------

type Ctx = { req: Request; env: Env; url: URL; p: string[]; exec: ExecutionContext };
type RouteFn = (method: string, path: string, handler: (c: Ctx) => Promise<unknown> | unknown) => void;

export function registerCommunityV2(
  on: RouteFn,
  deps: {
    need: (c: Ctx) => Promise<Authed>;
    needAdmin: (c: Ctx) => Promise<string>;
    body: (c: Ctx, max?: number) => Promise<Record<string, any>>;
    auth: (env: Env, req: Request) => Promise<Authed | null>;
  },
) {
  const { need, needAdmin, body, auth } = deps;
  registerClawbackHook(async (env, userId, enforcement) => {
    await applyPenaltyClawback(env, userId, enforcement);
  });

  async function optionalAuth(c: Ctx): Promise<Authed | null> {
    try {
      return await auth(c.env, c.req);
    } catch {
      return null;
    }
  }

  async function getTierFor(env: Env, a: Authed): Promise<HunterTierState> {
    const founder = isFounderIdentity(env, a);
    const [stats, restriction] = await Promise.all([
      readStats(env, a.user.id),
      founder ? Promise.resolve(null) : getUserRestriction(env, a.user.id),
    ]);
    return computeHunterTier({ baseXp: a.user.xp ?? 0, stats, isAdmin: founder || a.admin, restriction });
  }

  async function getPrimaryBadgeFor(env: Env, a: Authed): Promise<VerificationType | null> {
    if (isFounderIdentity(env, a)) return 'founder';
    const rec = await readUserVerifications(env, a.user.id);
    return pickPrimaryVerification(rec.types.filter((t) => t !== 'founder'));
  }

  async function getVerificationBundle(env: Env, a: Authed) {
    const tier = await getTierFor(env, a);
    return resolveUserVerificationSummary(
      env,
      a,
      {
        totalPoints: tier.totalPoints,
        tierLevel: tier.level,
        verifiedPosts: tier.stats.verifiedPosts,
        helpfulVotes: tier.stats.helpfulVotes,
        storiesCount: tier.stats.storiesCount,
        pollsCount: tier.stats.pollsCount,
        hasActiveRestriction: Boolean(tier.restriction),
      },
      tier.restriction,
    );
  }

  async function loadAllChannels(env: Env): Promise<ChannelDef[]> {
    const raw = await env.KV.get(KV_CUSTOM_ROOMS).catch(() => null);
    const now = Date.now();
    const custom = parseJ<ChannelDef[]>(raw, []).filter((r) => !r.expiresAt || Date.parse(r.expiresAt) > now);
    return [...DEFAULT_CHANNELS, ...custom];
  }

  // ---- Overview (single fast KV call for the Community Hub) ----
  on('GET', '/api/v6/community/overview', async (c) => {
    const [me, deals, storiesRaw, channels] = await Promise.all([
      optionalAuth(c),
      loadRealLiveDeals(c.env),
      c.env.KV.get(KV_STORIES).catch(() => null),
      loadAllChannels(c.env),
    ]);
    const now = Date.now();
    const userStories = parseJ<DealStory[]>(storiesRaw, []).filter((s) => Date.parse(s.expiresAt) > now && !(s as any).quarantined);
    const stories = [...buildOfficialFlashStories(deals), ...userStories];
    const [tier, prefs, verification, safqaId] = me
      ? await Promise.all([
          getTierFor(c.env, me),
          readPrefs(c.env, me.user.id),
          getVerificationBundle(c.env, me),
          deriveSafqaId(me.user.id, isFounderIdentity(c.env, me)),
        ])
      : [null, { followedChannels: ['flash', 'amazon-noon'], mutedChannels: [], blockedUsers: [] }, null, null];

    return {
      stories,
      channels: channels.map((ch) => ({
        ...ch,
        followed: prefs.followedChannels.includes(ch.slug),
        muted: prefs.mutedChannels.includes(ch.slug),
        pinnedDeal: matchDealForChannel(ch, deals),
      })),
      liveDeals: deals.slice(0, 12),
      tier,
      tierLadder: TIER_LADDER,
      safqaId,
      verification,
      verificationCatalog: VERIFICATION_CATALOG,
    };
  });

  // ---- Progressive Unlocks & Hunter Tiers ----
  on('GET', '/api/v6/community/me/tier', async (c) => {
    const a = await need(c);
    const tier = await getTierFor(c.env, a);
    return { tier, ladder: TIER_LADDER };
  });

  // ---- 1. «ستوري الصفقات» (24h Ephemeral Stories) ----
  on('GET', '/api/v6/community/stories', async (c) => {
    const [deals, raw] = await Promise.all([
      loadRealLiveDeals(c.env),
      c.env.KV.get(KV_STORIES).catch(() => null),
    ]);
    const now = Date.now();
    const userStories = parseJ<DealStory[]>(raw, []).filter((s) => Date.parse(s.expiresAt) > now && !(s as any).quarantined);
    return { items: [...buildOfficialFlashStories(deals), ...userStories] };
  });

  on('POST', '/api/v6/community/stories', async (c) => {
    const a = await need(c);
    const b = await body(c, 16_000);
    const caption = str(b.caption, 280);
    if (!caption) fail(400, 'caption_required', 'اكتب وصف قصير للستوري');

    const tier = await getTierFor(c.env, a);
    if (!tier.unlockedAbilities.includes('create_story')) {
      if (tier.lockedByGuard.includes('create_story')) {
        fail(403, 'guard_locked', tier.restriction?.reasonAr ?? 'ميزة الستوري مقيدة مؤقتاً بسبب مخالفة القوانين.');
      }
      fail(403, 'tier_locked', 'نشر «ستوري الصفقات» بيفتح عند المستوى ٣ (صائد موثق — 300 نقطة).');
    }

    const deal = sanitizeDealEmbed(b.deal);
    const g = await inspectCommunityAction({
      env: c.env,
      userId: a.user.id,
      userName: a.user.name,
      isAdmin: a.admin,
      actionKind: 'story',
      text: caption,
      extraUrls: [b.image, b.videoUrl, deal?.url].filter((x): x is string => typeof x === 'string'),
      media: Array.isArray(b.media) ? b.media : [b.image, b.videoUrl].filter((x): x is string => typeof x === 'string').map((u) => ({ url: u, kind: /\.(mp4|webm|mov)(\?|$)/i.test(u) ? ('video' as const) : ('image' as const) })),
      dealPrice: deal?.price ?? null,
      dealWasPrice: deal?.wasPrice ?? null,
    });
    if (!g.allowed) return guardErrorResponse(g);

    const now = Date.now();
    const [badge, authorSafqaId] = await Promise.all([getPrimaryBadgeFor(c.env, a), deriveSafqaId(a.user.id, isFounderIdentity(c.env, a))]);
    const story: DealStory = {
      id: uid('st_'),
      authorId: a.user.id,
      authorSafqaId,
      authorName: a.user.name,
      authorHandle: a.user.handle,
      authorTier: tier.level,
      authorVerification: badge,
      founderStory: badge === 'founder',
      caption,
      accent: str(b.accent, 20) || '#f59e0b',
      image: typeof b.image === 'string' && /^https?:\/\//.test(b.image) ? b.image.slice(0, 500) : deal?.image ?? null,
      deal,
      reactions: {},
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + STORY_TTL_MS).toISOString(),
    };

    const existing = parseJ<DealStory[]>(await c.env.KV.get(KV_STORIES).catch(() => null), []).filter(
      (s) => Date.parse(s.expiresAt) > now,
    );
    const next = [story, ...existing].slice(0, 60);
    await c.env.KV.put(KV_STORIES, JSON.stringify(next), { expirationTtl: 48 * 3600 });
    await addPoints(c.env, a.user.id, { points: 15, storiesCount: 1 });
    return { ok: true, story };
  });

  on('POST', '/api/v6/community/stories/:id/react', async (c) => {
    const a = await need(c);
    const storyId = decodeURIComponent(c.p[0] ?? '');
    const b = await body(c, 1024);
    const emoji = str(b.emoji, 8);
    if (!STORY_EMOJIS.includes(emoji)) fail(400, 'invalid_emoji', 'اختر تفاعل متاح للستوري');

    if (storyId.startsWith('official-story-')) {
      const key = `c2:story-react:${storyId}`;
      const cur = parseJ<Record<string, string[]>>(await c.env.KV.get(key).catch(() => null), {});
      const updated = toggleEmoji(cur, emoji, a.user.id);
      await c.env.KV.put(key, JSON.stringify(updated), { expirationTtl: 24 * 3600 });
      return { ok: true, reactions: updated };
    }

    const existing = parseJ<DealStory[]>(await c.env.KV.get(KV_STORIES).catch(() => null), []);
    const idx = existing.findIndex((s) => s.id === storyId);
    if (idx < 0) fail(404, 'story_not_found', 'الستوري انتهت أو غير موجودة');
    existing[idx] = { ...existing[idx], reactions: toggleEmoji(existing[idx].reactions, emoji, a.user.id) };
    await c.env.KV.put(KV_STORIES, JSON.stringify(existing), { expirationTtl: 48 * 3600 });
    return { ok: true, reactions: existing[idx].reactions };
  });

  // ---- 2. «قنوات وغرف الصفقات» (Deal Channels & Category Rooms) ----
  on('GET', '/api/v6/community/channels', async (c) => {
    const [me, deals, channels] = await Promise.all([
      optionalAuth(c),
      loadRealLiveDeals(c.env),
      loadAllChannels(c.env),
    ]);
    const prefs = me ? await readPrefs(c.env, me.user.id) : { followedChannels: ['flash', 'amazon-noon'], mutedChannels: [], blockedUsers: [] };
    return {
      items: channels.map((ch) => ({
        ...ch,
        followed: prefs.followedChannels.includes(ch.slug),
        muted: prefs.mutedChannels.includes(ch.slug),
        pinnedDeal: matchDealForChannel(ch, deals),
      })),
    };
  });

  on('POST', '/api/v6/community/channels/rooms', async (c) => {
    const a = await need(c);
    const tier = await getTierFor(c.env, a);
    if (!tier.unlockedAbilities.includes('create_room')) {
      fail(403, 'tier_locked', 'فتح غرف الصفقات المؤقتة متاح لقادة المجتمع (المستوى ٤ — 700 نقطة).');
    }
    const b = await body(c, 4096);
    const nameAr = str(b.nameAr, 60);
    const descriptionAr = str(b.descriptionAr, 160) || 'غرفة صفقات مؤقتة لمدة 24 ساعة.';
    if (!nameAr) fail(400, 'name_required', 'اكتب اسم الغرفة');

    const g = await inspectCommunityAction({
      env: c.env,
      userId: a.user.id,
      userName: a.user.name,
      isAdmin: a.admin,
      actionKind: 'room_create',
      text: `${nameAr} ${descriptionAr}`,
    });
    if (!g.allowed) return guardErrorResponse(g);

    const slug = `room-${uid('').slice(0, 8)}`;
    const room: ChannelDef = {
      slug,
      nameAr,
      nameEn: str(b.nameEn, 60) || nameAr,
      emoji: str(b.emoji, 8) || '🔥',
      descriptionAr,
      accent: str(b.accent, 20) || '#f59e0b',
      temporary: true,
      createdBy: a.user.id,
      expiresAt: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
      keywords: [],
    };
    const existing = parseJ<ChannelDef[]>(await c.env.KV.get(KV_CUSTOM_ROOMS).catch(() => null), []).filter(
      (r) => !r.expiresAt || Date.parse(r.expiresAt) > Date.now(),
    );
    await c.env.KV.put(KV_CUSTOM_ROOMS, JSON.stringify([room, ...existing].slice(0, 20)), { expirationTtl: 48 * 3600 });
    return { ok: true, room };
  });

  on('GET', '/api/v6/community/channels/:slug/messages', async (c) => {
    const slug = decodeURIComponent(c.p[0] ?? '');
    const channels = await loadAllChannels(c.env);
    const ch = channels.find((x) => x.slug === slug);
    if (!ch) fail(404, 'channel_not_found', 'القناة غير موجودة');

    const [msgsRaw, pollsRaw, deals] = await Promise.all([
      c.env.KV.get(KV_CH_MSGS(slug)).catch(() => null),
      c.env.KV.get(KV_CH_POLLS(slug)).catch(() => null),
      loadRealLiveDeals(c.env),
    ]);
    const now = Date.now();
    const messages = parseJ<ChannelMessage[]>(msgsRaw, []).filter((m) => !(m as any).quarantined);
    const polls = parseJ<ChannelPoll[]>(pollsRaw, []).filter((p) => Date.parse(p.expiresAt) > now);
    return {
      channel: ch,
      pinnedDeal: matchDealForChannel(ch, deals),
      messages,
      polls,
    };
  });

  on('POST', '/api/v6/community/channels/:slug/messages', async (c) => {
    const a = await need(c);
    const slug = decodeURIComponent(c.p[0] ?? '');
    const channels = await loadAllChannels(c.env);
    if (!channels.some((x) => x.slug === slug)) fail(404, 'channel_not_found', 'القناة غير موجودة');

    const b = await body(c, 8192);
    const text = str(b.text, 800);
    if (!text) fail(400, 'text_required', 'اكتب رسالتك الأول');

    const deal = sanitizeDealEmbed(b.deal);
    const g = await inspectCommunityAction({
      env: c.env,
      userId: a.user.id,
      userName: a.user.name,
      isAdmin: a.admin,
      actionKind: 'channel_message',
      text,
      extraUrls: deal?.url ? [deal.url] : [],
      dealPrice: deal?.price ?? null,
      dealWasPrice: deal?.wasPrice ?? null,
    });
    if (!g.allowed) return guardErrorResponse(g);

    const tier = await getTierFor(c.env, a);
    const existing = parseJ<ChannelMessage[]>(await c.env.KV.get(KV_CH_MSGS(slug)).catch(() => null), []);
    let replyTo: QuoteRef | null = null;
    if (typeof b.replyToId === 'string' && b.replyToId) {
      const target = existing.find((m) => m.id === b.replyToId);
      if (target) replyTo = { id: target.id, authorName: target.authorName, excerpt: target.text.slice(0, 90) };
    }

    const [badge, authorSafqaId] = await Promise.all([getPrimaryBadgeFor(c.env, a), deriveSafqaId(a.user.id, isFounderIdentity(c.env, a))]);
    const msg: ChannelMessage = {
      id: uid('cm_'),
      channelSlug: slug,
      authorId: a.user.id,
      authorSafqaId,
      authorName: a.user.name,
      authorTier: tier.level,
      authorVerification: badge,
      text,
      replyTo,
      deal,
      reactions: {},
      createdAt: nowIso(),
    };
    const next = [...existing, msg].slice(-120);
    await c.env.KV.put(KV_CH_MSGS(slug), JSON.stringify(next), { expirationTtl: 14 * 24 * 3600 });
    await addPoints(c.env, a.user.id, { points: 5 });
    return { ok: true, message: msg };
  });

  on('POST', '/api/v6/community/channels/:slug/polls', async (c) => {
    const a = await need(c);
    const slug = decodeURIComponent(c.p[0] ?? '');
    const tier = await getTierFor(c.env, a);
    if (!tier.unlockedAbilities.includes('create_poll')) {
      if (tier.lockedByGuard.includes('create_poll')) {
        fail(403, 'guard_locked', tier.restriction?.reasonAr ?? 'ميزة الاستطلاعات مقيدة مؤقتاً.');
      }
      fail(403, 'tier_locked', 'إنشاء استطلاعات «تسوى ولا لأ؟» بيفتح عند المستوى ٣ (صائد موثق — 300 نقطة).');
    }

    const b = await body(c, 8192);
    const question = str(b.question, 180) || 'الصفقة دي تسوى ولا لأ؟';
    const rawOpts: string[] = Array.isArray(b.options) && b.options.length >= 2
      ? b.options.slice(0, 4).map((x: unknown) => str(x, 60)).filter(Boolean)
      : ['تسوى جداً 🔥', 'سعرها عادي 😐', 'غالية / استنى ⏳'];
    if (rawOpts.length < 2) fail(400, 'options_required', 'أضف خيارين على الأقل للاستطلاع');

    const deal = sanitizeDealEmbed(b.deal);
    const g = await inspectCommunityAction({
      env: c.env,
      userId: a.user.id,
      userName: a.user.name,
      isAdmin: a.admin,
      actionKind: 'poll',
      text: `${question} ${rawOpts.join(' ')}`,
      dealPrice: deal?.price ?? null,
      dealWasPrice: deal?.wasPrice ?? null,
    });
    if (!g.allowed) return guardErrorResponse(g);

    const poll: ChannelPoll = {
      id: uid('pl_'),
      channelSlug: slug,
      authorId: a.user.id,
      authorName: a.user.name,
      question,
      deal,
      options: rawOpts.map((label, i) => ({ id: `opt_${i + 1}`, label, votes: [] })),
      createdAt: nowIso(),
      expiresAt: new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
    };
    const existing = parseJ<ChannelPoll[]>(await c.env.KV.get(KV_CH_POLLS(slug)).catch(() => null), []);
    await c.env.KV.put(KV_CH_POLLS(slug), JSON.stringify([poll, ...existing].slice(0, 30)), { expirationTtl: 7 * 24 * 3600 });
    await addPoints(c.env, a.user.id, { points: 10, pollsCount: 1 });
    return { ok: true, poll };
  });

  on('POST', '/api/v6/community/channels/:slug/vote', async (c) => {
    const a = await need(c);
    const slug = decodeURIComponent(c.p[0] ?? '');
    const b = await body(c, 2048);
    const pollId = str(b.pollId, 80);
    const optionId = str(b.optionId, 40);
    const polls = parseJ<ChannelPoll[]>(await c.env.KV.get(KV_CH_POLLS(slug)).catch(() => null), []);
    const pIdx = polls.findIndex((p) => p.id === pollId);
    if (pIdx < 0) fail(404, 'poll_not_found', 'الاستطلاع غير موجود');

    const poll = polls[pIdx];
    const target = poll.options.find((o) => o.id === optionId);
    if (!target) fail(400, 'option_not_found', 'خيار التصويت غير صالح');

    for (const o of poll.options) {
      o.votes = o.votes.filter((u) => u !== a.user.id);
    }
    target.votes.push(a.user.id);
    polls[pIdx] = poll;
    await c.env.KV.put(KV_CH_POLLS(slug), JSON.stringify(polls), { expirationTtl: 7 * 24 * 3600 });
    await addPoints(c.env, a.user.id, { points: 3, helpfulVotes: 1 });

    const totalVotes = poll.options.reduce((n, o) => n + o.votes.length, 0);
    return {
      ok: true,
      poll,
      totalVotes,
      percentages: poll.options.map((o) => ({
        id: o.id,
        count: o.votes.length,
        pct: totalVotes > 0 ? Math.round((o.votes.length / totalVotes) * 100) : 0,
      })),
    };
  });

  on('POST', '/api/v6/community/channels/:slug/react', async (c) => {
    const a = await need(c);
    const slug = decodeURIComponent(c.p[0] ?? '');
    const b = await body(c, 2048);
    const messageId = str(b.messageId, 80);
    const emoji = str(b.emoji, 8);
    if (!MSG_EMOJIS.includes(emoji)) fail(400, 'invalid_emoji', 'تفاعل غير مدعوم');

    const msgs = parseJ<ChannelMessage[]>(await c.env.KV.get(KV_CH_MSGS(slug)).catch(() => null), []);
    const idx = msgs.findIndex((m) => m.id === messageId);
    if (idx < 0) fail(404, 'message_not_found', 'الرسالة غير موجودة');
    msgs[idx] = { ...msgs[idx], reactions: toggleEmoji(msgs[idx].reactions, emoji, a.user.id) };
    await c.env.KV.put(KV_CH_MSGS(slug), JSON.stringify(msgs), { expirationTtl: 14 * 24 * 3600 });
    return { ok: true, reactions: msgs[idx].reactions };
  });

  on('POST', '/api/v6/community/channels/:slug/prefs', async (c) => {
    const a = await need(c);
    const slug = decodeURIComponent(c.p[0] ?? '');
    const b = await body(c, 1024);
    const prefs = await readPrefs(c.env, a.user.id);
    if (typeof b.follow === 'boolean') {
      prefs.followedChannels = b.follow
        ? Array.from(new Set([...prefs.followedChannels, slug]))
        : prefs.followedChannels.filter((s) => s !== slug);
    }
    if (typeof b.mute === 'boolean') {
      prefs.mutedChannels = b.mute
        ? Array.from(new Set([...prefs.mutedChannels, slug]))
        : prefs.mutedChannels.filter((s) => s !== slug);
    }
    await c.env.KV.put(KV_PREFS(a.user.id), JSON.stringify(prefs), { expirationTtl: 90 * 24 * 3600 });
    return { ok: true, prefs };
  });

  // ---- 3. «فيد المجتمع» (Instagram-inspired Visual Deal Feed) ----
  on('GET', '/api/v6/community/feed', async (c) => {
    const tab = c.url.searchParams.get('tab') || 'trending';
    const [me, raw, deals] = await Promise.all([
      optionalAuth(c),
      c.env.KV.get(KV_FEED).catch(() => null),
      loadRealLiveDeals(c.env),
    ]);
    const posts = parseJ<FeedPost[]>(raw, []).filter((p) => !(p as any).quarantined);

    const officialFallback: FeedPost[] = deals.slice(0, 6).map((d) => ({
      id: `official-feed-${d.id}`,
      channelSlug: 'flash',
      authorId: 'safqa:official',
      authorName: 'إعلان صفقة الرسمي',
      authorTier: 4,
      official: true,
      caption: d.discountPct
        ? `صفقة مرصودة فعلياً من رادار صفقة بخصم ${d.discountPct}% — شاركنا تقييمك للسعر الآن!`
        : `صفقة موثقة من رادار صفقة بسعر ${d.price.toLocaleString('en-US')} ج.م — هل السعر لسه شغال عندك؟`,
      image: d.image ?? null,
      deal: d,
      priceCheck: { accurate: [], changed: [] },
      reactions: {},
      comments: [],
      createdAt: nowIso(),
    }));

    const combined = posts.length > 0 ? posts : officialFallback;
    let bookmarkedIds = new Set<string>();
    const collections: Record<string, string> = {};
    let followed = new Set<string>(['flash', 'amazon-noon']);

    if (me) {
      const [bms, prefs] = await Promise.all([readBookmarks(c.env, me.user.id), readPrefs(c.env, me.user.id)]);
      bookmarkedIds = new Set(bms.map((x) => x.postId));
      for (const x of bms) collections[x.postId] = x.collection;
      followed = new Set(prefs.followedChannels);
    }

    let items = combined;
    if (tab === 'following') {
      items = combined.filter((p) => followed.has(p.channelSlug));
    } else if (tab === 'saved') {
      items = combined.filter((p) => bookmarkedIds.has(p.id));
    } else if (tab === 'trending') {
      items = [...combined].sort((a, b) => {
        if (Boolean(b.pinned) !== Boolean(a.pinned)) return b.pinned ? 1 : -1;
        const score = (p: FeedPost) =>
          p.priceCheck.accurate.length * 3 +
          p.comments.length * 2 +
          Object.values(p.reactions).reduce((n, l) => n + l.length, 0);
        return score(b) - score(a);
      });
    } else {
      items = [...combined].sort((a, b) => {
        if (Boolean(b.pinned) !== Boolean(a.pinned)) return b.pinned ? 1 : -1;
        return Date.parse(b.createdAt) - Date.parse(a.createdAt);
      });
    }

    return {
      tab,
      items: items.map((p) => ({
        ...p,
        bookmarked: bookmarkedIds.has(p.id),
        collection: collections[p.id] ?? null,
      })),
    };
  });

  on('POST', '/api/v6/community/feed', async (c) => {
    const a = await need(c);
    const tier = await getTierFor(c.env, a);
    if (!tier.unlockedAbilities.includes('post_feed')) {
      if (tier.lockedByGuard.includes('post_feed')) {
        fail(403, 'guard_locked', tier.restriction?.reasonAr ?? 'النشر في الفيد مقيد مؤقتاً.');
      }
      fail(403, 'tier_locked', 'النشر في «فيد المجتمع» بيفتح عند المستوى ٢ (صائد نشط — 100 نقطة).');
    }

    const b = await body(c, 16_000);
    const caption = str(b.caption, 600);
    const deal = sanitizeDealEmbed(b.deal);
    if (!caption) fail(400, 'caption_required', 'اكتب وصف للصفقة');
    if (!deal) fail(400, 'deal_required', 'أضف بيانات الصفقة والسعر الحقيقي');

    const g = await inspectCommunityAction({
      env: c.env,
      userId: a.user.id,
      userName: a.user.name,
      isAdmin: a.admin || isFounderIdentity(c.env, a),
      actionKind: 'feed_post',
      text: `${caption} ${deal.title}`,
      extraUrls: [b.image, b.videoUrl, deal.url].filter((x): x is string => typeof x === 'string'),
      media: Array.isArray(b.media) ? b.media : [b.image, b.videoUrl].filter((x): x is string => typeof x === 'string').map((u) => ({ url: u, kind: /\.(mp4|webm|mov)(\?|$)/i.test(u) ? ('video' as const) : ('image' as const) })),
      dealPrice: deal.price,
      dealWasPrice: deal.wasPrice ?? null,
    });
    if (!g.allowed) return guardErrorResponse(g);

    const [badge, authorSafqaId] = await Promise.all([getPrimaryBadgeFor(c.env, a), deriveSafqaId(a.user.id, isFounderIdentity(c.env, a))]);
    const post: FeedPost = {
      id: uid('fp_'),
      channelSlug: str(b.channelSlug, 40) || 'flash',
      authorId: a.user.id,
      authorSafqaId,
      authorName: a.user.name,
      authorTier: tier.level,
      authorVerification: badge,
      caption,
      image: typeof b.image === 'string' && /^https?:\/\//.test(b.image) ? b.image.slice(0, 500) : deal.image ?? null,
      deal,
      priceCheck: { accurate: [a.user.id], changed: [] },
      reactions: {},
      comments: [],
      createdAt: nowIso(),
    };
    const existing = parseJ<FeedPost[]>(await c.env.KV.get(KV_FEED).catch(() => null), []);
    await c.env.KV.put(KV_FEED, JSON.stringify([post, ...existing].slice(0, 100)), { expirationTtl: 30 * 24 * 3600 });
    await addPoints(c.env, a.user.id, { points: 20, verifiedPosts: 1 });
    return { ok: true, post };
  });

  on('POST', '/api/v6/community/feed/:id/verify', async (c) => {
    const a = await need(c);
    const postId = decodeURIComponent(c.p[0] ?? '');
    const b = await body(c, 1024);
    const verdict = b.verdict === 'changed' ? 'changed' : 'accurate';

    const verifRec = await readUserVerifications(c.env, a.user.id);
    const isAnalyst = verifRec.types.includes('price_analyst') || isFounderIdentity(c.env, a);

    const posts = parseJ<FeedPost[]>(await c.env.KV.get(KV_FEED).catch(() => null), []);
    const idx = posts.findIndex((p) => p.id === postId);
    if (idx < 0) {
      const key = `c2:price-check:${postId}`;
      const pc = parseJ<{ accurate: string[]; changed: string[] }>(await c.env.KV.get(key).catch(() => null), {
        accurate: [],
        changed: [],
      });
      pc.accurate = pc.accurate.filter((u) => u !== a.user.id && u !== `${a.user.id}:2x`);
      pc.changed = pc.changed.filter((u) => u !== a.user.id && u !== `${a.user.id}:2x`);
      pc[verdict].push(a.user.id);
      if (isAnalyst) pc[verdict].push(`${a.user.id}:2x`);
      await c.env.KV.put(key, JSON.stringify(pc), { expirationTtl: 7 * 24 * 3600 });
      await addPoints(c.env, a.user.id, { points: 4, helpfulVotes: 1 });
      return { ok: true, priceCheck: pc, weight: isAnalyst ? 2 : 1 };
    }

    const pc = posts[idx].priceCheck;
    pc.accurate = pc.accurate.filter((u) => u !== a.user.id && u !== `${a.user.id}:2x`);
    pc.changed = pc.changed.filter((u) => u !== a.user.id && u !== `${a.user.id}:2x`);
    pc[verdict].push(a.user.id);
    if (isAnalyst) pc[verdict].push(`${a.user.id}:2x`);
    posts[idx] = { ...posts[idx], priceCheck: pc };
    await c.env.KV.put(KV_FEED, JSON.stringify(posts), { expirationTtl: 30 * 24 * 3600 });
    await addPoints(c.env, a.user.id, { points: 4, helpfulVotes: 1 });
    return { ok: true, priceCheck: pc, weight: isAnalyst ? 2 : 1 };
  });

  on('POST', '/api/v6/community/feed/:id/bookmark', async (c) => {
    const a = await need(c);
    const postId = decodeURIComponent(c.p[0] ?? '');
    const b = await body(c, 1024);
    const collection = str(b.collection, 40) || 'محفوظاتي';
    const bms = await readBookmarks(c.env, a.user.id);
    const exists = bms.some((x) => x.postId === postId);
    const next = exists
      ? bms.filter((x) => x.postId !== postId)
      : [{ postId, collection, savedAt: nowIso() }, ...bms].slice(0, 120);
    await c.env.KV.put(KV_BOOKMARKS(a.user.id), JSON.stringify(next), { expirationTtl: 90 * 24 * 3600 });
    return { ok: true, bookmarked: !exists, collection: !exists ? collection : null };
  });

  on('POST', '/api/v6/community/feed/:id/comments', async (c) => {
    const a = await need(c);
    const postId = decodeURIComponent(c.p[0] ?? '');
    const b = await body(c, 4096);
    const text = str(b.text, 500);
    if (!text) fail(400, 'text_required', 'اكتب تعليقك الأول');

    const g = await inspectCommunityAction({
      env: c.env,
      userId: a.user.id,
      userName: a.user.name,
      isAdmin: a.admin || isFounderIdentity(c.env, a),
      actionKind: 'comment',
      text,
    });
    if (!g.allowed) return guardErrorResponse(g);

    const [tier, badge, authorSafqaId] = await Promise.all([getTierFor(c.env, a), getPrimaryBadgeFor(c.env, a), deriveSafqaId(a.user.id, isFounderIdentity(c.env, a))]);
    const mentions = Array.from(new Set((text.match(/@[\w\u0600-\u06FF._-]{2,}/g) ?? []).slice(0, 5)));
    const comment: FeedComment = {
      id: uid('fc_'),
      parentId: typeof b.parentId === 'string' && b.parentId ? b.parentId : null,
      authorId: a.user.id,
      authorSafqaId,
      authorName: a.user.name,
      authorTier: tier.level,
      authorVerification: badge,
      text,
      mentions,
      createdAt: nowIso(),
    };

    const posts = parseJ<FeedPost[]>(await c.env.KV.get(KV_FEED).catch(() => null), []);
    const idx = posts.findIndex((p) => p.id === postId);
    if (idx < 0) fail(404, 'post_not_found', 'المنشور غير موجود');
    posts[idx] = { ...posts[idx], comments: [...posts[idx].comments, comment].slice(-80) };
    await c.env.KV.put(KV_FEED, JSON.stringify(posts), { expirationTtl: 30 * 24 * 3600 });
    await addPoints(c.env, a.user.id, { points: 5 });
    return { ok: true, comment };
  });

  // ---- 4. «محادثات صفقة المطورة» (Upgraded Hunter Chats) ----
  on('GET', '/api/v6/community/chat/:roomId/messages', async (c) => {
    const roomId = decodeURIComponent(c.p[0] ?? 'lobby');
    const msgs = parseJ<ChatV2Message[]>(await c.env.KV.get(KV_CHAT(roomId)).catch(() => null), []);
    return { roomId, items: msgs };
  });

  on('POST', '/api/v6/community/chat/:roomId/messages', async (c) => {
    const a = await need(c);
    const roomId = decodeURIComponent(c.p[0] ?? 'lobby');
    const b = await body(c, 8192);
    const text = str(b.text, 800);
    if (!text) fail(400, 'text_required', 'اكتب رسالة الأول');

    const deal = sanitizeDealEmbed(b.deal);
    const g = await inspectCommunityAction({
      env: c.env,
      userId: a.user.id,
      userName: a.user.name,
      isAdmin: a.admin || isFounderIdentity(c.env, a),
      actionKind: 'chat_message',
      text,
      extraUrls: deal?.url ? [deal.url] : [],
      dealPrice: deal?.price ?? null,
      dealWasPrice: deal?.wasPrice ?? null,
    });
    if (!g.allowed) return guardErrorResponse(g);

    const [tier, badge] = await Promise.all([getTierFor(c.env, a), getPrimaryBadgeFor(c.env, a)]);
    const existing = parseJ<ChatV2Message[]>(await c.env.KV.get(KV_CHAT(roomId)).catch(() => null), []);
    let replyTo: QuoteRef | null = null;
    if (typeof b.replyToId === 'string' && b.replyToId) {
      const target = existing.find((m) => m.id === b.replyToId);
      if (target) replyTo = { id: target.id, authorName: target.authorName, excerpt: target.text.slice(0, 90) };
    }

    const msg: ChatV2Message = {
      id: uid('chm_'),
      roomId,
      authorId: a.user.id,
      authorName: a.user.name,
      authorTier: tier.level,
      authorVerification: badge,
      text,
      replyTo,
      deal,
      reactions: {},
      status: 'delivered',
      createdAt: nowIso(),
    };
    await c.env.KV.put(KV_CHAT(roomId), JSON.stringify([...existing, msg].slice(-120)), { expirationTtl: 14 * 24 * 3600 });
    await addPoints(c.env, a.user.id, { points: 3 });
    return { ok: true, message: msg };
  });

  on('POST', '/api/v6/community/chat/:roomId/react', async (c) => {
    const a = await need(c);
    const roomId = decodeURIComponent(c.p[0] ?? 'lobby');
    const b = await body(c, 1024);
    const messageId = str(b.messageId, 80);
    const emoji = str(b.emoji, 8);
    if (!MSG_EMOJIS.includes(emoji)) fail(400, 'invalid_emoji', 'تفاعل غير مدعوم');

    const msgs = parseJ<ChatV2Message[]>(await c.env.KV.get(KV_CHAT(roomId)).catch(() => null), []);
    const idx = msgs.findIndex((m) => m.id === messageId);
    if (idx < 0) fail(404, 'message_not_found', 'الرسالة غير موجودة');
    msgs[idx] = { ...msgs[idx], reactions: toggleEmoji(msgs[idx].reactions, emoji, a.user.id) };
    await c.env.KV.put(KV_CHAT(roomId), JSON.stringify(msgs), { expirationTtl: 14 * 24 * 3600 });
    return { ok: true, reactions: msgs[idx].reactions };
  });

  on('POST', '/api/v6/community/report', async (c) => {
    const a = await need(c);
    const b = await body(c, 4096);
    const targetId = str(b.targetId, 80);
    const reason = str(b.reason, 300);
    if (!targetId || !reason) fail(400, 'report_invalid', 'حدد المحتوى وسبب البلاغ');

    const g = await inspectCommunityAction({
      env: c.env,
      userId: a.user.id,
      userName: a.user.name,
      isAdmin: a.admin || isFounderIdentity(c.env, a),
      actionKind: 'report',
      text: reason,
    });
    if (!g.allowed) return guardErrorResponse(g);

    const reports = parseJ<any[]>(await c.env.KV.get(KV_REPORTS).catch(() => null), []);
    const entry = {
      id: uid('rep_'),
      reporterId: a.user.id,
      targetId,
      targetType: str(b.targetType, 30) || 'message',
      reason,
      createdAt: nowIso(),
    };
    await c.env.KV.put(KV_REPORTS, JSON.stringify([entry, ...reports].slice(0, 100)), { expirationTtl: 30 * 24 * 3600 });
    return { ok: true, reportId: entry.id };
  });

  on('POST', '/api/v6/community/block', async (c) => {
    const a = await need(c);
    const b = await body(c, 1024);
    const targetUserId = str(b.userId, 80);
    if (!targetUserId) fail(400, 'user_required', 'حدد المستخدم');
    const prefs = await readPrefs(c.env, a.user.id);
    const block = b.block !== false;
    prefs.blockedUsers = block
      ? Array.from(new Set([...prefs.blockedUsers, targetUserId]))
      : prefs.blockedUsers.filter((u) => u !== targetUserId);
    await c.env.KV.put(KV_PREFS(a.user.id), JSON.stringify(prefs), { expirationTtl: 90 * 24 * 3600 });
    return { ok: true, blockedUsers: prefs.blockedUsers };
  });

  // ---- 5. Guard / Hub Queue (Admin-only, KV-only) ----
  on('GET', '/api/v6/community/guard/queue', async (c) => {
    await needAdmin(c);
    const [banRecommendations, recentEvents] = await Promise.all([
      listBanRecommendations(c.env),
      listRecentGuardEvents(c.env),
    ]);
    return { banRecommendations, recentEvents };
  });

  // ---- 6. Verification Center («مركز التوثيق» — Exclusive Founder + 5 Types, Zero-D1 KV) ----
  on('GET', '/api/v6/community/verification/catalog', async () => ({
    items: VERIFICATION_CATALOG,
  }));

  on('GET', '/api/v6/community/verification/me', async (c) => {
    const a = await need(c);
    const summary = await getVerificationBundle(c.env, a);
    return { ...summary, catalog: VERIFICATION_CATALOG };
  });

  on('POST', '/api/v6/community/verification/apply', async (c) => {
    const a = await need(c);
    const b = await body(c, 4096);
    const type = str(b.type, 40) as VerificationType;
    const item = VERIFICATION_CATALOG.find((x) => x.type === type);
    if (!item) fail(400, 'invalid_verification_type', 'نوع التوثيق غير معروف');

    if (type === 'founder') {
      if (isFounderIdentity(c.env, a)) {
        const summary = await getVerificationBundle(c.env, a);
        return { ok: true, status: 'granted', type: 'founder', summary };
      }
      const g = await inspectCommunityAction({
        env: c.env,
        userId: a.user.id,
        userName: a.user.name,
        isAdmin: false,
        actionKind: 'report',
        text: 'توثيق المؤسس — محاولة طلب شارة المؤسس الحصرية لصاحب الموقع',
      });
      return guardErrorResponse(
        g.allowed
          ? {
              allowed: false,
              enforcement: 'feature_lock',
              status: 403,
              violation: {
                ruleId: 'CG-08',
                ruleNameAr: 'حظر انتحال صفة إدارة أو مؤسس صفقة',
                severity: 'high',
                reasonAr: 'توثيق المؤسس حصري لصاحب موقع صفقة فقط وممنوع محاولة طلبه أو انتحاله.',
              },
            }
          : g,
      );
    }

    const tier = await getTierFor(c.env, a);
    const metrics = {
      totalPoints: tier.totalPoints,
      tierLevel: tier.level,
      verifiedPosts: tier.stats.verifiedPosts,
      helpfulVotes: tier.stats.helpfulVotes,
      storiesCount: tier.stats.storiesCount,
      pollsCount: tier.stats.pollsCount,
      hasActiveRestriction: Boolean(tier.restriction),
    };

    if (item.mode === 'auto_earnable') {
      const checks = evaluateVerificationChecks(type, metrics, false);
      const unmet = checks.filter((ck) => !ck.met);
      if (unmet.length > 0) {
        return json(
          {
            ok: false,
            error: {
              code: 'conditions_not_met',
              message: `لم تستوفِ شروط «${item.nameAr}» بعد: ${unmet.map((u) => u.labelAr).join(' · ')}`,
            },
            checks,
          },
          400,
        );
      }
      await grantUserVerification(c.env, a.user.id, type);
      const summary = await getVerificationBundle(c.env, a);
      return { ok: true, status: 'granted', type, summary };
    }

    if (tier.restriction) {
      fail(403, 'restriction_active', 'لا يمكن التقديم للتوثيق اليدوي أثناء وجود تقييد نشط من حارس القوانين.');
    }
    const note = str(b.note, 300) || `طلب توثيق ${item.nameAr}`;
    const app = await enqueueVerificationApplication(c.env, {
      userId: a.user.id,
      userName: a.user.name,
      type,
      note,
    });
    return { ok: true, status: 'pending_hub_approval', application: app };
  });

  on('POST', '/api/v6/community/verification/grant', async (c) => {
    await needAdmin(c);
    const b = await body(c, 2048);
    const targetUserId = str(b.userId, 80);
    const type = str(b.type, 40) as VerificationType;
    if (!targetUserId || !VERIFICATION_CATALOG.some((x) => x.type === type) || type === 'founder') {
      fail(400, 'invalid_grant', 'حدد المستخدم ونوع توثيق صالح (توثيق المؤسس حصري للمالك فقط).');
    }
    const rec = await grantUserVerification(c.env, targetUserId, type);
    return { ok: true, record: rec };
  });

  on('GET', '/api/v6/community/verification/applications', async (c) => {
    await needAdmin(c);
    return { items: await listVerificationApplications(c.env) };
  });

  // ---- Founder / Guardian Pinning Perks ----
  on('POST', '/api/v6/community/channels/:slug/pin', async (c) => {
    const a = await need(c);
    const slug = decodeURIComponent(c.p[0] ?? '');
    const founder = isFounderIdentity(c.env, a);
    const rec = await readUserVerifications(c.env, a.user.id);
    if (!founder && !rec.types.includes('community_guardian')) {
      fail(403, 'pin_forbidden', 'تثبيت الرسائل متاح لمؤسس صفقة أو حراس المجتمع الموثقين فقط.');
    }
    const b = await body(c, 1024);
    const messageId = str(b.messageId, 80);
    const msgs = parseJ<ChannelMessage[]>(await c.env.KV.get(KV_CH_MSGS(slug)).catch(() => null), []);
    const idx = msgs.findIndex((m) => m.id === messageId);
    if (idx < 0) fail(404, 'message_not_found', 'الرسالة غير موجودة');
    msgs[idx] = { ...msgs[idx], pinned: b.pinned !== false };
    await c.env.KV.put(KV_CH_MSGS(slug), JSON.stringify(msgs), { expirationTtl: 14 * 24 * 3600 });
    return { ok: true, message: msgs[idx] };
  });

  on('POST', '/api/v6/community/feed/:id/pin', async (c) => {
    const a = await need(c);
    if (!isFounderIdentity(c.env, a)) {
      fail(403, 'founder_only', 'تثبيت الإعلانات الرسمية في الفيد حصري لمؤسس صفقة.');
    }
    const postId = decodeURIComponent(c.p[0] ?? '');
    const b = await body(c, 1024);
    const posts = parseJ<FeedPost[]>(await c.env.KV.get(KV_FEED).catch(() => null), []);
    const idx = posts.findIndex((p) => p.id === postId);
    if (idx < 0) fail(404, 'post_not_found', 'المنشور غير موجود');
    posts[idx] = { ...posts[idx], pinned: b.pinned !== false };
    await c.env.KV.put(KV_FEED, JSON.stringify(posts), { expirationTtl: 30 * 24 * 3600 });
    return { ok: true, post: posts[idx] };
  });

  // ---- 7. Unified Governance Core: SFQ-ID + Sealed Complaints + Unified Passport ----
  on('POST', '/api/v6/community/complaints', async (c) => {
    const a = await need(c);
    const b = await body(c, 8192);
    const targetSafqaId = str(b.targetSafqaId, 32).toUpperCase();
    const targetUserId = typeof b.targetUserId === 'string' ? str(b.targetUserId, 80) : null;
    const resolvedTargetSafqaId =
      targetSafqaId || (targetUserId ? await deriveSafqaId(targetUserId, false) : '');
    if (!resolvedTargetSafqaId) fail(400, 'target_required', 'حدد معرّف المستخدم (SFQ-ID) المُبلّغ عنه');

    const reason = str(b.reason, 300);
    const evidenceText = str(b.evidenceText, 800) || reason;
    if (!reason) fail(400, 'reason_required', 'اكتب سبب الشكوى أو البلاغ');

    const validTypes: ComplaintTargetType[] = ['post', 'story', 'channel_message', 'chat_message', 'user', 'appeal'];
    const targetType: ComplaintTargetType = validTypes.includes(b.targetType) ? b.targetType : 'user';
    const validCats: ComplaintCategory[] = ['scam', 'abuse', 'fake_price', 'spam', 'impersonation', 'game_cheat', 'reward_farming', 'mission_sabotage', 'appeal'];
    const category: ComplaintCategory = validCats.includes(b.category) ? b.category : 'spam';

    const founder = isFounderIdentity(c.env, a);
    const reporterSafqaId = await deriveSafqaId(a.user.id, founder);
    const res = await fileSealedComplaint({
      env: c.env,
      reporterId: a.user.id,
      reporterSafqaId,
      reporterName: a.user.name,
      reporterIsFounder: founder,
      targetUserId,
      targetSafqaId: resolvedTargetSafqaId,
      targetType,
      targetId: typeof b.targetId === 'string' ? str(b.targetId, 80) : null,
      category,
      reason,
      evidenceText,
    });
    if (!res.ok) {
      return json(
        { ok: false, error: { code: 'complaint_error', message: res.messageAr } },
        res.status,
        res.retryAfterSec ? { 'retry-after': String(res.retryAfterSec) } : {},
      );
    }
    return { ok: true, ticket: res.ticket };
  });

  on('GET', '/api/v6/community/complaints/mine', async (c) => {
    const a = await need(c);
    return { items: await listUserComplaints(c.env, a.user.id) };
  });

  on('GET', '/api/v6/community/governance/me', async (c) => {
    const a = await need(c);
    const founder = isFounderIdentity(c.env, a);
    const [safqaId, tier, verification, strikes, myComplaints] = await Promise.all([
      deriveSafqaId(a.user.id, founder),
      getTierFor(c.env, a),
      getVerificationBundle(c.env, a),
      getUserStrikesCount(c.env, a.user.id),
      listUserComplaints(c.env, a.user.id),
    ]);
    const trustScore = computeTrustScore({
      isFounder: founder,
      verifications: verification.activeTypes,
      helpfulVotes: tier.stats.helpfulVotes,
      verifiedPosts: tier.stats.verifiedPosts,
      strikes,
      restriction: tier.restriction,
    });
    return {
      safqaId,
      trustScore,
      standing: tier.restriction ? 'restricted' : strikes >= 2 ? 'warned' : 'good',
      strikes,
      restriction: tier.restriction,
      tier,
      verification,
      complaintsSummary: {
        total: myComplaints.length,
        actionTaken: myComplaints.filter((x) => x.status === 'action_taken').length,
        underReview: myComplaints.filter((x) => x.status === 'under_review').length,
        resolved: myComplaints.filter((x) => x.status === 'resolved').length,
      },
      recentComplaints: myComplaints.slice(0, 15),
    };
  });


  const requireHubOrFounder = async (
    c: Parameters<typeof need>[0],
    allowGuardian = false,
  ): Promise<{ actorId: string; email: string; isAdmin: boolean; isFounder: boolean }> => {
    try {
      const adminEmail = await needAdmin(c);
      return { actorId: 'hub_admin', email: adminEmail || 'owner@safqa.app', isAdmin: true, isFounder: true };
    } catch {
      const a = await need(c);
      const founder = isFounderIdentity(c.env, a);
      if (founder) return { actorId: a.user.id, email: a.user.email || 'founder@safqa.app', isAdmin: true, isFounder: true };
      if (allowGuardian) {
        const rec = await readUserVerifications(c.env, a.user.id);
        if (rec.types.includes('community_guardian')) {
          return { actorId: a.user.id, email: a.user.email || a.user.id, isAdmin: false, isFounder: false };
        }
      }
      fail(403, 'hub_or_founder_only', 'هذا الإجراء متاح لمؤسس صفقة أو لوحة القيادة Hub فقط.');
    }
  };

  on('GET', '/api/v6/community/governance/hub', async (c) => {
    await requireHubOrFounder(c);
    const [complaints, banRecommendations, verificationApplications, recentGuardEvents, inspections, proposals] = await Promise.all([
      listComplaints(c.env),
      listBanRecommendations(c.env),
      listVerificationApplications(c.env),
      listRecentGuardEvents(c.env),
      listInspectionReports(c.env),
      listProposals(c.env),
    ]);
    return { complaints, banRecommendations, verificationApplications, recentGuardEvents, inspections, proposals };
  });

  on('POST', '/api/v6/community/verification/applications/:id/decision', async (c) => {
    await requireHubOrFounder(c);
    const appId = decodeURIComponent(c.p[0] ?? '');
    const b = await body(c, 1024);
    const approve = b.approve === true;
    const res = await resolveVerificationApplication(c.env, appId, approve);
    if (!res.ok) fail(404, 'application_not_found', 'طلب التوثيق غير موجود أو غير صالح');
    if (res.application) {
      await pushUserNotification(c.env, res.application.userId, {
        category: 'rewards',
        titleAr: approve ? '✅ تمت الموافقة على توثيقك في صفقة' : 'ℹ️ تحديث حول طلب التوثيق',
        bodyAr: approve
          ? `مبروك! تم اعتماد شارة التوثيق (${res.application.type}) لحسابك من لوحة قيادة صفقة.`
          : `لم يتم قبول طلب التوثيق (${res.application.type}) حالياً. يمكنك استكمال الشروط وإعادة التقديم لاحقاً.`,
        link: '/community',
      });
    }
    return res;
  });

  on('POST', '/api/v6/community/complaints/:id/resolve', async (c) => {
    const who = await requireHubOrFounder(c);
    const adminEmail = who.email;
    const ticketId = decodeURIComponent(c.p[0] ?? '');
    const b = await body(c, 2048);
    const status =
      b.status === 'dismissed' || b.status === 'action_taken' || b.status === 'resolved' ? b.status : 'resolved';
    const note = str(b.resolutionNoteAr, 300) || undefined;
    const updated = await resolveComplaintTicket({
      env: c.env,
      ticketId,
      resolverEmail: adminEmail,
      status,
      resolutionNoteAr: note,
    });
    if (!updated) fail(404, 'ticket_not_found', 'تذكرة الشكوى غير موجودة');
    return { ok: true, ticket: updated };
  });

  // ---- 8. Multi-Complaint Target Lookup & Live Surprise Inspection System ----
  on('GET', '/api/v6/community/complaints/target/:safqaId', async (c) => {
    await requireHubOrFounder(c, true);
    const targetSafqaId = decodeURIComponent(c.p[0] ?? '').toUpperCase();
    return getTargetComplaintSummary(c.env, targetSafqaId);
  });

  on('POST', '/api/v6/community/inspect/sweep', async (c) => {
    const who = await requireHubOrFounder(c, true);
    const b = await body(c, 2048);
    const validTargets = ['user', 'channel', 'feed', 'stories'] as const;
    const targetType = validTargets.includes(b.targetType) ? b.targetType : 'feed';
    const targetId = str(b.targetId, 80) || (targetType === 'channel' ? 'flash' : 'all');
    const inspectorSafqaId = await deriveSafqaId(who.actorId, who.isFounder);
    const channels = await loadAllChannels(c.env);
    const report = await runSurpriseInspectionSweep({
      env: c.env,
      inspectorId: who.actorId,
      inspectorSafqaId,
      targetType,
      targetId,
      channelSlugs: channels.map((ch) => ch.slug),
    });
    return { ok: true, report };
  });

  on('GET', '/api/v6/community/inspect/reports', async (c) => {
    await requireHubOrFounder(c, true);
    return { items: await listInspectionReports(c.env) };
  });

  // ---- 9. Rewards Catalog, Cooperative Missions & Co-Development Lab ----
  on('GET', '/api/v6/community/rewards/catalog', async () => ({ items: REWARDS_CATALOG }));

  on('GET', '/api/v6/community/rewards/me', async (c) => {
    const a = await need(c);
    const ledger = await readRewardLedger(c.env, a.user.id);
    return { ledger, catalog: REWARDS_CATALOG };
  });

  on('POST', '/api/v6/community/rewards/checkin', async (c) => {
    const a = await need(c);
    const founder = isFounderIdentity(c.env, a);
    const [tier, verif, strikes] = await Promise.all([
      getTierFor(c.env, a),
      getVerificationBundle(c.env, a),
      getUserStrikesCount(c.env, a.user.id),
    ]);
    const trustScore = computeTrustScore({
      isFounder: founder,
      verifications: verif.activeTypes,
      helpfulVotes: tier.stats.helpfulVotes,
      verifiedPosts: tier.stats.verifiedPosts,
      strikes,
      restriction: tier.restriction,
    });
    const res = await awardCommunityPoints({
      env: c.env,
      userId: a.user.id,
      trigger: 'daily_clean_checkin',
      trustScore,
      verifications: verif.activeTypes,
      context: { targetId: new Date().toISOString().slice(0, 10) },
      bypassAntiFarm: founder,
    });
    if (!res.ok) return json({ ok: false, error: { code: 'anti_farming', message: res.messageAr }, ...res }, 429);
    return res;
  });

  on('POST', '/api/v6/community/rewards/claim', async (c) => {
    const a = await need(c);
    const b = await body(c, 1024);
    const rewardId = str(b.rewardId, 60);
    const res = await claimRewardItem({
      env: c.env,
      userId: a.user.id,
      rewardId,
      isFounder: isFounderIdentity(c.env, a),
    });
    if (!res.ok) return json({ ok: false, error: { code: 'claim_failed', message: res.messageAr } }, res.status);
    return res;
  });

  on('GET', '/api/v6/community/missions', async (c) => ({ items: await listMissions(c.env) }));

  on('POST', '/api/v6/community/missions/:id/contribute', async (c) => {
    const a = await need(c);
    const missionId = decodeURIComponent(c.p[0] ?? '');
    const b = await body(c, 1024).catch(() => ({} as Record<string, any>));
    const res = await contributeToMission({
      env: c.env,
      missionId,
      userId: a.user.id,
      amount: typeof b.amount === 'number' ? b.amount : 1,
    });
    if (!res.ok) return json({ ok: false, error: { code: 'mission_error', message: res.messageAr } }, res.status);
    return res;
  });

  on('GET', '/api/v6/community/proposals', async (c) => ({ items: await listProposals(c.env) }));

  on('POST', '/api/v6/community/proposals', async (c) => {
    const a = await need(c);
    const b = await body(c, 4096);
    const title = str(b.title, 120);
    const description = str(b.description, 600);
    if (!title || !description) fail(400, 'proposal_invalid', 'اكتب عنوان ووصف المقترح التطويري');

    const g = await inspectCommunityAction({
      env: c.env,
      userId: a.user.id,
      userName: a.user.name,
      isAdmin: a.admin || isFounderIdentity(c.env, a),
      actionKind: 'feed_post',
      text: `${title} ${description}`,
    });
    if (!g.allowed) return guardErrorResponse(g);

    const founder = isFounderIdentity(c.env, a);
    const safqaId = await deriveSafqaId(a.user.id, founder);
    const validCats: CoDevProposal['category'][] = ['feature', 'store', 'rule', 'ux'];
    const category: CoDevProposal['category'] = validCats.includes(b.category) ? b.category : 'feature';
    const proposal = await createProposal({
      env: c.env,
      authorId: a.user.id,
      authorSafqaId: safqaId,
      authorName: a.user.name,
      category,
      title,
      description,
    });
    await awardCommunityPoints({
      env: c.env,
      userId: a.user.id,
      trigger: 'proposal_submitted',
      trustScore: 80,
      verifications: founder ? ['founder'] : [],
      context: { targetId: proposal.id },
      bypassAntiFarm: founder,
    });
    return { ok: true, proposal };
  });

  on('POST', '/api/v6/community/proposals/:id/vote', async (c) => {
    const a = await need(c);
    const id = decodeURIComponent(c.p[0] ?? '');
    const proposal = await toggleProposalVote(c.env, id, a.user.id);
    if (!proposal) fail(404, 'proposal_not_found', 'المقترح غير موجود');
    return { ok: true, proposal };
  });

  on('POST', '/api/v6/community/proposals/:id/status', async (c) => {
    await requireHubOrFounder(c);
    const id = decodeURIComponent(c.p[0] ?? '');
    const b = await body(c, 1024);
    const valid: CoDevProposal['status'][] = ['open', 'planned', 'shipped', 'declined'];
    const status: CoDevProposal['status'] = valid.includes(b.status) ? b.status : 'planned';
    const res = await updateProposalStatus({ env: c.env, proposalId: id, status });
    if (!res) fail(404, 'proposal_not_found', 'المقترح غير موجود');
    return { ok: true, ...res };
  });

  // ---- 10. Next-Gen Instant Notifications Center (Personal + Broadcasts + User Controls) ----
  on('GET', '/api/v6/community/notifications', async (c) => {
    const a = await need(c);
    return listMergedNotifications(c.env, a.user.id);
  });

  on('POST', '/api/v6/community/notifications/read', async (c) => {
    const a = await need(c);
    const b = await body(c, 1024).catch(() => ({} as Record<string, any>));
    const id = typeof b.id === 'string' && b.id ? b.id : 'all';
    const res = await markNotificationsRead(c.env, a.user.id, id);
    return { ok: true, ...res };
  });

  on('GET', '/api/v6/community/notifications/preferences', async (c) => {
    const a = await need(c);
    return { preferences: await readNotificationPrefs(c.env, a.user.id) };
  });

  on('POST', '/api/v6/community/notifications/preferences', async (c) => {
    const a = await need(c);
    const b = await body(c, 2048);
    const preferences = await saveNotificationPrefs(c.env, a.user.id, b);
    return { ok: true, preferences };
  });

  on('POST', '/api/v6/community/notifications/broadcast', async (c) => {
    await requireHubOrFounder(c);
    const b = await body(c, 4096);
    const titleAr = str(b.titleAr, 120);
    const bodyAr = str(b.bodyAr, 500);
    if (!titleAr || !bodyAr) fail(400, 'broadcast_invalid', 'اكتب عنوان ونص الإشعار الجماعي');
    const valid: NotificationCategory[] = ['deals', 'rewards', 'reports', 'social', 'announcements'];
    const category: NotificationCategory = valid.includes(b.category) ? b.category : 'announcements';
    const notification = await pushBroadcastNotification(c.env, {
      category,
      titleAr,
      bodyAr,
      link: typeof b.link === 'string' ? b.link.slice(0, 200) : null,
      fromFounder: true,
      critical: Boolean(b.critical),
    });
    return { ok: true, notification };
  });
}
