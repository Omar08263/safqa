import { Money } from '../lib/money';
// «أحسن الصفقات دلوقتي» — the first thing on Home (2026-12-09, Omar: the best deals must be the most
// prominent and the fastest thing on the site). Light on purpose: no motion libs, fixed-size tiles
// (no layout shift), first two photos eager + high priority, everything else lazy.
// Each card says WHY it is a deal, honestly: «نزل X% فعلًا» (we saw the drop), «أقل من متوسط 30 يوم»
// (below its own median), or «خصم معلن من المتجر» (store claim only, ranked last).
import { formatEGP } from '@safqa/shared';
import { Link } from '@tanstack/react-router';
import { CategoryArt } from '../design/art';
import { useCardImage } from '../lib/card-image';
import { useHomeTop, type TopDeal } from '../lib/home-top';
import { usePrefs } from '../lib/prefs';
import { useTr } from '../lib/tr';

function ageLabel(iso: string | null, tr: (ar: string, en: string) => string): string {
  if (!iso) return '';
  const h = Math.max(0, (Date.now() - Date.parse(iso)) / 3_600_000);
  if (h < 1) return tr('اتأكدنا من السعر من دقايق', 'price checked minutes ago');
  if (h < 24) return tr(`اتأكدنا من ${Math.round(h)} ساعة`, `checked ${Math.round(h)}h ago`);
  return tr(`اتأكدنا من ${Math.round(h / 24)} يوم`, `checked ${Math.round(h / 24)}d ago`);
}

function Proof({ d }: { d: TopDeal }) {
  const tr = useTr();
  const pct = Math.round(d.pct);
  if (d.proof === 'drop') return <span className="rounded-full bg-palm px-2 py-0.5 text-[11px] font-extrabold leading-4 text-white">{tr(`نزل ${pct}% فعلًا`, `Really dropped ${pct}%`)}</span>;
  if (d.proof === 'median') return <span className="rounded-full bg-emerald-700/90 px-2 py-0.5 text-[11px] font-extrabold leading-4 text-white">{tr(`أقل من متوسطه بـ${pct}%`, `${pct}% under its 30-day median`)}</span>;
  return <span className="rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-bold leading-4 text-white" title={tr('خصم معلن من المتجر — مش متأكدين منه بتاريخ السعر لسه', 'Store-claimed discount — not yet confirmed by price history')}>{tr(`خصم معلن ${pct}%`, `Claimed −${pct}%`)}</span>;
}

function Tile({ d, i }: { d: TopDeal; i: number }) {
  const { locale } = usePrefs();
  const tr = useTr();
  
  const title = locale === 'ar' ? d.tAr || d.t : d.t || d.tAr;
  const { url: src, onError } = useCardImage(d.img, 400);
  const eager = i < 2;
  return (
    <Link to="/p/$id" params={{ id: d.id }} data-qa="top-deal" className="top-deal v5-card press flex w-[44vw] max-w-[190px] shrink-0 snap-start flex-col rounded-3xl border border-border bg-card p-2 sm:w-[180px]" aria-label={`${title} — ${formatEGP(d.p, locale)}`}>
      <div className="relative aspect-square overflow-hidden rounded-2xl bg-white">
        {src ? (
          <img src={src} alt="" width={400} height={400} loading={eager ? 'eager' : 'lazy'} decoding={eager ? 'sync' : 'async'} {...{ fetchpriority: eager ? 'high' : 'low' }} referrerPolicy="no-referrer" onError={onError} className="h-full w-full object-contain" />
        ) : <CategoryArt slug={d.cat} />}
        <span className="absolute start-1.5 top-1.5"><Proof d={d} /></span>
        <span className="absolute end-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full bg-black/60 text-[11px] font-extrabold text-white">{i + 1}</span>
      </div>
      <p className="mt-2 line-clamp-2 min-h-[2.5rem] text-[13px] font-semibold leading-5">{title}</p>
      <p className="mt-1 flex flex-wrap items-baseline gap-x-1.5">
        <b className="num text-lg text-primary"><Money v={d.p} locale={locale} /></b>
        {d.was && d.was > d.p ? <s className="num text-xs text-muted"><Money v={d.was} locale={locale} strike /></s> : null}
      </p>
      <p className="mt-0.5 truncate text-[11px] text-muted">{locale === 'ar' ? d.store.nameAr : d.store.nameEn}{d.stores > 1 ? tr(` · أرخص من ${d.stores - 1} متجر`, ` · cheapest of ${d.stores}`) : ''}</p>
      <p className="truncate text-[10px] text-muted">{ageLabel(d.seenAt, tr)}</p>
    </Link>
  );
}

export function TopDeals() {
  const tr = useTr();
  const q = useHomeTop();
  const rawItems = q.data?.top ?? [];
  // Keep deals with real product photos ahead of imageless fallback tiles (preserves ranking within each group).
  const items = [...rawItems.filter((d) => Boolean(d.img)), ...rawItems.filter((d) => !d.img)];
  const verified = items.filter((d) => d.proof !== 'claimed').length;
  if (!q.isLoading && !items.length) return null;
  return (
    <section aria-labelledby="top-deals-h" data-qa="top-deals" className="relative">
      <div className="mb-3 flex items-end justify-between gap-3">
        <div>
          <h2 id="top-deals-h" className="text-xl font-extrabold sm:text-2xl">🔥 {tr('أحسن الصفقات دلوقتي', 'Best deals right now')}</h2>
          <p className="text-xs text-muted">{verified ? tr(`${verified} منهم نزل سعرهم فعلًا حسب تاريخ السعر — مرتبين بالأقوى`, `${verified} of them verified by real price history — strongest first`) : tr('مرتبين بالأقوى، والسعر متراجع حديثًا', 'Strongest first, freshly checked prices')}</p>
        </div>
        <Link to="/hot" className="shrink-0 text-sm font-bold text-primary">{tr('كل الصفقات ←', 'All deals →')}</Link>
      </div>
      <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2" style={{ minHeight: 262 }}>
        {items.length
          ? items.slice(0, 12).map((d, i) => <Tile key={d.id} d={d} i={i} />)
          : Array.from({ length: 4 }, (_, i) => <div key={i} className="h-[262px] w-[44vw] max-w-[190px] shrink-0 animate-pulse rounded-3xl border border-border bg-card sm:w-[180px]" aria-hidden="true" />)}
      </div>
    </section>
  );
}
