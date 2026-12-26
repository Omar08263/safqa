// 30-features pages: weekly leaderboard (#7), monthly report (#29), following feed (#28), public profiles (#27).
import { formatEGP, localized } from '@safqa/shared';
import { Link } from '@tanstack/react-router';
import { CalendarRange, Heart, Trophy, UserRound } from 'lucide-react';
import { useState } from 'react';
import { CardGrid, RemoteThumb } from '../components/v5';
import { Card, PageHeader, Skeleton } from '../fx/fx';
import { communityBadges, rankOf } from '../lib/community';
import { signedInToBackend } from '../lib/edge';
import { usePrefs } from '../lib/prefs';
import { num } from '../lib/status-guards';
import { useTr } from '../lib/tr';
import { thisMonth, useFollowCount, useFollowingFeed, useLeaderboard, useMember, useMyFollows, useReport } from './api';
import { FollowButton } from './social';
import { VerifiedMark } from '../components/verified-badge';

const MEDAL = ['🥇', '🥈', '🥉'];

function Empty({ emoji, text }: { emoji: string; text: string }) {
  return <div className="rounded-3xl border border-dashed border-border p-8 text-center"><p className="text-4xl" aria-hidden="true">{emoji}</p><p className="mt-2 text-muted">{text}</p></div>;
}
function Avatar({ name, picture, size = 44 }: { name: string; picture: string | null; size?: number }) {
  return picture ? <img src={picture} alt="" width={size} height={size} referrerPolicy="no-referrer" className="flex-none rounded-full object-cover" style={{ width: size, height: size }} decoding="async" />
    : <span className="grid flex-none place-items-center rounded-full bg-accent font-bold" style={{ width: size, height: size }} aria-hidden="true">{name.slice(0, 1)}</span>;
}

export function LeaderboardPage() {
  const tr = useTr();
  const [period, setPeriod] = useState<'week' | 'all'>('week');
  const q = useLeaderboard(period);
  return (
    <div className="space-y-4">
      <PageHeader icon={<Trophy className="h-6 w-6" />} kicker={tr('ترتيب الصيادين', 'Hunter ranking')} title={tr('أحسن صيادين العروض 🏆', 'Top deal hunters 🏆')} lede={tr('النقط بتيجي من مشاركات حقيقية: عروض، تقييمات، كوبونات اشتغلت. الترتيب الأسبوعي بيتحسب من آخر 7 أيام ويتحدّث كل ساعة.', 'Points come from real contributions. The weekly ranking covers the last 7 days and refreshes hourly.')} />
      <div className="flex gap-2" role="tablist">
        {(['week', 'all'] as const).map((p) => <button key={p} type="button" role="tab" aria-selected={period === p} onClick={() => setPeriod(p)} className={`press rounded-full border px-4 py-2 text-sm font-bold ${period === p ? 'border-transparent bg-foreground text-background' : 'border-border bg-card'}`}>{p === 'week' ? tr('الأسبوع ده', 'This week') : tr('كل الوقت', 'All time')}</button>)}
      </div>
      {q.isPending ? <Skeleton className="h-64 w-full rounded-3xl" /> : q.isError ? <Empty emoji="📡" text={tr('مش قادرين نجيب الترتيب دلوقتي — جرّب كمان شوية', 'Could not load the ranking right now')} /> : !(q.data?.items ?? []).length ? (
        <Empty emoji="🎯" text={period === 'week' ? tr('لسه محدش جمع نقط الأسبوع ده — شارك عرض أو قيّم منتج وتبقى الأول', 'No points yet this week — be the first') : tr('لسه مفيش أعضاء بنقط', 'No members with points yet')} />
      ) : (
        <ol className="divide-y divide-border overflow-hidden rounded-3xl border border-border bg-card" data-qa="leaderboard">
          {(q.data?.items ?? []).map((r) => {
            const rk = rankOf(r.member.xp);
            return (
              <li key={r.member.id}>
                <Link to="/u/$id" params={{ id: r.member.id }} className="flex items-center gap-3 p-3 hover:bg-accent/50">
                  <span className="w-9 flex-none text-center text-xl font-bold">{MEDAL[r.rank - 1] ?? <bdi className="num text-base text-muted">{r.rank}</bdi>}</span>
                  <Avatar name={r.member.name} picture={r.member.picture} />
                  <div className="min-w-0 flex-1"><p className="flex items-center gap-1 truncate font-bold">{r.member.name} <VerifiedMark userId={r.member.id} size={15} /></p><p className="t-meta">{rk.emoji} {tr(rk.ar, rk.en)}</p></div>
                  <span className="text-end"><bdi className="num text-lg font-black">{num(r.points)}</bdi><span className="block text-xs text-muted">{tr('نقطة', 'pts')}</span></span>
                </Link>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function shiftMonth(ym: string, d: number) { const [y, m] = ym.split('-').map(Number) as [number, number]; const t = new Date(Date.UTC(y, m - 1 + d, 1)); return t.toISOString().slice(0, 7); }

export function ReportPage({ month }: { month?: string }) {
  const tr = useTr(); const { locale } = usePrefs(); const ar = locale === 'ar';
  const [ym, setYm] = useState(() => (month && /^20\d\d-\d\d$/.test(month) ? month : thisMonth()));
  const q = useReport(ym);
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const label = ar ? `${AR_MONTHS[m - 1]} ${y}` : `${EN_MONTHS[m - 1]} ${y}`;
  const canNext = ym < thisMonth();
  return (
    <div className="space-y-5">
      <PageHeader icon={<CalendarRange className="h-6 w-6" />} kicker={tr('تقرير الشهر', 'Monthly report')} title={tr(`أحسن عروض ${label}`, `Best deals of ${label}`)} lede={tr('أكبر نزول حقيقي في الأسعار سجّلناه في الشهر، من تاريخ الأسعار اللي بنتابعه. مفيش أرقام متألفة.', 'The biggest real price drops we recorded this month, from tracked price history.')}>
        <div className="mt-4 flex items-center gap-2">
          <button type="button" onClick={() => setYm(shiftMonth(ym, -1))} className="press rounded-full border border-border bg-card px-4 py-2 text-sm font-bold">{tr('الشهر اللي فات', 'Previous')}</button>
          <button type="button" disabled={!canNext} onClick={() => setYm(shiftMonth(ym, 1))} className="press rounded-full border border-border bg-card px-4 py-2 text-sm font-bold disabled:opacity-40">{tr('الشهر اللي بعده', 'Next')}</button>
        </div>
      </PageHeader>
      {q.isPending ? <Skeleton className="h-64 w-full rounded-3xl" /> : q.isError ? <Empty emoji="📡" text={tr('مش قادرين نجيب التقرير دلوقتي — جرّب كمان شوية', 'Could not load the report right now')} /> : (
        <>
          <div className="grid grid-cols-3 gap-3" data-qa="report-stats">
            {[{ k: tr('نزول سعر', 'Price drops'), v: q.data.drops }, { k: tr('منتج نزل', 'Products'), v: q.data.products }, { k: tr('متوسط النزول', 'Avg drop'), v: `${q.data.avgPct}%` }].map((x) => (
              <Card key={x.k} className="text-center"><p className="text-xs text-muted">{x.k}</p><p className="num mt-1 text-2xl font-black"><bdi>{typeof x.v === 'number' ? x.v.toLocaleString('en-US') : x.v}</bdi></p></Card>
            ))}
          </div>
          {q.data.partial ? <p className="t-meta">{tr('الشهر لسه ماشي — التقرير بيتحدّث كل 6 ساعات.', 'Month in progress — refreshed every 6 hours.')}</p> : null}
          {!q.data.items.length ? <Empty emoji="📉" text={tr('مسجّلناش نزول أسعار في الشهر ده', 'No price drops recorded this month')} /> : (
            <ol className="space-y-2">
              {q.data.items.map((it, i) => (
                <li key={it.product.id}>
                  <Link to="/p/$id" params={{ id: it.product.id }} className="lift flex items-center gap-3 rounded-2xl border border-border bg-card p-2.5">
                    <bdi className="num w-7 flex-none text-center font-bold text-muted">{i + 1}</bdi>
                    <RemoteThumb src={it.product.image} alt="" slug={it.product.category?.slug} className="h-16 w-16 flex-none rounded-xl" />
                    <div className="min-w-0 flex-1"><p className="truncate font-semibold">{localized(locale, { ar: it.product.titleAr, en: it.product.titleEn })}</p><p className="t-meta">{ar ? it.product.bestOffer?.store.nameAr : it.product.bestOffer?.store.nameEn}</p></div>
                    <div className="text-end"><p className="num font-bold text-palm"><bdi>-{it.pct}%</bdi></p><p className="num text-sm"><span className="text-muted line-through"><bdi>{formatEGP(it.old, locale)}</bdi></span> <bdi>{formatEGP(it.low, locale)}</bdi></p></div>
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </div>
  );
}

export function FollowingPage() {
  const tr = useTr();
  const mine = useMyFollows(); const feed = useFollowingFeed();
  if (!signedInToBackend()) return <Empty emoji="🔔" text={tr('سجّل دخول عشان تتابع متاجر وماركات وأعضاء وتشوف عروضهم هنا', 'Sign in to follow stores, brands and members')} />;
  return (
    <div className="space-y-5">
      <PageHeader icon={<Heart className="h-6 w-6" />} title={tr('متابعاتي', 'Following')} lede={tr('المتاجر والماركات والأعضاء اللي بتتابعهم، وأسخن عروض المتاجر والماركات دي.', 'Stores, brands and members you follow, with their hottest deals.')} />
      {mine.data?.items.length ? (
        <div className="flex flex-wrap gap-2">{mine.data.items.map((f) => <span key={`${f.kind}:${f.target}`} className="inline-flex items-center gap-1 rounded-full bg-accent px-3 py-1 text-sm">{f.kind === 'store' ? '🏬' : f.kind === 'brand' ? '🏷️' : '👤'} {f.kind === 'user' ? <Link to="/u/$id" params={{ id: f.target }} className="hover:text-primary">{tr('عضو', 'Member')}</Link> : f.label}</span>)}</div>
      ) : mine.isPending ? <Skeleton className="h-10 w-full" /> : <Empty emoji="👀" text={tr('لسه مش متابع حد — دوس «تابع» جنب أي متجر أو ماركة في صفحة المنتج أو صفحة المتاجر', 'Not following anything yet — tap Follow next to a store or brand')} />}
      {feed.data?.groups.map((g) => (
        <section key={`${g.kind}:${g.target}`} className="space-y-2">
          <h2 className="text-lg font-bold">{g.kind === 'store' ? '🏬' : '🏷️'} {g.label}</h2>
          {g.items.length ? <CardGrid items={g.items} showVotes={false} /> : <p className="t-meta">{tr('مفيش عروض متاحة دلوقتي', 'No deals right now')}</p>}
        </section>
      ))}
    </div>
  );
}

export function PublicProfilePage({ id }: { id: string }) {
  const tr = useTr();
  const q = useMember(id); const fc = useFollowCount('user', id);
  if (q.isPending) return <Skeleton className="h-64 w-full rounded-3xl" />;
  if (q.isError || !q.data) return <Empty emoji="🕵️" text={tr('العضو مش موجود', 'Member not found')} />;
  const m = q.data; const rk = rankOf(m.xp);
  return (
    <div className="space-y-5" data-qa="public-profile">
      <header className="page-hero relative overflow-hidden rounded-[2rem] border border-border p-6">
        <div className="mesh" aria-hidden />
        <div className="relative flex flex-wrap items-center gap-5">
          <Avatar name={m.name} picture={m.picture} size={96} />
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-bold">{m.name} <VerifiedMark userId={m.id} size={22} /> {m.badges.map((b) => communityBadges.find((x) => x.id === b)?.emoji).filter(Boolean).join(' ')}</h1>
            <p className="t-meta">{rk.emoji} {tr(rk.ar, rk.en)} · <bdi className="num">{m.xp.toLocaleString('en-US')}</bdi> XP</p>
            {m.bio ? <p className="mt-2">{m.bio}</p> : null}
            <p className="mt-2 text-sm"><bdi className="num font-bold">{(fc.data?.followers ?? 0).toLocaleString('en-US')}</bdi> {tr('متابع', 'followers')} · <bdi className="num font-bold">{(fc.data?.following ?? 0).toLocaleString('en-US')}</bdi> {tr('بيتابع', 'following')}</p>
          </div>
          <FollowButton kind="user" target={m.id} />
        </div>
      </header>
      <Card>
        <p className="mb-2 flex items-center gap-2 font-bold"><UserRound className="h-4 w-4" />{tr('آخر المنشورات', 'Recent posts')}</p>
        {m.posts?.length ? m.posts.map((p) => <p key={p.id} className="border-t border-border py-2 text-sm" dir="auto">{p.text.slice(0, 200)}</p>) : <p className="text-sm text-muted">{tr('مفيش منشورات لسه', 'No posts yet')}</p>}
      </Card>
    </div>
  );
}
