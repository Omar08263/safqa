
export interface RewardCatalogItem {
  id: string;
  nameAr: string;
  descAr: string;
  costPoints: number;
  category: string;
  emoji: string;
}

export interface UserRewardLedger {
  userId: string;
  points: number;
  cleanStreakDays: number;
  claimedRewards: string[];
  clawbackTotal: number;
  recentEvents: { id: string; trigger: string; delta: number; multiplier: number; at: string }[];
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
}

export interface CoDevProposal {
  id: string;
  authorSafqaId: string;
  authorName: string;
  category: 'feature' | 'store' | 'rule' | 'ux';
  title: string;
  description: string;
  votes: string[];
  status: 'open' | 'planned' | 'shipped' | 'declined';
  createdAt: string;
}

export type NotificationCategory = 'deals' | 'rewards' | 'reports' | 'social' | 'announcements';

export interface NotificationItem {
  id: string;
  category: NotificationCategory;
  titleAr: string;
  bodyAr: string;
  link?: string | null;
  fromFounder?: boolean;
  broadcast?: boolean;
  critical?: boolean;
  read?: boolean;
  createdAt: string;
}

export interface NotificationPreferences {
  deals: boolean;
  rewards: boolean;
  reports: boolean;
  social: boolean;
  announcements: boolean;
  quietHours: boolean;
}


export type ComplaintTargetType = 'post' | 'story' | 'channel_message' | 'chat_message' | 'user' | 'appeal';
export type ComplaintCategory = 'scam' | 'abuse' | 'fake_price' | 'spam' | 'impersonation' | 'game_cheat' | 'appeal';

export interface ComplaintTicket {
  id: string;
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
  evidenceHash: string;
  status: 'action_taken' | 'under_review' | 'resolved' | 'dismissed';
  corroborationCount: number;
  enforcementSummaryAr?: string | null;
  resolutionNoteAr?: string | null;
  createdAt: string;
}

export interface GovernancePassport {
  safqaId: string;
  trustScore: number;
  standing: 'good' | 'warned' | 'restricted';
  strikes: number;
  restriction: UserRestriction | null;
  tier: HunterTierState;
  verification: VerificationSummary;
  complaintsSummary: { total: number; actionTaken: number; underReview: number; resolved: number };
  recentComplaints: ComplaintTicket[];
}

export interface ComplaintDraft {
  targetSafqaId: string;
  targetUserId?: string | null;
  targetType: ComplaintTargetType;
  targetId?: string | null;
  evidenceText?: string;
}


export type VerificationType =
  | 'founder'
  | 'gold_hunter'
  | 'price_analyst'
  | 'official_store'
  | 'community_guardian'
  | 'early_pioneer';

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

export interface VerificationSummary {
  activeTypes: VerificationType[];
  primary: VerificationType | null;
  isFounder: boolean;
  statuses: {
    type: VerificationType;
    earned: boolean;
    pending: boolean;
    eligible: boolean;
    progressPct: number;
    checks: { key: string; labelAr: string; current: number | boolean; target: number | boolean; met: boolean }[];
  }[];
}

// Typed client for Safqa Community v2 (/api/v6/community/*)
// 100% Safqa-native, KV-backed on Edge, with graceful fallback to real catalog deals if offline.
import { edge, EdgeError } from './edge';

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

export interface ChannelItem {
  slug: string;
  nameAr: string;
  nameEn: string;
  emoji: string;
  descriptionAr: string;
  accent: string;
  temporary?: boolean;
  createdBy?: string;
  expiresAt?: string;
  followed?: boolean;
  muted?: boolean;
  pinnedDeal?: DealEmbed | null;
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
  priceCheck: { accurate: string[]; changed: string[] };
  reactions: Record<string, string[]>;
  comments: FeedComment[];
  createdAt: string;
  bookmarked?: boolean;
  collection?: string | null;
}

export interface UserRestriction {
  userId: string;
  kind: 'feature_lock' | 'temp_suspend';
  lockedFeatures: string[];
  ruleId: string;
  reasonAr: string;
  until: string;
  createdAt: string;
  banRecommended?: boolean;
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
  stats: {
    points: number;
    verifiedPosts: number;
    helpfulVotes: number;
    storiesCount: number;
    pollsCount: number;
  };
  unlockedAbilities: AbilityKey[];
  lockedByTier: AbilityKey[];
  lockedByGuard: AbilityKey[];
  restriction: UserRestriction | null;
}

export interface TierLadderItem {
  level: 1 | 2 | 3 | 4;
  nameAr: string;
  nameEn: string;
  badge: string;
  minPoints: number;
  abilities: AbilityKey[];
}

export interface GuardAlertPayload {
  enforcement: 'warn' | 'cooldown' | 'feature_lock' | 'temp_suspend' | 'ban_recommendation' | 'error';
  ruleId?: string;
  messageAr: string;
  retryAfterSec?: number;
  until?: string;
}

export interface CommunityOverview {
  stories: DealStory[];
  channels: ChannelItem[];
  liveDeals: DealEmbed[];
  tier: HunterTierState | null;
  tierLadder: TierLadderItem[];
  verification?: VerificationSummary | null;
  safqaId?: string | null;
  verificationCatalog?: VerificationCatalogItem[];
}

export const ABILITY_LABELS: Record<AbilityKey, { ar: string; en: string }> = {
  browse_channels: { ar: 'تصفح قنوات وغرف الصفقات', en: 'Browse deal channels & rooms' },
  vote_polls: { ar: 'التصويت في استطلاعات «تسوى ولا لأ؟»', en: 'Vote in live polls' },
  react: { ar: 'التفاعل بالرموز على الصفقات والستوري', en: 'React to deals & stories' },
  comment: { ar: 'التعليق والردود المتداخلة', en: 'Nested comments & @mentions' },
  post_feed: { ar: 'النشر في «فيد المجتمع» البصري', en: 'Post to Visual Deal Feed' },
  save_collections: { ar: 'حفظ الصفقات في مجموعات «محفوظاتي»', en: 'Save to collections' },
  create_story: { ar: 'نشر «ستوري الصفقات» (24 ساعة)', en: 'Create 24h Deal Stories' },
  create_poll: { ar: 'إنشاء استطلاعات «تسوى ولا لأ؟»', en: 'Create live polls' },
  create_room: { ar: 'فتح غرف صفقات مؤقتة (24 ساعة)', en: 'Open temporary deal rooms' },
  flash_priority: { ar: 'إطار بروفايل مميز + أولوية الفلاش', en: 'Leader frame & flash priority' },
};

export const DEFAULT_LADDER: TierLadderItem[] = [
  { level: 1, nameAr: 'صائد جديد', nameEn: 'New Hunter', badge: '🧭', minPoints: 0, abilities: ['browse_channels', 'vote_polls', 'react', 'comment'] },
  { level: 2, nameAr: 'صائد نشط', nameEn: 'Active Hunter', badge: '🔥', minPoints: 100, abilities: ['post_feed', 'save_collections'] },
  { level: 3, nameAr: 'صائد موثق', nameEn: 'Verified Hunter', badge: '✅', minPoints: 300, abilities: ['create_story', 'create_poll'] },
  { level: 4, nameAr: 'قائد مجتمع', nameEn: 'Community Leader', badge: '👑', minPoints: 700, abilities: ['create_room', 'flash_priority'] },
];

export const DEFAULT_CHANNELS_CLIENT: ChannelItem[] = [
  { slug: 'flash', nameAr: 'صفقات الفلاش', nameEn: 'Flash Drops', emoji: '⚡', descriptionAr: 'أقوى نزولات الأسعار اللحظية من رادار صفقة.', accent: '#f59e0b', followed: true },
  { slug: 'electronics', nameAr: 'إلكترونيات', nameEn: 'Electronics', emoji: '💻', descriptionAr: 'لاب توب، شاشات، سماعات، وأجهزة ألعاب.', accent: '#38bdf8' },
  { slug: 'mobiles', nameAr: 'موبايلات', nameEn: 'Mobiles', emoji: '📱', descriptionAr: 'هواتف ذكية، تابلت، وساعات ذكية.', accent: '#818cf8' },
  { slug: 'supermarket', nameAr: 'سوبرماركت', nameEn: 'Supermarket', emoji: '🛒', descriptionAr: 'مقاضي البيت، القهوة، وعروض البقالة.', accent: '#34d399' },
  { slug: 'perfumes', nameAr: 'عطور', nameEn: 'Perfumes', emoji: '✨', descriptionAr: 'عطور أصلية وعروض العناية الشخصية.', accent: '#f472b6' },
  { slug: 'fashion', nameAr: 'أزياء', nameEn: 'Fashion', emoji: '👟', descriptionAr: 'ملابس، أحذية رياضية، وخصومات البراندات.', accent: '#fb7185' },
  { slug: 'amazon-noon', nameAr: 'أمازون ونون', nameEn: 'Amazon & Noon', emoji: '📦', descriptionAr: 'أقوى صفقات أمازون مصر ونون الموثقة.', accent: '#fbbf24', followed: true },
];

export function extractGuardAlert(err: unknown): GuardAlertPayload {
  if (err instanceof EdgeError) {
    const data = err.data as { guard?: any; error?: { message?: string } } | undefined;
    const g = data?.guard;
    if (g) {
      return {
        enforcement: g.enforcement ?? 'warn',
        ruleId: g.violation?.ruleId ?? g.warning?.ruleId ?? g.restriction?.ruleId,
        messageAr:
          g.warning?.messageAr ??
          g.violation?.reasonAr ??
          g.restriction?.reasonAr ??
          err.message,
        retryAfterSec: g.retryAfterSec,
        until: g.restriction?.until,
      };
    }
    return { enforcement: 'error', messageAr: err.message || 'حصل خطأ مؤقت، حاول تاني.' };
  }
  return { enforcement: 'error', messageAr: err instanceof Error ? err.message : 'حصل خطأ غير متوقع' };
}

export function tierBadgeOf(level: number): string {
  if (level >= 4) return '👑';
  if (level === 3) return '✅';
  if (level === 2) return '🔥';
  return '🧭';
}

// ---------- API Calls ----------

export const c2Api = {
  overview: () => edge<CommunityOverview>('/api/v6/community/overview'),
  stories: () => edge<{ items: DealStory[] }>('/api/v6/community/stories'),
  createStory: (body: { caption: string; accent?: string; image?: string | null; deal?: DealEmbed | null }) =>
    edge<{ ok: true; story: DealStory }>('/api/v6/community/stories', { method: 'POST', body }),
  reactStory: (storyId: string, emoji: string) =>
    edge<{ ok: true; reactions: Record<string, string[]> }>(`/api/v6/community/stories/${encodeURIComponent(storyId)}/react`, {
      method: 'POST',
      body: { emoji },
    }),

  channels: () => edge<{ items: ChannelItem[] }>('/api/v6/community/channels'),
  createRoom: (body: { nameAr: string; descriptionAr?: string; emoji?: string }) =>
    edge<{ ok: true; room: ChannelItem }>('/api/v6/community/channels/rooms', { method: 'POST', body }),
  channelMessages: (slug: string) =>
    edge<{ channel: ChannelItem; pinnedDeal: DealEmbed | null; messages: ChannelMessage[]; polls: ChannelPoll[] }>(
      `/api/v6/community/channels/${encodeURIComponent(slug)}/messages`,
    ),
  postChannelMessage: (slug: string, body: { text: string; replyToId?: string; deal?: DealEmbed | null }) =>
    edge<{ ok: true; message: ChannelMessage }>(`/api/v6/community/channels/${encodeURIComponent(slug)}/messages`, {
      method: 'POST',
      body,
    }),
  createPoll: (slug: string, body: { question: string; options?: string[]; deal?: DealEmbed | null }) =>
    edge<{ ok: true; poll: ChannelPoll }>(`/api/v6/community/channels/${encodeURIComponent(slug)}/polls`, {
      method: 'POST',
      body,
    }),
  votePoll: (slug: string, pollId: string, optionId: string) =>
    edge<{ ok: true; poll: ChannelPoll; totalVotes: number; percentages: { id: string; count: number; pct: number }[] }>(
      `/api/v6/community/channels/${encodeURIComponent(slug)}/vote`,
      { method: 'POST', body: { pollId, optionId } },
    ),
  reactChannelMessage: (slug: string, messageId: string, emoji: string) =>
    edge<{ ok: true; reactions: Record<string, string[]> }>(`/api/v6/community/channels/${encodeURIComponent(slug)}/react`, {
      method: 'POST',
      body: { messageId, emoji },
    }),
  setChannelPrefs: (slug: string, body: { follow?: boolean; mute?: boolean }) =>
    edge<{ ok: true }>(`/api/v6/community/channels/${encodeURIComponent(slug)}/prefs`, { method: 'POST', body }),

  feed: (tab: 'trending' | 'latest' | 'following' | 'saved' = 'trending') =>
    edge<{ tab: string; items: FeedPost[] }>(`/api/v6/community/feed?tab=${tab}`),
  createFeedPost: (body: { channelSlug: string; caption: string; image?: string | null; deal: DealEmbed }) =>
    edge<{ ok: true; post: FeedPost }>('/api/v6/community/feed', { method: 'POST', body }),
  verifyPrice: (postId: string, verdict: 'accurate' | 'changed') =>
    edge<{ ok: true; priceCheck: { accurate: string[]; changed: string[] } }>(
      `/api/v6/community/feed/${encodeURIComponent(postId)}/verify`,
      { method: 'POST', body: { verdict } },
    ),
  bookmarkPost: (postId: string, collection = 'محفوظاتي') =>
    edge<{ ok: true; bookmarked: boolean; collection: string | null }>(
      `/api/v6/community/feed/${encodeURIComponent(postId)}/bookmark`,
      { method: 'POST', body: { collection } },
    ),
  addComment: (postId: string, text: string, parentId?: string | null) =>
    edge<{ ok: true; comment: FeedComment }>(`/api/v6/community/feed/${encodeURIComponent(postId)}/comments`, {
      method: 'POST',
      body: { text, parentId: parentId ?? null },
    }),

  report: (targetId: string, targetType: string, reason: string) =>
    edge<{ ok: true; reportId: string }>('/api/v6/community/report', {
      method: 'POST',
      body: { targetId, targetType, reason },
    }),
  blockUser: (userId: string, block = true) =>
    edge<{ ok: true; blockedUsers: string[] }>('/api/v6/community/block', {
      method: 'POST',
      body: { userId, block },
    }),
  myTier: () => edge<{ tier: HunterTierState; ladder: TierLadderItem[] }>('/api/v6/community/me/tier'),
  verificationCatalog: () => edge<{ items: VerificationCatalogItem[] }>('/api/v6/community/verification/catalog'),
  myVerification: () => edge<VerificationSummary & { catalog: VerificationCatalogItem[] }>('/api/v6/community/verification/me'),
  applyVerification: (type: VerificationType, note?: string) =>
    edge<{ ok: true; status: 'granted' | 'pending_hub_approval'; summary?: VerificationSummary }>(
      '/api/v6/community/verification/apply',
      { method: 'POST', body: { type, note } },
    ),
  pinChannelMessage: (slug: string, messageId: string, pinned = true) =>
    edge<{ ok: true }>(`/api/v6/community/channels/${encodeURIComponent(slug)}/pin`, {
      method: 'POST',
      body: { messageId, pinned },
    }),
  pinFeedPost: (postId: string, pinned = true) =>
    edge<{ ok: true }>(`/api/v6/community/feed/${encodeURIComponent(postId)}/pin`, {
      method: 'POST',
      body: { pinned },
    }),
  governanceMe: () => edge<GovernancePassport>('/api/v6/community/governance/me'),
  myComplaints: () => edge<{ items: ComplaintTicket[] }>('/api/v6/community/complaints/mine'),
  rewardsMe: () => edge<{ ledger: UserRewardLedger; catalog: RewardCatalogItem[] }>('/api/v6/community/rewards/me'),
  rewardsCatalog: () => edge<{ items: RewardCatalogItem[] }>('/api/v6/community/rewards/catalog'),
  checkin: () => edge<{ ok: true; awarded: number; multiplier: number; ledger: UserRewardLedger }>('/api/v6/community/rewards/checkin', { method: 'POST', body: {} }),
  claimReward: (rewardId: string) => edge<{ ok: true; ledger: UserRewardLedger }>('/api/v6/community/rewards/claim', { method: 'POST', body: { rewardId } }),
  missions: () => edge<{ items: CooperativeMission[] }>('/api/v6/community/missions'),
  contributeMission: (missionId: string) => edge<{ ok: true; mission: CooperativeMission; justCompleted: boolean }>(`/api/v6/community/missions/${encodeURIComponent(missionId)}/contribute`, { method: 'POST', body: { amount: 1 } }),
  proposals: () => edge<{ items: CoDevProposal[] }>('/api/v6/community/proposals'),
  createProposal: (body: { category: CoDevProposal['category']; title: string; description: string }) => edge<{ ok: true; proposal: CoDevProposal }>('/api/v6/community/proposals', { method: 'POST', body }),
  voteProposal: (id: string) => edge<{ ok: true; proposal: CoDevProposal }>(`/api/v6/community/proposals/${encodeURIComponent(id)}/vote`, { method: 'POST', body: {} }),
  updateProposalStatus: (id: string, status: CoDevProposal['status']) => edge<{ ok: true; proposal: CoDevProposal }>(`/api/v6/community/proposals/${encodeURIComponent(id)}/status`, { method: 'POST', body: { status } }),
  notifications: () => edge<{ items: NotificationItem[]; unreadCount: number; preferences: NotificationPreferences }>('/api/v6/community/notifications'),
  markNotificationsRead: (id = 'all') => edge<{ ok: true; unreadCount: number }>('/api/v6/community/notifications/read', { method: 'POST', body: { id } }),
  saveNotificationPrefs: (prefs: Partial<NotificationPreferences>) => edge<{ ok: true; preferences: NotificationPreferences }>('/api/v6/community/notifications/preferences', { method: 'POST', body: prefs }),
  broadcastNotification: (body: { category: NotificationCategory; titleAr: string; bodyAr: string; link?: string; critical?: boolean }) => edge<{ ok: true; notification: NotificationItem }>('/api/v6/community/notifications/broadcast', { method: 'POST', body }),
  fileComplaint: (body: {
    targetSafqaId: string;
    targetUserId?: string | null;
    targetType: ComplaintTargetType;
    targetId?: string | null;
    category: ComplaintCategory;
    reason: string;
    evidenceText?: string;
  }) => edge<{ ok: true; ticket: ComplaintTicket }>('/api/v6/community/complaints', { method: 'POST', body }),
};
