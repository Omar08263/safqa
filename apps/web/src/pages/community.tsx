import { formatEGP, localized, type ProductCard } from '@safqa/shared';
import { Link } from '@tanstack/react-router';
import { Crown, MessageSquare, Pin, ShieldCheck, Trophy, Users } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Composer, MemberAvatar, MemberName, ReactionBar, RuleChip, timeAgo, useCommunityBoot, useCommunityState, useGuard } from '../components/community-kit';
import { ChannelsView } from '../components/community-v2/channels-view';
import { DealFeed } from '../components/community-v2/deal-feed';
import { GovernancePassportView, QuickComplaintModal, SafqaIdPill } from '../components/community-v2/governance-passport';
import { GuardFeedbackBanner } from '../components/community-v2/guard-feedback';
import { NotificationsCenterButton } from '../components/community-v2/notifications-center';
import { RewardsCollabHub } from '../components/community-v2/rewards-collab';
import { StoriesBar } from '../components/community-v2/stories-bar';
import { TierRoadmapModal, TierStrip } from '../components/community-v2/tier-roadmap';
import { VerificationCenter } from '../components/community-v2/verification-center';
import { ProductThumb } from '../features/visuals';
import { Card, PageHeader, Reveal, useToast } from '../fx/fx';
import { agentById } from '../lib/agents';
import { think } from '../lib/agent-brain';
import { normalizeAr } from '../lib/arabic';
import { communityBadges, type CommunityState, dmKey, ensureMember, grantBadge, grantXp, type Member, rankOf, ranks, readCommunity, toggleReaction, writeCommunity, XP } from '../lib/community';
import {
  c2Api,
  type ChannelItem,
  type ComplaintDraft,
  type DealEmbed,
  type DealStory,
  DEFAULT_CHANNELS_CLIENT,
  DEFAULT_LADDER,
  type GuardAlertPayload,
  type HunterTierState,
  type TierLadderItem,
  type VerificationCatalogItem,
  type VerificationSummary,
} from '../lib/community-v2';
import { logAgent } from '../lib/agent-log';
import { usePrefs } from '../lib/prefs';
import { useSession } from '../lib/session';
import { useTr } from '../lib/tr';
import { Attachments } from '../components/uploader';
import { Button } from '../components/ui/button';

type Tab = 'feed' | 'channels' | 'rewards' | 'verification' | 'governance' | 'leaderboard' | 'members';

export function CommunityPage() {
  const tr = useTr();
  const { user } = useSession();
  const products = useCommunityBoot();
  const state = useCommunityState();
  const guard = useGuard();

  const [tab, setTab] = useState<Tab>('feed');
  const [stories, setStories] = useState<DealStory[]>([]);
  const [channels, setChannels] = useState<ChannelItem[]>(DEFAULT_CHANNELS_CLIENT);
  const [liveDeals, setLiveDeals] = useState<DealEmbed[]>([]);
  const [tier, setTier] = useState<HunterTierState | null>(null);
  const [tierLadder, setTierLadder] = useState<TierLadderItem[]>(DEFAULT_LADDER);
  const [verification, setVerification] = useState<VerificationSummary | null>(null);
  const [verifCatalog, setVerifCatalog] = useState<VerificationCatalogItem[]>([]);
  const [safqaId, setSafqaId] = useState<string | null>(null);
  const [complaintDraft, setComplaintDraft] = useState<ComplaintDraft | null>(null);
  const [roadmapOpen, setRoadmapOpen] = useState(false);
  const [guardAlert, setGuardAlert] = useState<GuardAlertPayload | null>(null);

  // Fallback live deals from real loaded products if edge API is unreachable in static mode
  const fallbackDeals = useMemo<DealEmbed[]>(() => {
    return products.slice(0, 12).map((p) => ({
      id: p.id,
      title: p.titleAr || p.titleEn || p.id,
      price: p.lowestPriceEgp ?? p.bestOffer?.priceEgp ?? 0,
      wasPrice: null,
      discountPct: null,
      store: p.bestOffer?.store?.slug ?? 'safqa',
      storeAr: p.bestOffer?.store?.nameAr ?? 'صفقة',
      image: null,
      url: `/product/${p.id}`,
    })).filter((d) => d.price > 0);
  }, [products]);

  useEffect(() => {
    let alive = true;
    c2Api
      .overview()
      .then((ov) => {
        if (!alive) return;
        setStories(ov.stories ?? []);
        if (ov.channels?.length) setChannels(ov.channels);
        setLiveDeals(ov.liveDeals?.length ? ov.liveDeals : fallbackDeals);
        setTier(ov.tier ?? null);
        if (ov.tierLadder?.length) setTierLadder(ov.tierLadder);
        if (ov.verification !== undefined) setVerification(ov.verification ?? null);
        if (ov.safqaId !== undefined) setSafqaId(ov.safqaId ?? null);
        if (ov.verificationCatalog?.length) setVerifCatalog(ov.verificationCatalog);
      })
      .catch(() => {
        if (!alive) return;
        setLiveDeals(fallbackDeals);
      });
    return () => {
      alive = false;
    };
  }, [user?.email, fallbackDeals.length]);

  const effectiveDeals = liveDeals.length ? liveDeals : fallbackDeals;


  return (
    <div className="space-y-5">
      {guard.dialog}
      <PageHeader
        kicker={tr('مجتمع صفقة v2', 'Safqa Community v2')}
        title={tr('مجتمع صفقة', 'Safqa Community')}
        lede={tr(
          'ستوري الصفقات، قنوات وغرف الفئات، استطلاعات «تسوى ولا لأ؟»، فيد الصفقات البصري، ومركز التوثيق — 100% مخصص لصفقات صفقة وبحماية فورية من حارس القوانين.',
          'Deal Stories, Category Channels, Live Polls, Visual Deal Feed, and Verification Center — 100% Safqa-native with real-time rules protection.',
        )}
        icon={<Users className="h-6 w-6" />}
      >
        <div className="flex flex-wrap gap-2">
          <Link to="/chat">
            <Button variant="outline">
              <MessageSquare className="h-4 w-4" />
              {tr('الدردشة المطورة', 'Hunter Chat')}
            </Button>
          </Link>
          <SafqaIdPill safqaId={safqaId} />
          <NotificationsCenterButton signedIn={Boolean(user)} verification={verification} onGuardAlert={setGuardAlert} />
          <Button variant="outline" onClick={() => setTab('verification')}>
            <ShieldCheck className="h-4 w-4 text-amber-400" />
            {tr('مركز التوثيق', 'Verification')}
          </Button>
          <Link to="/rules">
            <Button variant="outline">⚖️ {tr('القوانين', 'Rules')}</Button>
          </Link>
        </div>
      </PageHeader>

      <GuardFeedbackBanner alert={guardAlert} onDismiss={() => setGuardAlert(null)} />

      {/* 1. «ستوري الصفقات» Top Story Rings Bar */}
      <StoriesBar
        stories={stories}
        liveDeals={effectiveDeals}
        tier={tier}
        signedIn={Boolean(user)}
        onStoryCreated={(st) => setStories((prev) => [st, ...prev])}
        onStoryReacted={(storyId, reactions) =>
          setStories((prev) => prev.map((s) => (s.id === storyId ? { ...s, reactions } : s)))
        }
        onGuardAlert={setGuardAlert}
        onOpenRoadmap={() => setRoadmapOpen(true)}
      />

      {/* 2. Progressive Unlocks & Hunter Tiers Strip */}
      <TierStrip tier={tier} onOpen={() => setRoadmapOpen(true)} />
      <TierRoadmapModal
        open={roadmapOpen}
        onClose={() => setRoadmapOpen(false)}
        tier={tier}
        ladder={tierLadder}
      />

      {/* Main Community Navigation Tabs */}
      <div className="flex flex-wrap gap-1 rounded-full bg-accent p-1 text-xs sm:text-sm" role="tablist">
        {([
          ['feed', tr('📸 فيد المجتمع', 'Visual Feed')],
          ['channels', tr('📡 قنوات وغرف الصفقات', 'Deal Channels')],
          ['rewards', tr('🎁 المكافآت والتعاون', 'Rewards & Lab')],
          ['verification', tr('👑 مركز التوثيق', 'Verification')],
          ['governance', tr('🛡️ الباسبور والشكاوى', 'Governance & Reports')],
          ['leaderboard', tr('🏆 الترتيب', 'Leaderboard')],
          ['members', tr('👥 الأعضاء', 'Members')],
        ] as [Tab, string][]).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`rounded-full px-3.5 py-1.5 font-bold transition ${
              tab === id ? 'bg-card text-foreground shadow-sm' : 'text-muted hover:text-foreground'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'feed' ? (
        <DealFeed
          liveDeals={effectiveDeals}
          tier={tier}
          verification={verification}
          signedIn={Boolean(user)}
          onGuardAlert={setGuardAlert}
          onOpenRoadmap={() => setRoadmapOpen(true)}
          onQuickReport={setComplaintDraft}
        />
      ) : null}

      {tab === 'channels' ? (
        <ChannelsView
          channels={channels}
          liveDeals={effectiveDeals}
          tier={tier}
          verification={verification}
          signedIn={Boolean(user)}
          onChannelsChange={setChannels}
          onGuardAlert={setGuardAlert}
          onOpenRoadmap={() => setRoadmapOpen(true)}
          onQuickReport={setComplaintDraft}
        />
      ) : null}

      {tab === 'rewards' ? (
        <RewardsCollabHub
          signedIn={Boolean(user)}
          verification={verification}
          onGuardAlert={setGuardAlert}
        />
      ) : null}

      {tab === 'verification' ? (
        <VerificationCenter
          catalog={verifCatalog}
          summary={verification}
          signedIn={Boolean(user)}
          userName={user?.name}
          onUpdated={setVerification}
          onGuardAlert={setGuardAlert}
        />
      ) : null}

      {tab === 'governance' ? (
        <GovernancePassportView
          signedIn={Boolean(user)}
          userName={user?.name}
          onGuardAlert={setGuardAlert}
        />
      ) : null}

      <QuickComplaintModal
        draft={complaintDraft}
        onClose={() => setComplaintDraft(null)}
        onGuardAlert={setGuardAlert}
      />

      {tab === 'leaderboard' ? (state ? <Leaderboard state={state} /> : <div className="skeleton h-48 rounded-2xl" />) : null}
      {tab === 'members' ? (state ? <Members state={state} /> : <div className="skeleton h-48 rounded-2xl" />) : null}
    </div>
  );
}

function score(p: CommunityState['posts'][number]) {
  const reacts = Object.values(p.reactions).reduce((n, l) => n + l.length, 0);
  const age = (Date.now() - Date.parse(p.at)) / 3600_000;
  return (reacts * 2 + p.comments.length * 3 + 1) / (age + 2) ** 1.3;
}

function PostCard({ postId, state, products, me, index }: { postId: string; state: CommunityState; products: ProductCard[]; me: Member | null; index: number }) {
  const tr = useTr();
  const { locale } = usePrefs();
  const { user } = useSession();
  const guard = useGuard();
  const [open, setOpen] = useState(false);
  const p = state.posts.find((x) => x.id === postId);
  if (!p) return null;
  const author = state.members[p.authorId];
  const product = p.productId ? products.find((x) => x.id === p.productId) : null;
  const group = state.groups.find((g) => g.id === p.groupId);
  const react = (emoji: string) => {
    if (!me) return;
    const s = readCommunity();
    const x = s?.posts.find((y) => y.id === p.id);
    if (!s || !x) return;
    const had = (x.reactions[emoji] ?? []).includes(me.id);
    toggleReaction(x.reactions, emoji, me.id);
    if (!had && x.authorId !== me.id) grantXp(s, x.authorId, XP.reactionReceived, 'تفاعل على منشوره');
    writeCommunity(s);
  };
  async function comment(text: string, files: import('../lib/uploads').Attachment[]) {
    const v = await guard.check(text, files, 'community');
    if (!v.ok || !user) return false;
    const s = readCommunity();
    const x = s?.posts.find((y) => y.id === postId);
    if (!s || !x) return false;
    const m = ensureMember(s, user);
    x.comments.push({ id: crypto.randomUUID(), authorId: m.id, text, attachments: files, at: new Date().toISOString(), reactions: {}, warned: v.warned });
    grantXp(s, m.id, XP.comment, 'تعليق');
    // Mentioned agent answers.
    const mention = text.match(/@([a-z]+)/i)?.[1];
    const a = mention ? agentById(mention.toLowerCase()) : x.authorId.startsWith('agent:') ? agentById(x.authorId.slice(6)) : null;
    if (a) x.comments.push({ id: crypto.randomUUID(), authorId: `agent:${a.id}`, text: think(a, text, { products, mood: a.baseMood, userName: m.name, seed: text }).text, attachments: [], at: new Date(Date.now() + 1000).toISOString(), reactions: {} });
    writeCommunity(s);
    return true;
  }
  return (
    <Reveal delay={Math.min(index, 6) * 40}>
      <article className={`rounded-3xl border bg-card p-4 ${p.kind === 'deal' ? 'border-primary/50 shadow-[0_0_0_3px_var(--glow)]' : 'border-border'}`}>
        {guard.dialog}
        <header className="flex items-start gap-3">
          <MemberAvatar m={author} size={44} />
          <div className="min-w-0 flex-1">
            <MemberName m={author} />
            <p className="text-[11px] text-muted">{group ? `${group.emoji} ${locale === 'ar' ? group.name : group.nameEn} · ` : ''}{timeAgo(p.at, locale)}{p.pinned ? <span className="ms-1 inline-flex items-center gap-0.5 text-primary"><Pin className="h-3 w-3" />{tr('مثبّت', 'Pinned')}</span> : null}</p>
          </div>
          {p.kind === 'deal' ? <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-bold text-primary-foreground">🎯 {tr('صفقة اليوم', 'Deal of the day')}</span> : null}
        </header>
        <p className="mt-3 whitespace-pre-line text-[15px] leading-7" dir="auto">{p.text}</p>
        {p.warned ? <div className="mt-2 flex items-center gap-1 text-[11px] text-muted">{tr('اتنشر مع إنذار:', 'Published with a warning:')} {p.warned.split('، ').map((r) => <RuleChip key={r} id={r} />)}</div> : null}
        <Attachments items={p.attachments} size={110} />
        {product ? (
          <Link to="/product/$id" params={{ id: product.id }} className="mt-3 flex items-center gap-3 rounded-2xl border border-border bg-background p-2 hover:border-primary">
            <ProductThumb id={product.id} slug={product.category?.slug} className="w-14 flex-none" />
            <div className="min-w-0"><p className="line-clamp-1 text-sm font-semibold">{localized(locale, { ar: product.titleAr, en: product.titleEn })}</p><p className="num text-sm font-bold text-primary">{product.lowestPriceEgp ? formatEGP(product.lowestPriceEgp, locale) : ''}</p></div>
          </Link>
        ) : null}
        <footer className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <ReactionBar reactions={p.reactions} me={me?.id ?? null} onToggle={react} />
          <button type="button" onClick={() => setOpen((o) => !o)} className="flex items-center gap-1 text-xs font-semibold text-muted hover:text-foreground"><MessageSquare className="h-4 w-4" />{p.comments.length} {tr('تعليق', 'comments')}</button>
        </footer>
        {open || p.comments.length <= 2 ? (
          <div className="mt-3 space-y-2 border-t border-border pt-3">
            {p.comments.map((c) => (
              <div key={c.id} className="flex gap-2">
                <MemberAvatar m={state.members[c.authorId]} size={30} />
                <div className="min-w-0 flex-1 rounded-2xl bg-accent px-3 py-2">
                  <div className="flex items-center gap-2 text-xs"><MemberName m={state.members[c.authorId]} showRank={false} /><span className="text-muted">{timeAgo(c.at, locale)}</span></div>
                  <p className="mt-0.5 whitespace-pre-line text-sm" dir="auto">{c.text}</p>
                  <Attachments items={c.attachments} size={72} />
                </div>
              </div>
            ))}
            <Composer compact placeholder={tr('اكتب تعليق… (اكتب @saqr أو @hala تنادي وكيل)', 'Comment… (type @saqr or @hala to call an agent)')} onSubmit={comment} />
          </div>
        ) : null}
      </article>
    </Reveal>
  );
}

function MyRankCard({ m }: { m: Member }) {
  const tr = useTr();
  const r = rankOf(m.xp);
  return (
    <Card className="relative overflow-hidden">
      <div className="absolute -end-6 -top-6 text-7xl opacity-20">{r.emoji}</div>
      <p className="text-xs text-muted">{tr('رتبتك', 'Your rank')}</p>
      <p className="mt-1 text-xl font-bold" style={{ color: r.color }}>{r.emoji} {tr(r.ar, r.en)}</p>
      <p className="num text-sm">Lv {r.level} · {m.xp} XP</p>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-accent"><div className="bar-grow h-full rounded-full" style={{ width: `${r.progress * 100}%`, background: r.color }} /></div>
      {r.next ? <p className="mt-1 text-[11px] text-muted">{tr(`فاضل ${r.next.min - m.xp} XP على «${r.next.ar}»`, `${r.next.min - m.xp} XP to “${r.next.en}”`)}</p> : null}
      <div className="mt-3 flex flex-wrap gap-1">{m.badges.map((b) => { const d = communityBadges.find((x) => x.id === b); return d ? <span key={b} title={tr(d.ar, d.en)} className="rounded-full bg-accent px-2 py-0.5 text-sm">{d.emoji}</span> : null; })}</div>
    </Card>
  );
}

function humans(state: CommunityState) {
  return Object.values(state.members).filter((m) => !m.agent).sort((a, b) => b.xp - a.xp);
}

function MiniLeaderboard({ state }: { state: CommunityState }) {
  const tr = useTr();
  return (
    <Card>
      <p className="mb-2 flex items-center gap-2 font-bold"><Trophy className="h-4 w-4 text-primary" />{tr('أعلى 5', 'Top 5')}</p>
      <ol className="space-y-2">{humans(state).slice(0, 5).map((m, i) => <li key={m.id} className="flex items-center gap-2 text-sm"><span className="num w-5 font-bold">{['🥇', '🥈', '🥉', '4', '5'][i]}</span><MemberAvatar m={m} size={26} /><span className="line-clamp-1 flex-1">{m.name}</span><span className="num text-xs text-muted">{m.xp}</span></li>)}</ol>
    </Card>
  );
}

function Leaderboard({ state }: { state: CommunityState }) {
  const tr = useTr();
  const list = humans(state);
  const top = list.slice(0, 3);
  return (
    <div className="space-y-6">
      <div className="grid items-end gap-4 sm:grid-cols-3">
        {[1, 0, 2].map((k) => {
          const m = top[k];
          if (!m) return <div key={k} />;
          const h = k === 0 ? 'sm:h-64' : k === 1 ? 'sm:h-52' : 'sm:h-44';
          return (
            <Reveal key={m.id} delay={k * 120}>
              <div className={`glass flex flex-col items-center justify-end rounded-3xl p-4 text-center ${h}`}>
                {k === 0 ? <Crown className="float mb-1 h-8 w-8 text-[var(--saffron)]" /> : null}
                <MemberAvatar m={m} size={k === 0 ? 72 : 56} />
                <div className="mt-2"><MemberName m={m} /></div>
                <p className="num mt-1 text-2xl font-bold">{m.xp} XP</p>
                <p className="text-3xl">{['🥇', '🥈', '🥉'][k]}</p>
              </div>
            </Reveal>
          );
        })}
      </div>
      <Card>
        <table className="w-full text-sm">
          <thead><tr className="text-xs text-muted"><th className="py-2 text-start">#</th><th className="text-start">{tr('العضو', 'Member')}</th><th className="text-start">{tr('الرتبة', 'Rank')}</th><th className="text-start">XP</th><th className="text-start">{tr('الشارات', 'Badges')}</th></tr></thead>
          <tbody>{list.map((m, i) => { const r = rankOf(m.xp); return <tr key={m.id} className="border-t border-border"><td className="num py-2">{i + 1}</td><td><span className="flex items-center gap-2"><MemberAvatar m={m} size={26} /><MemberName m={m} showRank={false} /></span></td><td><span className="rounded-full px-2 py-0.5 text-[11px] font-bold text-white" style={{ background: r.color }}>{r.emoji} {tr(r.ar, r.en)}</span></td><td className="num">{m.xp}</td><td>{m.badges.map((b) => communityBadges.find((x) => x.id === b)?.emoji).join(' ')}</td></tr>; })}</tbody>
        </table>
      </Card>
      <Card>
        <p className="font-bold">{tr('نظام الرتب', 'Rank ladder')}</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">{ranks.map((r) => <div key={r.min} className="rounded-2xl p-3 text-center text-white" style={{ background: r.color }}><p className="text-2xl">{r.emoji}</p><p className="text-sm font-bold">{tr(r.ar, r.en)}</p><p className="num text-xs opacity-90">{r.min}+ XP</p></div>)}</div>
        <p className="mt-3 text-xs text-muted">{tr(`طرق كسب XP: منشور +${XP.post}، تعليق +${XP.comment}، تقييم +${XP.review} (+${XP.reviewMedia} بصور)، إجابة سؤال +${XP.answer}، تفاعل على محتواك +${XP.reactionReceived}، الموافقة على القوانين +${XP.rules}. العقوبات بتخصم: إنذار ${XP.warning}، كتم ${XP.mute}، حظر ${XP.ban}.`, 'Earn XP by posting, commenting, reviewing, answering and getting reactions. Penalties deduct XP.')}</p>
      </Card>
    </div>
  );
}

function Members({ state }: { state: CommunityState }) {
  const tr = useTr();
  const [q, setQ] = useState('');
  const list = useMemo(() => Object.values(state.members).filter((m) => !q || normalizeAr(`${m.name} ${m.handle}`).includes(normalizeAr(q))), [state, q]);
  return (
    <div className="space-y-3">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('دوّر على عضو أو وكيل', 'Find a member or agent')} className="h-10 w-full max-w-sm rounded-full border border-border bg-card px-4 text-sm" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {list.map((m) => (
          <Link key={m.id} to="/u/$id" params={{ id: m.id }} className="lift flex items-center gap-3 rounded-2xl border border-border bg-card p-3">
            <MemberAvatar m={m} size={48} />
            <div className="min-w-0"><MemberName m={m} /><p className="line-clamp-1 text-xs text-muted">{m.bio ?? `@${m.handle}`}</p></div>
          </Link>
        ))}
      </div>
    </div>
  );
}

export function MemberPage({ id }: { id: string }) {
  const tr = useTr();
  const { locale } = usePrefs();
  const { user } = useSession();
  useCommunityBoot();
  const state = useCommunityState();
  const m = state?.members[id];
  if (!state || !m) return <p className="py-20 text-center text-muted">{tr('العضو مش موجود', 'Member not found')}</p>;
  const r = rankOf(m.xp);
  const posts = state.posts.filter((p) => p.authorId === id);
  const reviews = state.reviews.filter((x) => x.authorId === id);
  const meId = user ? `u:${user.email.toLowerCase()}` : null;
  const agent = m.agent ? agentById(m.agent) : null;
  return (
    <div className="space-y-6">
      <header className="page-hero relative overflow-hidden rounded-[2rem] border border-border p-6">
        <div className="mesh" aria-hidden />
        <div className="relative flex flex-wrap items-center gap-5">
          <MemberAvatar m={m} size={112} />
          <div className="flex-1">
            <MemberName m={m} />
            <p className="text-sm text-muted">@{m.handle} · {tr('انضم', 'Joined')} {timeAgo(m.joinedAt, locale)}</p>
            {m.bio ? <p className="mt-2">{m.bio}</p> : null}
            {!agent ? <div className="mt-3 max-w-sm"><div className="h-2 overflow-hidden rounded-full bg-accent"><div className="h-full rounded-full" style={{ width: `${r.progress * 100}%`, background: r.color }} /></div><p className="num mt-1 text-xs">{m.xp} XP · Lv {r.level}</p></div> : null}
          </div>
          {agent ? <Link to="/agents/$id" params={{ id: agent.id }}><Button>{tr('ملف الوكيل', 'Agent profile')}</Button></Link> : meId && meId !== id ? <Link to="/chat" search={{ dm: id }}><Button><MessageSquare className="h-4 w-4" />{tr('رسالة خاصة', 'Message')}</Button></Link> : null}
        </div>
      </header>
      <div className="grid gap-4 sm:grid-cols-3">
        <Card><p className="text-xs text-muted">{tr('منشورات', 'Posts')}</p><p className="num text-3xl font-bold">{posts.length}</p></Card>
        <Card><p className="text-xs text-muted">{tr('تقييمات', 'Reviews')}</p><p className="num text-3xl font-bold">{reviews.length}</p></Card>
        <Card><p className="text-xs text-muted">{tr('الشارات', 'Badges')}</p><p className="text-2xl">{m.badges.map((b) => communityBadges.find((x) => x.id === b)?.emoji).join(' ') || '—'}</p></Card>
      </div>
      <Card>
        <p className="mb-2 font-bold">{tr('آخر النشاط', 'Recent activity')}</p>
        {posts.slice(0, 10).map((p) => <p key={p.id} className="border-t border-border py-2 text-sm"><span className="text-muted">{timeAgo(p.at, locale)} · </span>{p.text.slice(0, 160)}</p>)}
        {posts.length === 0 ? <p className="text-sm text-muted">{tr('مفيش نشاط لسه', 'No activity yet')}</p> : null}
      </Card>
    </div>
  );
}
export { dmKey };
