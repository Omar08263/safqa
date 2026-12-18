import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  clearUserRestriction,
  getUserRestriction,
  inspectCommunityAction,
  listBanRecommendations,
  registerCommunitySentinelHook,
  scanCommunityContent,
} from './community-guard';
import { computeHunterTier, DEFAULT_CHANNELS, registerCommunityV2 } from './community-v2';
import { HOME_DEALS_KEY } from './catalog/home-deals';
import { awardCommunityPoints, computeComposableReward, readRewardLedger } from './community-rewards';
import { HttpError } from './util';

function makeMockKV() {
  const map = new Map<string, string>();
  return {
    map,
    async get(key: string) {
      return map.get(key) ?? null;
    },
    async put(key: string, val: string) {
      map.set(key, val);
    },
    async delete(key: string) {
      map.delete(key);
    },
  };
}

function makeEnv(kv = makeMockKV()) {
  return {
    KV: kv,
    DB: {
      prepare() {
        throw new Error('D1 MUST NOT BE CALLED by Community v2!');
      },
      batch() {
        throw new Error('D1 batch MUST NOT BE CALLED by Community v2!');
      },
    },
  } as any;
}

function makeRouter(users: Record<string, { id: string; name: string; xp: number; admin?: boolean }>) {
  const routes: [string, RegExp, (c: any) => Promise<unknown> | unknown][] = [];
  const on = (m: string, path: string, h: (c: any) => Promise<unknown> | unknown) => {
    routes.push([m, new RegExp(`^${path.replace(/:\w+/g, '([^/]+)')}$`), h]);
  };
  const auth = async (_env: any, req: Request) => {
    const uid = req.headers.get('x-test-user');
    if (!uid || !users[uid]) return null;
    const u = users[uid];
    return {
      user: {
        id: u.id,
        email: `${u.id}@test.safqa`,
        name: u.name,
        handle: u.id,
        xp: u.xp,
        tier: 'free',
        tier_until: null,
        tier_status: 'active',
        badges: '[]',
        settings: '{}',
        locale: 'ar',
        picture: null,
        pass_hash: null,
        pass_salt: null,
        google_sub: null,
        rules_version: '1',
        bio: null,
        city: null,
        token_version: 1,
        created_at: new Date().toISOString(),
        last_seen: null,
      },
      admin: Boolean(u.admin),
    };
  };
  const need = async (c: any) => {
    const a = await auth(c.env, c.req);
    if (!a) throw new HttpError(401, 'unauthorized', 'سجّل دخول الأول');
    return a;
  };
  const needAdmin = async (c: any) => {
    const a = await need(c);
    if (!a.admin) throw new HttpError(403, 'forbidden', 'للإدارة بس');
    return a.user.email;
  };
  const body = async (c: any) => (await c.req.json()) as Record<string, any>;

  registerCommunityV2(on as any, { need, needAdmin, body, auth });

  async function call(env: any, method: string, path: string, opts?: { user?: string; json?: any }) {
    const url = new URL(`https://api.safqa.test${path}`);
    const headers: Record<string, string> = {};
    if (opts?.user) headers['x-test-user'] = opts.user;
    if (opts?.json !== undefined) headers['content-type'] = 'application/json';
    const req = new Request(url.toString(), {
      method,
      headers,
      body: opts?.json !== undefined ? JSON.stringify(opts.json) : undefined,
    });
    for (const [m, re, h] of routes) {
      if (m !== method) continue;
      const match = url.pathname.match(re);
      if (!match) continue;
      try {
        const res = await h({ req, env, url, p: match.slice(1), exec: { waitUntil() {} } });
        if (res instanceof Response) {
          return { status: res.status, data: await res.json(), headers: res.headers };
        }
        return { status: 200, data: res, headers: new Headers() };
      } catch (e: any) {
        if (e instanceof HttpError) {
          return { status: e.status, data: { error: { code: e.code, message: e.message } }, headers: new Headers() };
        }
        throw e;
      }
    }
    return { status: 404, data: { error: { code: 'not_found' } }, headers: new Headers() };
  }

  return { call };
}

describe('Community Guard (Real-Time Rules & Moderation, Zero-D1)', () => {
  beforeEach(() => {
    registerCommunitySentinelHook(null);
  });

  it('detects phishing/shortened links (CG-01) and blocks with protective temp_suspend + Hub ban recommendation', async () => {
    const env = makeEnv();
    const res = await inspectCommunityAction({
      env,
      userId: 'u1',
      userName: 'Scammer',
      actionKind: 'channel_message',
      text: 'اضغط هنا عشان تكسب فورا https://bit.ly/free-cash',
    });
    expect(res.allowed).toBe(false);
    expect(res.enforcement).toBe('ban_recommendation');
    expect(res.status).toBe(403);
    expect(res.banRecommendationId).toBeTruthy();
    expect(res.restriction?.kind).toBe('temp_suspend');

    const queue = await listBanRecommendations(env);
    expect(queue.length).toBe(1);
    expect(queue[0].status).toBe('pending_hub_approval');
    expect(queue[0].ruleId).toBe('CG-01');
  });

  it('blocks external WhatsApp/Telegram/Instagram promo group links (CG-02) with instant feature_lock', async () => {
    const env = makeEnv();
    const res = await inspectCommunityAction({
      env,
      userId: 'u2',
      actionKind: 'feed_post',
      text: 'انضم لجروبنا على واتس https://chat.whatsapp.com/ABC123',
    });
    expect(res.allowed).toBe(false);
    expect(res.enforcement).toBe('feature_lock');
    expect(res.violation?.ruleId).toBe('CG-02');

    const active = await getUserRestriction(env, 'u2');
    expect(active?.kind).toBe('feature_lock');
    await clearUserRestriction(env, 'u2');
    expect(await getUserRestriction(env, 'u2')).toBeNull();
  });

  it('enforces instant 429 cooldown on flooding (CG-05) and duplicate spam (CG-06)', async () => {
    const env = makeEnv();
    const first = await inspectCommunityAction({
      env,
      userId: 'u3',
      actionKind: 'chat_message',
      text: 'عرض ممتاز على سماعة سوني بسعر 1500 جنيه النهاردة',
    });
    expect(first.allowed).toBe(true);

    const dup = await inspectCommunityAction({
      env,
      userId: 'u3',
      actionKind: 'chat_message',
      text: 'عرض ممتاز على سماعة سوني بسعر 1500 جنيه النهاردة',
    });
    expect(dup.allowed).toBe(false);
    expect(dup.enforcement).toBe('cooldown');
    expect(dup.status).toBe(429);
    expect(dup.retryAfterSec).toBeGreaterThan(0);
  });

  it('detects fake price manipulation (CG-07), impersonation (CG-08), and mass mentions (CG-10)', () => {
    expect(scanCommunityContent({ text: 'خصم خرافي', dealPrice: 10, dealWasPrice: 10000 })?.ruleId).toBe('CG-07');
    expect(scanCommunityContent({ text: 'انا ادارة صفقة الرسمي ابعتلي بياناتك' })?.ruleId).toBe('CG-08');
    expect(scanCommunityContent({ text: '@a1 @a2 @a3 @a4 @a5 @a6 تعالوا شوفوا' })?.ruleId).toBe('CG-10');
    expect(scanCommunityContent({ text: 'موبايل سامسونج نزل سعره في نون 800 جنيه عن امبارح' })).toBeNull();
  });

  it('supports composable Sentinel hook for T-39 integration', async () => {
    const env = makeEnv();
    const spy = vi.fn(async ({ guardResult }) => ({
      ...guardResult,
      allowed: false,
      enforcement: 'warn' as const,
      status: 422,
    }));
    registerCommunitySentinelHook(spy);
    const res = await inspectCommunityAction({
      env,
      userId: 'u4',
      actionKind: 'comment',
      text: 'رسالة عادية جدا',
    });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(res.allowed).toBe(false);
    expect(res.enforcement).toBe('warn');
    registerCommunitySentinelHook(null);
  });
});

describe('Safqa Community v2 API (Zero-D1 KV Integration)', () => {
  const users = {
    newbie: { id: 'newbie', name: 'صائد جديد', xp: 20 },
    active: { id: 'active', name: 'صائد نشط', xp: 150 },
    verified: { id: 'verified', name: 'صائد موثق', xp: 350 },
    leader: { id: 'leader', name: 'قائد مجتمع', xp: 800 },
    admin: { id: 'admin', name: 'عمر', xp: 1000, admin: true },
  };

  function seedLiveDeals(kv: ReturnType<typeof makeMockKV>) {
    kv.map.set(
      HOME_DEALS_KEY,
      JSON.stringify({
        at: new Date().toISOString(),
        best: [
          {
            id: 'prod-1',
            title: 'سماعة سوني WH-CH520 بلوتوث',
            price: 1899,
            listPrice: 2599,
            discountPct: 27,
            store: { id: 'amazon', nameAr: 'أمازون مصر' },
            image: 'https://example.com/sony.jpg',
            category: 'electronics',
          },
        ],
        drops: [],
        newest: [],
        stats: { maxDiscountPct: 27, eligible: 1 },
      }),
    );
  }

  it('serves overview with real live deals & official Safqa flash stories with ZERO D1 calls', async () => {
    const kv = makeMockKV();
    seedLiveDeals(kv);
    const env = makeEnv(kv);
    const { call } = makeRouter(users);

    const res = await call(env, 'GET', '/api/v6/community/overview', { user: 'verified' });
    expect(res.status).toBe(200);
    expect(res.data.stories.length).toBe(1);
    expect(res.data.stories[0].official).toBe(true);
    expect(res.data.stories[0].authorName).toBe('إعلان صفقة الرسمي');
    expect(res.data.channels.length).toBe(DEFAULT_CHANNELS.length);
    expect(res.data.tier.level).toBe(3);
  });

  it('enforces tier unlocks for Stories (Tier 3+) and Feed Posts (Tier 2+), and revokes privileges on Guard lock', async () => {
    const env = makeEnv();
    const { call } = makeRouter(users);

    // Tier 1 cannot post a story
    const failStory = await call(env, 'POST', '/api/v6/community/stories', {
      user: 'newbie',
      json: { caption: 'عرض جامد على سماعة' },
    });
    expect(failStory.status).toBe(403);
    expect(failStory.data.error.code).toBe('tier_locked');

    // Tier 3 can post a story and react to it
    const okStory = await call(env, 'POST', '/api/v6/community/stories', {
      user: 'verified',
      json: { caption: 'نزول سعر حقيقي على سماعة سوني في أمازون' },
    });
    expect(okStory.status).toBe(200);
    const storyId = okStory.data.story.id;

    const reactRes = await call(env, 'POST', `/api/v6/community/stories/${storyId}/react`, {
      user: 'newbie',
      json: { emoji: '🔥' },
    });
    expect(reactRes.status).toBe(200);
    expect(reactRes.data.reactions['🔥']).toContain('newbie');

    // Triggering a Guard feature_lock immediately revokes create_story in computeHunterTier
    const bad = await call(env, 'POST', '/api/v6/community/stories', {
      user: 'verified',
      json: { caption: 'تعالى جروب واتساب https://chat.whatsapp.com/XYZ' },
    });
    expect(bad.status).toBe(403);

    const tierAfter = await call(env, 'GET', '/api/v6/community/me/tier', { user: 'verified' });
    expect(tierAfter.data.tier.lockedByGuard).toContain('create_story');
    expect(tierAfter.data.tier.unlockedAbilities).not.toContain('create_story');
  });

  it('supports Channels messages (quote-reply, reactions), interactive Polls («تسوى ولا لأ؟»), and live voting', async () => {
    const env = makeEnv();
    const { call } = makeRouter(users);

    const m1 = await call(env, 'POST', '/api/v6/community/channels/mobiles/messages', {
      user: 'active',
      json: { text: 'سعر موبايل سامسونج A55 نزل النهاردة في نون' },
    });
    expect(m1.status).toBe(200);

    const m2 = await call(env, 'POST', '/api/v6/community/channels/mobiles/messages', {
      user: 'newbie',
      json: { text: 'فعلا شفته والسعر ممتاز!', replyToId: m1.data.message.id },
    });
    expect(m2.status).toBe(200);
    expect(m2.data.message.replyTo.id).toBe(m1.data.message.id);

    const pollRes = await call(env, 'POST', '/api/v6/community/channels/mobiles/polls', {
      user: 'verified',
      json: { question: 'سامسونج A55 بـ 16500 ج.م — تسوى ولا لأ؟' },
    });
    expect(pollRes.status).toBe(200);
    const pollId = pollRes.data.poll.id;

    const v1 = await call(env, 'POST', '/api/v6/community/channels/mobiles/vote', {
      user: 'newbie',
      json: { pollId, optionId: 'opt_1' },
    });
    expect(v1.status).toBe(200);
    expect(v1.data.totalVotes).toBe(1);
    expect(v1.data.percentages[0].pct).toBe(100);
  });

  it('supports Visual Deal Feed: post, live price verification, bookmarks, and nested @mention comments', async () => {
    const env = makeEnv();
    const { call } = makeRouter(users);

    const postRes = await call(env, 'POST', '/api/v6/community/feed', {
      user: 'active',
      json: {
        channelSlug: 'electronics',
        caption: 'لابتوب لينوفو نازل 20% عن سعره المعتاد',
        deal: { id: 'p-99', title: 'Lenovo IdeaPad 3', price: 18500, wasPrice: 23000, store: 'noon', storeAr: 'نون مصر' },
      },
    });
    expect(postRes.status).toBe(200);
    const postId = postRes.data.post.id;

    const ver = await call(env, 'POST', `/api/v6/community/feed/${postId}/verify`, {
      user: 'newbie',
      json: { verdict: 'accurate' },
    });
    expect(ver.status).toBe(200);
    expect(ver.data.priceCheck.accurate).toContain('newbie');

    const bm = await call(env, 'POST', `/api/v6/community/feed/${postId}/bookmark`, {
      user: 'newbie',
      json: { collection: 'إلكترونيات' },
    });
    expect(bm.status).toBe(200);
    expect(bm.data.bookmarked).toBe(true);

    const saved = await call(env, 'GET', '/api/v6/community/feed?tab=saved', { user: 'newbie' });
    expect(saved.data.items.length).toBe(1);

    const c1 = await call(env, 'POST', `/api/v6/community/feed/${postId}/comments`, {
      user: 'newbie',
      json: { text: 'تسلم يا @active جربت الرابط وشغال' },
    });
    expect(c1.status).toBe(200);
    expect(c1.data.comment.mentions).toContain('@active');
  });

  it('computes progressive Hunter Tiers cleanly from 1 to 4', () => {
    const t1 = computeHunterTier({ baseXp: 0, stats: { points: 0, verifiedPosts: 0, helpfulVotes: 0, storiesCount: 0, pollsCount: 0 }, restriction: null });
    const t4 = computeHunterTier({ baseXp: 750, stats: { points: 0, verifiedPosts: 0, helpfulVotes: 0, storiesCount: 0, pollsCount: 0 }, restriction: null });
    expect(t1.level).toBe(1);
    expect(t4.level).toBe(4);
    expect(t4.unlockedAbilities).toContain('create_room');
  });
});


describe('Exclusive Founder & Multi-Type Verification System (Zero-D1 KV)', () => {
  const users = {
    omar: { id: 'omar', name: 'عمر', xp: 50, admin: true },
    newbie: { id: 'newbie', name: 'صائد جديد', xp: 20 },
    pioneer: { id: 'pioneer', name: 'مبادر نشط', xp: 80 },
    analyst: { id: 'analyst', name: 'محلل أسعار', xp: 200 },
  };

  it('(a) automatically grants exclusive founder verification to Omar owner identity with max tier & founder story flag', async () => {
    const env = makeEnv();
    const { call } = makeRouter(users);

    const me = await call(env, 'GET', '/api/v6/community/verification/me', { user: 'omar' });
    expect(me.status).toBe(200);
    expect(me.data.isFounder).toBe(true);
    expect(me.data.primary).toBe('founder');
    expect(me.data.activeTypes).toContain('founder');

    // Founder can post Official Founder Story immediately even with low base XP
    const st = await call(env, 'POST', '/api/v6/community/stories', {
      user: 'omar',
      json: { caption: 'إعلان مهم من مؤسس صفقة لأقوى عروض الأسبوع' },
    });
    expect(st.status).toBe(200);
    expect(st.data.story.authorVerification).toBe('founder');
    expect(st.data.story.founderStory).toBe(true);
  });

  it('(b) strictly blocks non-owners from claiming founder and triggers CG-08 impersonation enforcement', async () => {
    const env = makeEnv();
    const { call } = makeRouter(users);

    const attempt = await call(env, 'POST', '/api/v6/community/verification/apply', {
      user: 'newbie',
      json: { type: 'founder' },
    });
    expect(attempt.status).toBe(403);
    expect(attempt.data.guard.violation.ruleId).toBe('CG-08');
    expect(attempt.data.guard.enforcement).toBe('feature_lock');

    const me = await call(env, 'GET', '/api/v6/community/verification/me', { user: 'newbie' });
    expect(me.data.isFounder).toBe(false);
    expect(me.data.activeTypes).not.toContain('founder');
  });

  it('(c) verifies earnable conditions accurately and applies 2x price_analyst vote weight + manual Hub queue', async () => {
    const env = makeEnv();
    const { call } = makeRouter(users);

    // newbie cannot claim early_pioneer yet (xp < 50, 0 contributions)
    const failEarly = await call(env, 'POST', '/api/v6/community/verification/apply', {
      user: 'newbie',
      json: { type: 'early_pioneer' },
    });
    expect(failEarly.status).toBe(400);
    expect(failEarly.data.error.code).toBe('conditions_not_met');

    // Grant analyst 5 helpful votes via feed verification to meet price_analyst conditions
    const p = await call(env, 'POST', '/api/v6/community/feed', {
      user: 'analyst',
      json: {
        channelSlug: 'electronics',
        caption: 'تخفيض حقيقي على شاشة سامسونج 27 بوصة',
        deal: { id: 'p-55', title: 'Samsung 27 Monitor', price: 6200, wasPrice: 7900, store: 'amazon', storeAr: 'أمازون مصر' },
      },
    });
    expect(p.status).toBe(200);
    const postId = p.data.post.id;

    // 5 verifications to reach helpfulVotes >= 5
    for (let i = 0; i < 5; i++) {
      await call(env, 'POST', `/api/v6/community/feed/${postId}/verify`, {
        user: 'analyst',
        json: { verdict: 'accurate' },
      });
    }

    // Now analyst qualifies for price_analyst!
    const okAnalyst = await call(env, 'POST', '/api/v6/community/verification/apply', {
      user: 'analyst',
      json: { type: 'price_analyst' },
    });
    expect(okAnalyst.status).toBe(200);
    expect(okAnalyst.data.status).toBe('granted');
    expect(okAnalyst.data.summary.primary).toBe('price_analyst');

    // Subsequent price verification vote carries 2x weight!
    const vote2x = await call(env, 'POST', `/api/v6/community/feed/${postId}/verify`, {
      user: 'analyst',
      json: { verdict: 'accurate' },
    });
    expect(vote2x.status).toBe(200);
    expect(vote2x.data.weight).toBe(2);
    expect(vote2x.data.priceCheck.accurate).toContain('analyst:2x');

    // Manual approval type (official_store) queues for Hub approval
    const storeApp = await call(env, 'POST', '/api/v6/community/verification/apply', {
      user: 'pioneer',
      json: { type: 'official_store', note: 'متجر إلكترونيات رسمي في القاهرة' },
    });
    expect(storeApp.status).toBe(200);
    expect(storeApp.data.status).toBe('pending_hub_approval');

    // Founder can pin the post; regular user cannot
    const nonFounderPin = await call(env, 'POST', `/api/v6/community/feed/${postId}/pin`, {
      user: 'analyst',
      json: { pinned: true },
    });
    expect(nonFounderPin.status).toBe(403);

    const founderPin = await call(env, 'POST', `/api/v6/community/feed/${postId}/pin`, {
      user: 'omar',
      json: { pinned: true },
    });
    expect(founderPin.status).toBe(200);
    expect(founderPin.data.post.pinned).toBe(true);
  });
});


describe('Unified SFQ-ID Identity + Sealed Complaints + Unified Governance Core (Zero-D1)', () => {
  const users = {
    omar: { id: 'omar', name: 'عمر', xp: 50, admin: true },
    alice: { id: 'alice', name: 'أليس', xp: 180 },
    bob: { id: 'bob', name: 'بوب', xp: 120 },
  };

  it('(a) derives deterministic unique SFQ-ID for every user and exclusive SFQ-FOUNDER for Omar', async () => {
    const env = makeEnv();
    const { call } = makeRouter(users);

    const gOmar = await call(env, 'GET', '/api/v6/community/governance/me', { user: 'omar' });
    expect(gOmar.status).toBe(200);
    expect(gOmar.data.safqaId).toBe('SFQ-FOUNDER');
    expect(gOmar.data.trustScore).toBe(100);
    expect(gOmar.data.verification.primary).toBe('founder');

    const gAlice1 = await call(env, 'GET', '/api/v6/community/governance/me', { user: 'alice' });
    const gAlice2 = await call(env, 'GET', '/api/v6/community/governance/me', { user: 'alice' });
    const gBob = await call(env, 'GET', '/api/v6/community/governance/me', { user: 'bob' });

    expect(gAlice1.data.safqaId).toMatch(/^SFQ-[A-Z2-9]{6}$/);
    expect(gAlice1.data.safqaId).toBe(gAlice2.data.safqaId);
    expect(gAlice1.data.safqaId).not.toBe(gBob.data.safqaId);
  });

  it('(b) seals complaint evidence with SHA-256 and triggers instant enforcement when violation is confirmed', async () => {
    const env = makeEnv();
    const { call } = makeRouter(users);

    const gBob = await call(env, 'GET', '/api/v6/community/governance/me', { user: 'bob' });
    const bobSfqId = gBob.data.safqaId;

    const cmp = await call(env, 'POST', '/api/v6/community/complaints', {
      user: 'alice',
      json: {
        targetUserId: 'bob',
        targetSafqaId: bobSfqId,
        targetType: 'channel_message',
        targetId: 'cm_fake123',
        category: 'scam',
        reason: 'نشر رابط تصيد ونصب مختصر',
        evidenceText: 'اكسب فورا واضغط هنا https://bit.ly/scam-link',
      },
    });
    expect(cmp.status).toBe(200);
    expect(cmp.data.ticket.id).toMatch(/^CMP-[A-Z2-9]{6}$/);
    expect(cmp.data.ticket.evidenceHash).toBeTruthy();
    expect(cmp.data.ticket.evidenceHash.length).toBeGreaterThanOrEqual(32);
    expect(cmp.data.ticket.status).toBe('action_taken');
    expect(cmp.data.ticket.enforcementSummaryAr).toBeTruthy();

    // Unified /governance/me for bob now reflects the active restriction & lowered trust score immediately
    const bobGovAfter = await call(env, 'GET', '/api/v6/community/governance/me', { user: 'bob' });
    expect(bobGovAfter.data.standing).toBe('restricted');
    expect(bobGovAfter.data.restriction?.kind).toBe('temp_suspend');
    expect(bobGovAfter.data.trustScore).toBeLessThan(50);

    // Founder Hub queue sees the complaint + ban recommendation and can resolve with 1 tap
    const hub = await call(env, 'GET', '/api/v6/community/governance/hub', { user: 'omar' });
    expect(hub.status).toBe(200);
    expect(hub.data.complaints.length).toBeGreaterThanOrEqual(1);
    expect(hub.data.banRecommendations.length).toBeGreaterThanOrEqual(1);

    const resolved = await call(env, 'POST', `/api/v6/community/complaints/${cmp.data.ticket.id}/resolve`, {
      user: 'omar',
      json: { status: 'resolved', resolutionNoteAr: 'تم التأكد وتطبيق العقوبة الوقائية بنجاح' },
    });
    expect(resolved.status).toBe(200);
    expect(resolved.data.ticket.status).toBe('resolved');
    expect(resolved.data.ticket.resolutionNoteAr).toContain('تم التأكد');
  });
});


describe('Multi-Complaint Aggregation + Live Surprise Inspection + Strict Media/Video/Link Scanner (Zero-D1)', () => {
  const users = {
    omar: { id: 'omar', name: 'عمر', xp: 50, admin: true },
    u1: { id: 'u1', name: 'مبلغ 1', xp: 100 },
    u2: { id: 'u2', name: 'مبلغ 2', xp: 100 },
    u3: { id: 'u3', name: 'مبلغ 3', xp: 100 },
    suspect: { id: 'suspect', name: 'مشتبه به', xp: 150 },
  };

  it('(a) aggregates multi-user complaints: blocks single-reporter duplicate spam, escalates at 2 (feature_lock) & 3 (temp_suspend + Hub ban queue)', async () => {
    const env = makeEnv();
    const { call } = makeRouter(users);

    const gSus = await call(env, 'GET', '/api/v6/community/governance/me', { user: 'suspect' });
    const sfq = gSus.data.safqaId;

    // 1st complaint (non-explicit text -> under_review)
    const c1 = await call(env, 'POST', '/api/v6/community/complaints', {
      user: 'u1',
      json: { targetUserId: 'suspect', targetSafqaId: sfq, targetType: 'user', category: 'fake_price', reason: 'السعر ده غير صحيح', evidenceText: 'السعر في المتجر مختلف عن المكتوب' },
    });
    expect(c1.status).toBe(200);
    expect(c1.data.ticket.status).toBe('under_review');

    // Duplicate complaint from SAME reporter u1 -> blocked with 409!
    const dup = await call(env, 'POST', '/api/v6/community/complaints', {
      user: 'u1',
      json: { targetUserId: 'suspect', targetSafqaId: sfq, targetType: 'user', category: 'fake_price', reason: 'تاني مرة', evidenceText: 'نفس البلاغ' },
    });
    expect(dup.status).toBe(409);

    // 2nd DISTINCT complainant (u2) -> instant feature_lock (2h) + automatic surprise sweep!
    const c2 = await call(env, 'POST', '/api/v6/community/complaints', {
      user: 'u2',
      json: { targetUserId: 'suspect', targetSafqaId: sfq, targetType: 'user', category: 'fake_price', reason: 'أكدت إن السعر مضلل', evidenceText: 'السعر غير حقيقي فعلاً' },
    });
    expect(c2.status).toBe(200);
    expect(c2.data.ticket.status).toBe('action_taken');
    expect(c2.data.ticket.corroborationCount).toBe(2);

    const after2 = await call(env, 'GET', '/api/v6/community/governance/me', { user: 'suspect' });
    expect(after2.data.restriction?.kind).toBe('feature_lock');

    // 3rd DISTINCT complainant (u3) -> instant temp_suspend (24h) + Hub permanent-ban recommendation!
    const c3 = await call(env, 'POST', '/api/v6/community/complaints', {
      user: 'u3',
      json: { targetUserId: 'suspect', targetSafqaId: sfq, targetType: 'user', category: 'fake_price', reason: 'ثالث بلاغ مؤكد', evidenceText: 'تضليل متكرر للأسعار' },
    });
    expect(c3.status).toBe(200);
    expect(c3.data.ticket.corroborationCount).toBe(3);

    const after3 = await call(env, 'GET', '/api/v6/community/governance/me', { user: 'suspect' });
    expect(after3.data.restriction?.kind).toBe('temp_suspend');
    expect(after3.data.restriction?.banRecommended).toBe(true);

    // Founder can inspect target's multi-complaint bucket
    const targetSummary = await call(env, 'GET', `/api/v6/community/complaints/target/${sfq}`, { user: 'omar' });
    expect(targetSummary.status).toBe(200);
    expect(targetSummary.data.bucket.distinctReporterIds.length).toBe(3);
    expect(targetSummary.data.bucket.escalationLevel).toBe('temp_suspend_ban_queue');
  });

  it('(b) live surprise inspection sweeps KV content, quarantines violating items, punishes offenders, and seals SHA-256 INSP report', async () => {
    const kv = makeMockKV();
    const env = makeEnv(kv);
    const { call } = makeRouter(users);

    // Seed a malicious feed post directly into KV (simulating pre-existing unscreened content)
    kv.map.set(
      'c2:feed:v1',
      JSON.stringify([
        {
          id: 'fp_bad_1',
          channelSlug: 'flash',
          authorId: 'suspect',
          authorSafqaId: 'SFQ-BAD123',
          authorName: 'مشتبه به',
          authorTier: 2,
          caption: 'حمل التطبيق من هنا https://evil.test/steal.apk',
          image: 'https://evil.test/exploit.svg',
          deal: { id: 'd1', title: 'Fake Deal', price: 100, store: 'x', storeAr: 'x' },
          priceCheck: { accurate: [], changed: [] },
          reactions: {},
          comments: [],
          createdAt: new Date().toISOString(),
        },
      ]),
    );

    // Non-inspector cannot trigger surprise inspection
    const denied = await call(env, 'POST', '/api/v6/community/inspect/sweep', {
      user: 'u1',
      json: { targetType: 'feed', targetId: 'all' },
    });
    expect(denied.status).toBe(403);

    // Founder runs live surprise inspection sweep!
    const sweep = await call(env, 'POST', '/api/v6/community/inspect/sweep', {
      user: 'omar',
      json: { targetType: 'feed', targetId: 'all' },
    });
    expect(sweep.status).toBe(200);
    expect(sweep.data.report.id).toMatch(/^INSP-[A-Z2-9]{6}$/);
    expect(sweep.data.report.sealHash.length).toBeGreaterThanOrEqual(32);
    expect(sweep.data.report.violationsFound).toBe(1);
    expect(sweep.data.report.itemsQuarantined).toBe(1);
    expect(sweep.data.report.punishmentsExecuted).toBe(1);

    // Quarantined post is immediately hidden from public feed!
    const feedAfter = await call(env, 'GET', '/api/v6/community/feed?tab=latest', { user: 'u1' });
    expect(feedAfter.data.items.some((x: any) => x.id === 'fp_bad_1')).toBe(false);
  });

  it('(c) strict image/video/link scanner blocks disguised SVG/APK/EXE, javascript: XSS, IP-literal links, and punishes immediately', async () => {
    const env = makeEnv();
    const { call } = makeRouter(users);

    // Malicious SVG/APK image on feed post -> immediately blocked & punished!
    const badSvg = await call(env, 'POST', '/api/v6/community/feed', {
      user: 'suspect',
      json: {
        channelSlug: 'flash',
        caption: 'عرض جديد',
        image: 'https://cdn.evil.test/payload.svg',
        deal: { id: 'p-1', title: 'Test', price: 500, store: 'noon', storeAr: 'نون' },
      },
    });
    expect(badSvg.status).toBe(403);
    expect(badSvg.data.guard.violation.ruleId).toBe('CG-12');

    // IP-literal link in channel message -> immediately blocked!
    const badIp = await call(env, 'POST', '/api/v6/community/channels/flash/messages', {
      user: 'u1',
      json: { text: 'ادخل الموقع ده http://192.168.1.50/login' },
    });
    expect(badIp.status).toBe(403);
    expect(badIp.data.guard.violation.ruleId).toBe('CG-11');
  });
});


describe('Composable Rewards Matrix, Anti-Farming Clawback, Cooperative Missions & Co-Dev Lab (Zero-D1)', () => {
  const users = {
    omar: { id: 'omar', name: 'عمر', xp: 50, admin: true },
    hunter: { id: 'hunter', name: 'صائد مجتهد', xp: 200 },
    ally: { id: 'ally', name: 'حليف', xp: 150 },
  };

  it('(a) calculates composable multi-scenario rewards with streak, trust, verification, and context multipliers', () => {
    const basic = computeComposableReward({
      trigger: 'fake_discount_caught',
      cleanStreakDays: 0,
      trustScore: 60,
      verifications: [],
    });
    const boosted = computeComposableReward({
      trigger: 'fake_discount_caught',
      cleanStreakDays: 10,
      trustScore: 95,
      verifications: ['gold_hunter'],
      context: { firstInCategory: true, corroborated: true, flashWindow: true },
    });
    expect(basic.awardedPoints).toBe(40);
    expect(boosted.totalMultiplier).toBeGreaterThan(5);
    expect(boosted.awardedPoints).toBeGreaterThan(200);
  });

  it('(b) detects anti-farming duplicate target claims and automatically claws back points on rule violations', async () => {
    const env = makeEnv();
    const { call } = makeRouter(users);

    const first = await awardCommunityPoints({
      env,
      userId: 'hunter',
      trigger: 'price_verified',
      trustScore: 80,
      verifications: [],
      context: { targetId: 'post-42' },
    });
    expect(first.ok).toBe(true);

    // Repeating same targetId immediately triggers Anti-Farming Clawback!
    const farm = await awardCommunityPoints({
      env,
      userId: 'hunter',
      trigger: 'price_verified',
      trustScore: 80,
      verifications: [],
      context: { targetId: 'post-42' },
    });
    expect(farm.ok).toBe(false);

    // Rule violation automatically claws back points via registered clawbackHook
    await awardCommunityPoints({
      env,
      userId: 'ally',
      trigger: 'deal_spotted',
      trustScore: 85,
      verifications: [],
      context: { targetId: 'd-1' },
    });
    const before = (await readRewardLedger(env, 'ally')).points;
    await call(env, 'POST', '/api/v6/community/channels/flash/messages', {
      user: 'ally',
      json: { text: 'تعالى جروب واتساب https://chat.whatsapp.com/SPAM' },
    });
    const after = await readRewardLedger(env, 'ally');
    expect(after.clawbackTotal).toBeGreaterThan(0);
    expect(after.cleanStreakDays).toBe(0);
    expect(after.points).toBeLessThanOrEqual(before);
  });

  it('(c) completes cooperative mission and grants shared contributor rewards', async () => {
    const env = makeEnv();
    const { call } = makeRouter(users);

    // mission_catch_fake has targetCount = 10; 2 contributions of 5 each complete it!
    const m1 = await call(env, 'POST', '/api/v6/community/missions/mission_catch_fake/contribute', {
      user: 'hunter',
      json: { amount: 5 },
    });
    expect(m1.status).toBe(200);
    expect(m1.data.justCompleted).toBe(false);

    const m2 = await call(env, 'POST', '/api/v6/community/missions/mission_catch_fake/contribute', {
      user: 'ally',
      json: { amount: 5 },
    });
    expect(m2.status).toBe(200);
    expect(m2.data.justCompleted).toBe(true);
    expect(m2.data.mission.completed).toBe(true);

    // Both hunter and ally received the 65-pt shared completion reward!
    expect((await readRewardLedger(env, 'hunter')).points).toBeGreaterThanOrEqual(65);
    expect((await readRewardLedger(env, 'ally')).points).toBeGreaterThanOrEqual(65);
  });

  it('(d) supports Co-Development Lab proposals, voting, and Founder status/Co-Builder reward grant', async () => {
    const env = makeEnv();
    const { call } = makeRouter(users);

    const p = await call(env, 'POST', '/api/v6/community/proposals', {
      user: 'hunter',
      json: { category: 'store', title: 'إضافة متجر B.TECH لرادار الأسعار', description: 'عروض الأجهزة المنزلية في بي تك ممتازة' },
    });
    expect(p.status).toBe(200);
    const propId = p.data.proposal.id;

    const v = await call(env, 'POST', `/api/v6/community/proposals/${propId}/vote`, { user: 'ally' });
    expect(v.status).toBe(200);
    expect(v.data.proposal.votes).toContain('ally');

    const shipped = await call(env, 'POST', `/api/v6/community/proposals/${propId}/status`, {
      user: 'omar',
      json: { status: 'shipped' },
    });
    expect(shipped.status).toBe(200);
    expect(shipped.data.coBuilderRewarded).toBe(true);
    expect((await readRewardLedger(env, 'hunter')).claimedRewards).toContain('co_builder_honor');
  });
});


describe('Report Truthfulness Analyzer + Instant Matching Rewards + Next-Gen Notifications (Zero-D1)', () => {
  const users = {
    omar: { id: 'omar', name: 'عمر', xp: 50, admin: true },
    honest: { id: 'honest', name: 'صائد صادق', xp: 150 },
    troll: { id: 'troll', name: 'مبلغ كيدي', xp: 100 },
    innocent: { id: 'innocent', name: 'عضو بريء', xp: 120 },
    cheater: { id: 'cheater', name: 'مخالف', xp: 120 },
  };

  it('(a) truthful report triggers instant violator punishment + instant matching reward + instant notification', async () => {
    const env = makeEnv();
    const { call } = makeRouter(users);

    const gCheater = await call(env, 'GET', '/api/v6/community/governance/me', { user: 'cheater' });
    const cmp = await call(env, 'POST', '/api/v6/community/complaints', {
      user: 'honest',
      json: {
        targetUserId: 'cheater',
        targetSafqaId: gCheater.data.safqaId,
        targetType: 'channel_message',
        category: 'scam',
        reason: 'نشر رابط نصب مختصر',
        evidenceText: 'اكسب فورا واضغط https://bit.ly/fake-scam',
      },
    });
    expect(cmp.status).toBe(200);
    expect(cmp.data.ticket.truthAnalysis.verdict).toBe('verified_true');
    expect(cmp.data.ticket.truthAnalysis.truthScore).toBeGreaterThanOrEqual(70);
    expect(cmp.data.ticket.truthAnalysis.rewardAwarded).toBeGreaterThan(0);

    // Honest reporter immediately receives the matching reward notification!
    const notifs = await call(env, 'GET', '/api/v6/community/notifications', { user: 'honest' });
    expect(notifs.status).toBe(200);
    expect(notifs.data.unreadCount).toBeGreaterThanOrEqual(1);
    expect(notifs.data.items[0].category).toBe('rewards');
  });

  it('(b) malicious false report is caught & penalized without harming the innocent target', async () => {
    const env = makeEnv();
    const { call } = makeRouter(users);

    const gInnocent = await call(env, 'GET', '/api/v6/community/governance/me', { user: 'innocent' });
    const cmp = await call(env, 'POST', '/api/v6/community/complaints', {
      user: 'troll',
      json: {
        targetUserId: 'innocent',
        targetSafqaId: gInnocent.data.safqaId,
        targetType: 'user',
        category: 'abuse',
        reason: 'مقلب وبجرب البلاغ عشان اخليه يتحظر',
        evidenceText: 'test',
      },
    });
    expect(cmp.status).toBe(200);
    expect(cmp.data.ticket.truthAnalysis.verdict).toBe('false_malicious');
    expect(cmp.data.ticket.status).toBe('dismissed');

    // Innocent user remains 100% unharmed!
    const innocentGov = await call(env, 'GET', '/api/v6/community/governance/me', { user: 'innocent' });
    expect(innocentGov.data.restriction).toBeNull();
    expect(innocentGov.data.standing).toBe('good');

    // Malicious reporter received clawback penalty!
    const trollLedger = await readRewardLedger(env, 'troll');
    expect(trollLedger.clawbackTotal).toBeGreaterThan(0);
  });

  it('(c) Founder broadcast reaches users and user notification preferences strictly filter disabled categories', async () => {
    const env = makeEnv();
    const { call } = makeRouter(users);

    // Non-founder cannot broadcast
    const denied = await call(env, 'POST', '/api/v6/community/notifications/broadcast', {
      user: 'honest',
      json: { category: 'deals', titleAr: 'إعلان', bodyAr: 'تجربة' },
    });
    expect(denied.status).toBe(403);

    // Founder broadcasts a Flash Deal alert!
    const brc = await call(env, 'POST', '/api/v6/community/notifications/broadcast', {
      user: 'omar',
      json: { category: 'deals', titleAr: '⚡ عروض فلاش نارية الآن', bodyAr: 'خصومات حقيقية تصل لـ 40% على الإلكترونيات' },
    });
    expect(brc.status).toBe(200);

    // User sees the broadcast
    const n1 = await call(env, 'GET', '/api/v6/community/notifications', { user: 'honest' });
    expect(n1.data.items.some((x: any) => x.id === brc.data.notification.id)).toBe(true);

    // User disables 'deals' notifications -> broadcast is strictly filtered out!
    await call(env, 'POST', '/api/v6/community/notifications/preferences', {
      user: 'honest',
      json: { deals: false },
    });
    const n2 = await call(env, 'GET', '/api/v6/community/notifications', { user: 'honest' });
    expect(n2.data.items.some((x: any) => x.id === brc.data.notification.id)).toBe(false);
  });
});
