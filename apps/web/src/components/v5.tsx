import { Money } from '../lib/money';
// Safqa v5 UI kit: deal cards with heat + votes, live drops ticker, prediction gauge, real price chart.
import { NewBadge } from '../design/new-badge';
import { formatEGP, localized } from '@safqa/shared';
import { Link } from '@tanstack/react-router';
import { ArrowDownRight, Flame, GitCompare, Radio, Snowflake, Sparkles, TrendingDown } from 'lucide-react';
import { lazy, Suspense, useRef, useState } from 'react';
import { confetti, useToast } from '../fx/fx';
import { useCompare } from '../lib/compare';
import { usePrefs } from '../lib/prefs';
import { useTr } from '../lib/tr';
import { ago, noteInterest, useLiveDrops, v5, type Prediction, type V5Card } from '../lib/v5';
import { haptic, play } from '../lib/sound';
import { useCardImage } from '../lib/card-image';
import { CategoryArt, StoreMark } from '../design/art';
import { useAutoScroll } from '../design/marquee';

export function RemoteThumb({ src, alt, slug, className = 'w-full', priority = false }: { src?: string | null; alt: string; slug?: string; className?: string; priority?: boolean }) {
  const { url: s, onError } = useCardImage(src, priority ? 800 : 400);
  return (
    <div className={`media-tile group/tile ${className}`}>
      {s ? (
        <img src={s} alt={alt} loading={priority ? 'eager' : 'lazy'} decoding={priority ? 'sync' : 'async'} fetchPriority={priority ? 'high' : 'auto'} referrerPolicy="no-referrer" width={400} height={400} sizes={priority ? undefined : '(max-width: 640px) 45vw, 240px'} onError={onError} className="transition duration-500 group-hover:scale-[1.05]" />
      ) : (
        <CategoryArt slug={slug} />
      )}
    </div>
  );
}
export const CAT_EMOJI: Record<string, string> = { phones: '📱', tablets: '📲', laptops: '💻', computing: '🖥️', tvs: '📺', audio: '🎧', lifestyle: '⌚', gaming: '🎮', cameras: '📷', networking: '📶', appliances: '🧺', kitchen: '🍳', 'personal-care': '💈', 'smart-home': '🏠', accessories: '🔌' };

/** Pepper-style temperature, shown as degrees with a flame that flickers harder when hotter. */
export function HeatBadge({ heat, compact = false }: { heat: number; compact?: boolean }) {
  const tr = useTr();
  if (!heat || heat <= 0) return null; // a bare «0°» reads as broken; no votes/drops yet = no badge
  const level = heat >= 120 ? 'blaze' : heat >= 60 ? 'hot' : heat >= 20 ? 'warm' : 'cool';
  return (
    <span className={`heat heat-${level} num inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold leading-4`} title={tr(`سخونة الصفقة ${heat}° (تصويت + نزول حقيقي في السعر)`, `Deal heat ${heat}° (votes + real price drop)`)}>
      {level === 'cool' ? <Snowflake className="h-3 w-3" /> : <Flame className="flame h-3 w-3" />}
      {heat}°{compact ? null : level === 'blaze' ? ' 🔥' : null}
    </span>
  );
}

export function VoteBar({ id, hot, cold, heat, size = 'sm' }: { id: string; hot: number; cold: number; heat: number; size?: 'sm' | 'md' }) {
  const tr = useTr();
  const toast = useToast();
  const [state, setState] = useState({ hot, cold, heat, mine: Number(localStorage.getItem(`safqa.vote.${id}`) ?? 0) });
  async function cast(v: number, e: React.MouseEvent) {
    e.preventDefault(); e.stopPropagation();
    const next = state.mine === v ? 0 : v;
    const prev = state;
    setState({ hot: state.hot + (next === 1 ? 1 : 0) - (state.mine === 1 ? 1 : 0), cold: state.cold + (next === -1 ? 1 : 0) - (state.mine === -1 ? 1 : 0), heat: Math.max(0, state.heat + (next - state.mine) * 12), mine: next });
    if (next === 1) { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); confetti({ x: r.left + r.width / 2, y: r.top, count: 18 }); play('success'); haptic('light'); }
    try {
      const res = await v5.vote(id, next);
      setState({ hot: res.hot, cold: res.cold, heat: res.heat, mine: res.mine });
      localStorage.setItem(`safqa.vote.${id}`, String(res.mine));
    } catch {
      setState(prev);
    }
  }
  const btn = size === 'md' ? 'h-10 w-10' : 'h-8 w-8';
  return (
    <div className="relative z-20 inline-flex items-center gap-1 rounded-full border border-border bg-card/90 p-0.5 backdrop-blur" onClick={(e) => e.stopPropagation()}>
      <button type="button" onClick={(e) => cast(-1, e)} aria-pressed={state.mine === -1} aria-label={tr('صفقة باردة', 'Cold deal')} className={`press grid ${btn} place-items-center rounded-full transition ${state.mine === -1 ? 'bg-sky-500 text-white' : 'text-sky-600 hover:bg-sky-500/10'}`}>
        <Snowflake className="h-4 w-4" />
      </button>
      <span className={`num min-w-9 text-center text-sm font-bold ${state.heat >= 60 ? 'text-[var(--clay)]' : ''}`} aria-live="polite" title={state.heat > 0 ? undefined : tr('لسه محدش صوّت — كن أول واحد', 'No votes yet, be the first')}>{state.heat > 0 ? `${state.heat}°` : <span className="text-muted">–</span>}</span>
      <button type="button" onClick={(e) => cast(1, e)} aria-pressed={state.mine === 1} aria-label={tr('صفقة سخنة', 'Hot deal')} className={`press grid ${btn} place-items-center rounded-full transition ${state.mine === 1 ? 'bg-[var(--clay)] text-white' : 'text-[var(--clay)] hover:bg-[var(--clay)]/10'}`}>
        <Flame className="h-4 w-4" />
      </button>
    </div>
  );
}

export function V5DealCard({ product, index = 0, showVotes = true, headingLevel = 'h3' }: { product: V5Card; index?: number; showVotes?: boolean; headingLevel?: 'h2' | 'h3' }) {
  const { locale } = usePrefs();
  const tr = useTr();
  const compare = useCompare();
  const toast = useToast();
  // 2026-12-07 (whole-site sweep, P0): bestOffer is nullable by schema and the
  // server returns null for a product with no offers — a card without a price
  // renders nothing instead of crashing the whole list (v4 DealCard pattern).
  const offer = product.bestOffer;
  if (!offer || !offer.store || typeof offer.priceEgp !== 'number' || !Number.isFinite(offer.priceEgp)) return null;
  const x = product.v5;
  const ar = locale === 'ar';
  const title = localized(locale, { ar: product.titleAr, en: product.titleEn });
  const store = localized(locale, { ar: offer.store.nameAr, en: offer.store.nameEn });
  const atLow = x?.low && offer.priceEgp <= x.low && (x?.dropPct ?? 0) > 0;
  const freshDrop = x?.dropAt && Date.now() - Date.parse(x.dropAt) < 72 * 3600_000 && (x.dropPct ?? 0) > 0;
  const claimed = offer.discountPct && offer.discountPct >= 5 ? offer.discountPct : 0;
  const inCompare = compare.has(product.id);
  const justDropped = Boolean(x?.dropAt && Date.now() - Date.parse(x.dropAt) < 6 * 3600_000 && (x.dropPct ?? 0) > 0);
  const hasBadges = Boolean(freshDrop || atLow || claimed || (product.condition && product.condition !== 'new'));
  return (
    <article className={`ds-deal v5-card spotlight lift group relative flex h-full flex-col rounded-3xl border border-border bg-card p-2.5 sm:p-3 ${index >= 4 ? '[content-visibility:auto] [contain-intrinsic-size:auto_320px]' : ''} ${(x?.heat ?? 0) >= 60 ? 'is-hot' : ''}`} style={{ ['--i' as string]: index % 12 }}>
      <Link to="/p/$id" params={{ id: product.id }} onClick={() => noteInterest(product)} className="absolute inset-0 z-10 rounded-3xl" aria-label={`${title} — ${formatEGP(offer.priceEgp, locale)}`} />
      <div className="relative">
        <RemoteThumb src={product.image} alt={title} slug={product.category?.slug} priority={index < 2} className={`w-full ${hasBadges ? 'has-badges' : ''}`} />
        <div className="badge-stack pointer-events-none absolute start-2 top-2 flex max-w-[calc(100%-3.5rem)] flex-wrap items-start gap-1">
          {justDropped ? <NewBadge label="جديد" /> : null}
          {freshDrop ? <span className="num inline-flex items-center gap-0.5 rounded-full bg-palm px-2 py-0.5 text-[11px] font-bold leading-4 text-white"><ArrowDownRight className="h-3 w-3" />{x!.dropPct}%</span> : null}
          {atLow ? <span className="low-badge rounded-full px-2 py-0.5 text-[11px] font-bold leading-4">{tr('أقل سعر', 'Lowest')}</span> : null}
          {!freshDrop && claimed ? <span className="num rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-bold leading-4 text-white" title={tr('خصم معلن من المتجر', 'Store-claimed discount')}>-{claimed}%</span> : null}
          {product.condition && product.condition !== 'new' ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold leading-4 text-amber-900">{product.condition === 'used' ? tr('مستعمل', 'Used') : tr('مجدد', 'Refurb')}</span> : null}
        </div>
        <button type="button" onClick={(e) => { e.preventDefault(); const r = compare.toggle(product.id); toast(r === 'full' ? tr('المقارنة مليانة (4)', 'Compare is full (4)') : r === 'added' ? tr('اتضاف للمقارنة ✓', 'Added to compare ✓') : tr('اتشال من المقارنة', 'Removed from compare'), r === 'full' ? 'error' : 'success'); }}
          className={`press absolute end-2 top-2 z-20 grid h-9 w-9 place-items-center rounded-full shadow-sm transition ${inCompare ? 'bg-primary text-primary-foreground' : 'bg-white/90 text-[#1c1915] hover:bg-white'}`} aria-pressed={inCompare} aria-label={inCompare ? tr('شيل من المقارنة', 'Remove from compare') : tr('ضيف للمقارنة', 'Add to compare')}>
          <GitCompare className="h-4 w-4" />
        </button>
      </div>
      <div className="mt-2.5 flex flex-1 flex-col px-1">
        <p className="t-meta flex items-center gap-1.5 truncate"><StoreMark name={store} slug={offer.store.slug} size={18} /><span className="truncate font-semibold">{store}</span>{product.offerCount > 1 ? <span className="num flex-none">· {tr(`${product.offerCount} متاجر`, `${product.offerCount} stores`)}</span> : null}</p>
        {headingLevel === 'h2' ? <h2 className="t-title mt-1" title={title}>{title}</h2> : <h3 className="t-title mt-1" title={title}>{title}</h3>}
        <div className="mt-auto flex flex-wrap items-end justify-between gap-x-2 gap-y-1.5 pt-2">
          <div className="min-w-0 flex-1 basis-[7.5rem]">
            <p className="t-price"><Money v={offer.priceEgp} locale={locale} /></p>
            <p className="t-meta num mt-0.5 flex h-4 items-center gap-1.5 truncate">
              {offer.listPriceEgp && offer.listPriceEgp > offer.priceEgp ? <s><Money v={offer.listPriceEgp} locale={locale} strike /></s> : x?.checkedAt ? <span>{ago(x.checkedAt, ar)}</span> : null}
              {!offer.inStock ? <span className="text-destructive">{tr('خلصان', 'Out of stock')}</span> : null}
            </p>
          </div>
          {showVotes && x ? <div className="ms-auto flex-none"><VoteBar id={product.id} hot={x.hot} cold={x.cold} heat={x.heat} /></div> : x ? <HeatBadge heat={x.heat} /> : null}
        </div>
      </div>
    </article>
  );
}

export function CardGrid({ items, showVotes = true, headingLevel = 'h3' }: { items: V5Card[]; showVotes?: boolean; headingLevel?: 'h2' | 'h3' }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4 [&>*]:min-w-0">
      {items.map((p, i) => <V5DealCard key={p.id} product={p} index={i} showVotes={showVotes} headingLevel={headingLevel} />)}
    </div>
  );
}

/** Live price drops, pushed over SSE (polling fallback). */
export function LiveTicker() {
  const { locale } = usePrefs();
  const tr = useTr();
  const { items, live, flash } = useLiveDrops(14);
  const trackWrap = useRef<HTMLDivElement>(null);
  useAutoScroll(trackWrap, 0.4, items.length > 0);
  if (!items.length) return null;
  const row = [...items, ...items];
  return (
    <section key={flash} className={`live-ticker relative rounded-2xl border border-border bg-card ${flash ? 'ticker-flash' : ''}`} aria-live="polite" aria-label={tr('نزول أسعار مباشر', 'Live price drops')}>
      <div className="absolute inset-y-0 start-0 z-10 flex items-center gap-1.5 bg-gradient-to-l from-transparent via-[var(--elev)] to-[var(--elev)] pe-6 ps-3 rtl:bg-gradient-to-r">
        <span className={`relative grid h-2.5 w-2.5 place-items-center`}><span className={`absolute h-2.5 w-2.5 rounded-full ${live ? 'bg-palm live-dot' : 'bg-muted'}`} /></span>
        <Link to="/drops" className="text-xs font-bold">{tr('مباشر', 'LIVE')}</Link>
      </div>
      <div ref={trackWrap} className="ds-marquee"><div className="ticker-track flex w-max gap-6 py-2.5 ps-24">
        {row.map((d, i) => (
          <Link key={`${d.dropId}-${i}`} to="/p/$id" params={{ id: d.product.id }} className="flex flex-none items-center gap-2 text-sm hover:text-primary" aria-hidden={i >= items.length ? 'true' : undefined} tabIndex={i >= items.length ? -1 : 0}>
            <TrendingDown className="h-4 w-4 text-palm" />
            <span className="max-w-[16rem] truncate">{localized(locale, { ar: d.product.titleAr, en: d.product.titleEn })}</span>
            <span className="num font-bold text-palm">-{d.pct}%</span>
            <span className="num text-muted"><Money v={d.new} locale={locale} /></span>
          </Link>
        ))}
      </div></div>
    </section>
  );
}

export function PredictionCard({ p }: { p: Prediction | null | undefined }) {
  const { locale } = usePrefs();
  const tr = useTr();
  const ar = locale === 'ar';
  // 2026-12-07 (whole-site sweep, P1): a missing prediction or an unknown
  // verdict renders nothing — destructuring map[p.verdict] crashed the page.
  if (!p) return null;
  const conf = Math.round((typeof p.confidence === 'number' ? p.confidence : 0) * 100);
  const map = { buy: ['اشتري دلوقتي', 'Buy now', 'var(--palm)', '🟢'], wait: ['استنى شوية', 'Wait', 'var(--clay)', '⏳'], fair: ['سعر عادي', 'Fair price', 'var(--saffron)', '⚖️'], unknown: ['لسه بنتعلم', 'Learning', 'var(--muted)', '🔭'] } as const;
  const entry = map[p.verdict as keyof typeof map];
  if (!entry) return null;
  const [la, le, color, emoji] = entry;
  return (
    <div className="relative overflow-hidden rounded-3xl border border-border bg-card p-4">
      <div className="pointer-events-none absolute -end-10 -top-10 h-32 w-32 rounded-full opacity-20 blur-2xl" style={{ background: color }} />
      <p className="t-meta flex items-center gap-1"><Sparkles className="h-3.5 w-3.5" />{tr('توقع صفقة (تقدير من تاريخ السعر)', 'Safqa forecast (estimate from price history)')}</p>
      <div className="mt-2 flex items-center gap-3">
        <span className="text-3xl" aria-hidden="true">{emoji}</span>
        <div>
          <p className="text-xl font-bold" style={{ color }}>{ar ? la : le}</p>
          <p className="text-sm text-muted">{ar ? p.reasonAr : p.reasonEn}</p>
        </div>
      </div>
      {p.verdict !== 'unknown' ? (
        <div className="mt-3">
          <div className="flex justify-between text-xs text-muted"><span>{tr('الثقة', 'Confidence')}</span><span className="num">{conf}%</span></div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-accent"><div className="bar-grow h-full rounded-full" style={{ width: `${conf}%`, background: color }} /></div>
          {p.low90 ? <p className="num mt-2 text-xs text-muted" data-qa="forecast-prices">{tr('أقل سعر ٩٠ يوم:', '90-day low')} <Money v={p.low90} locale={locale} /> · {tr('المتوسط:', 'median')} <Money v={p.median ?? 0} locale={locale} /></p> : null}
        </div>
      ) : null}
      <p className="mt-2 text-[11px] text-muted">{tr('تقدير إحصائي مش وعد — الأسعار ممكن تتغير في أي وقت.', 'A statistical estimate, not a promise.')}</p>
    </div>
  );
}

// The chart (recharts, ~100 KB gz) loads only where it is shown, not on the home page.
const SeriesChartImpl = lazy(() => import('./v5-chart').then((m) => ({ default: m.SeriesChart })));
export function SeriesChart(props: { series: { at: string; price: number }[]; low?: number | null }) {
  return (
    <Suspense fallback={<div className="skeleton h-64 w-full rounded-2xl" aria-busy="true" />}>
      <SeriesChartImpl {...props} />
    </Suspense>
  );
}

export function LivePill() {
  const tr = useTr();
  return <span className="inline-flex items-center gap-1 rounded-full bg-palm/10 px-2 py-0.5 text-[11px] font-bold text-palm"><Radio className="h-3 w-3" />{tr('أسعار حقيقية', 'Real prices')}</span>;
}
