import { formatEGP, localized } from '@safqa/shared';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { ArrowLeft, ArrowRight, BadgeCheck, Bell, Bot, CalendarDays, Calculator, GitCompare, Layers, PiggyBank, Search, ShieldAlert, Sparkles, TrendingDown } from 'lucide-react';
import { FormEvent, useRef } from 'react';
import { useAutoScroll } from '../design/marquee';
import { DealCard, StateMessage } from '../components/bits';
import { Countdown } from '../components/countdown';
import { HomeV5 } from '../components/home-v5';
import { SimpleHome } from '../f30/simple-home';
import { FeaturedDeals } from '../components/featured-deals';
import { TopDeals } from '../components/top-deals';
import { LiveDeals } from '../features/live-deals/live-deals';
import { CardGrid, V5DealCard } from '../components/v5';
import { useHomeDeals, useV5Meta } from '../lib/v5';
import { Button } from '../components/ui/button';
import { CountUp, Reveal, Spotlight } from '../fx/fx';
import { track } from '../lib/activity';
import { greeting, useDevice } from '../lib/device';
import { usePrefs } from '../lib/prefs';
import { useSession } from '../lib/session';
import { useTr } from '../lib/tr';
import { Ornament, StoreMark } from '../design/art';
import { HeroStage, StoreRing } from '../fx3d/home3d';
import { Later } from '../fx3d/Later';

export function HomePage() {
  const { client, user } = useSession();
  const { locale, t } = usePrefs();
  const tr = useTr();
  const navigate = useNavigate();
  // Homepage deal sections come from the live home-deals snapshot (2026-12-06), built
  // from the real Turso catalog every ~15 min — never the frozen 2026-11-18 demo
  // snapshot that /api/products/search still serves to legacy screens.
  const homeDeals = useHomeDeals();
  const v5meta = useV5Meta().data;
  const stores = useQuery({ queryKey: ['stores'], queryFn: () => client.stores(), enabled: !v5meta?.stores?.length });
  // Store chips come from the LIVE catalog meta (active stores with real products only — no empty placeholders).
  const storeChips = v5meta?.stores?.length
    ? [...v5meta.stores].filter((s) => s.products > 0).sort((a, b) => b.products - a.products).map((s) => ({ slug: s.slug, nameAr: s.nameAr, nameEn: s.nameEn, label: tr(`${s.products.toLocaleString('en')} منتج`, `${s.products.toLocaleString('en')} products`) }))
    : (stores.data?.items ?? []).map((s) => ({ slug: s.slug, nameAr: s.nameAr, nameEn: s.nameEn, label: t(`status.${s.adapterStatus}`) }));
  const hd = homeDeals.data;
  const hasRealTitle = (p: { titleAr?: string; titleEn?: string }) => {
    const s = String(p.titleAr || p.titleEn || '').trim();
    return s.length >= 10 && s.split(/\s+/).length >= 2;
  };
  const dropItems = hd?.drops ?? [];
  const newest = (hd?.newest ?? []).filter(hasRealTitle);
  const tickerItems = [...new Map([...(hd?.best ?? []), ...dropItems.map((d) => d.card), ...newest].map((p) => [p.id, p])).values()];
  const Arrow = locale === 'ar' ? ArrowLeft : ArrowRight;
  const device = useDevice();
  const tickerRef = useRef<HTMLDivElement>(null);
  useAutoScroll(tickerRef, 0.5, tickerItems.length > 0);

  function onSearch(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const q = String(new FormData(e.currentTarget).get('q') ?? '');
    track.search(q);
    void navigate({ to: '/search', search: { q } });
  }

  const highlights = [
    { icon: ShieldAlert, to: '/search', ar: 'كاشف الخصم المضروب', en: 'Fake-discount detector', dar: 'بنقارن "السعر قبل الخصم" بتاريخ السعر الحقيقي ونفضح التخفيض الوهمي.', den: 'We check the "was" price against real history and flag fake markdowns.' },
    { icon: TrendingDown, to: '/insights', ar: 'توقّع أحسن وقت للشراء', en: 'Best time to buy', dar: 'تحليل الاتجاه والقاع على 90 يوم يقولك تشتري دلوقتي ولا تستنى.', den: 'Trend and 90-day-low analysis tells you buy now or wait.' },
    { icon: GitCompare, to: '/compare', ar: 'قارن 4 منتجات', en: 'Compare 4 products', dar: 'جدول جنب بعض بيلوّن الأحسن في كل صف، ومعاه رسم أسعار مجمّع.', den: 'Side-by-side table that highlights the winner per row, plus an overlay chart.' },
    { icon: Calculator, to: '/tools', ar: 'حاسبة التقسيط والضريبة', en: 'Installments & VAT', dar: 'احسب القسط الشهري والفايدة الحقيقية وضريبة 14% في ثانية.', den: 'Monthly installment, true interest and 14% VAT in a second.' },
    { icon: PiggyBank, to: '/savings', ar: 'ميزانية ومتتبع توفير', en: 'Budget & savings', dar: 'حدد ميزانيتك الشهرية وشوف وفّرت قد إيه من كل صفقة.', den: 'Set a monthly budget and see what every deal saved you.' },
    { icon: Layers, to: '/collections', ar: 'مجموعات تشاركها', en: 'Shareable collections', dar: 'اعمل قايمة هدايا أو جهاز عروسة وشاركها بلينك أو QR.', den: 'Build a gift or wedding list and share it by link or QR.' },
  ];

  return (
    <div className="space-y-16">
      <SimpleHome />
      {/* 6.4 «صفقة العنقاء»: the living 3D phoenix stage (static art first, WebGL after idle on capable devices) */}
      <div className="space-y-5">
      <HeroStage />
      {/* BEST DEALS FIRST (2026-12-09): ranked by real evidence on the edge, first thing on the page */}
      <TopDeals />
      </div>
      {/* ⚡ LIVE DEALS (2026-12-09): pushed over a WebSocket the moment the hunter/edge detect a real drop */}
      <LiveDeals />
      <Later minHeight={44}>
      {/* TICKER — wrapper is always reserved so late catalog data cannot shift the page */}
      <div ref={tickerRef} className="ticker-wrap ds-marquee glass -mt-8 rounded-full py-2.5" style={{ minHeight: 44 }} aria-label={tr('شريط الأسعار', 'Price ticker')} aria-hidden={!tickerItems.length}>
          <div className="ticker text-sm">
            {[...tickerItems, ...tickerItems].map((p, i) => (
              <Link key={`${p.id}-${i}`} to="/p/$id" params={{ id: p.id }} className="flex items-center gap-2 whitespace-nowrap">
                <span className="font-semibold">{localized(locale, { ar: p.titleAr, en: p.titleEn })}</span>
                <span className="num">{formatEGP(p.bestOffer?.priceEgp ?? 0, locale)}</span>
                {p.bestOffer?.discountPct ? <span className="text-palm">▼ {Math.round(p.bestOffer.discountPct)}%</span> : null}
              </Link>
            ))}
          </div>
      </div>

      </Later>
      <Later minHeight={600}><FeaturedDeals /></Later>
      <Later minHeight={600}><HomeV5 /></Later>
      <Later minHeight={400}>

      {/* STATS (live catalog meta + home-deals snapshot, 2026-12-06) */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { v: (v5meta?.products ?? 0), l: tr('منتج من متاجر مصرية', 'products from Egyptian stores'), icon: BadgeCheck },
          { v: v5meta?.offers ?? 0, l: tr('عرض من المتاجر', 'store offers'), icon: Layers },
          { v: v5meta?.drops24 ?? 0, l: tr('نزول سعر آخر 24 ساعة', 'price drops in 24h'), icon: ShieldAlert },
          { v: hd?.stats.maxDiscountPct ?? 0, l: tr('أكبر خصم معلن دلوقتي', 'biggest claimed discount now'), icon: TrendingDown, pct: true },
        ].map((s, i) => (
          <Reveal key={s.l} delay={i * 80}>
            <Spotlight className="glass rounded-3xl p-5">
              <s.icon className="h-6 w-6 text-primary" />
              {s.v > 0 ? <p className="mt-3 min-h-9 text-3xl font-bold"><CountUp value={s.v} format={(n) => (s.pct ? `${n.toFixed(1)}%` : Math.round(n).toLocaleString(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en'))} /></p> : <p className="mt-3 flex h-9 items-center text-lg font-bold text-muted">{tr('لسه بنحسب ⏳', 'Calculating ⏳')}</p>}
              <p className="text-sm text-muted">{s.l}</p>
            </Spotlight>
          </Reveal>
        ))}
      </section>

      {/* CALENDAR COUNTDOWN (lazy below-the-fold query) */}
      <HomeCalendarSection Arrow={Arrow} />

      {/* REAL DROPS — biggest observed price drops in the last 24 h (drops table) */}
      {dropItems.length ? (
        <section>
          <SectionTitle icon={<TrendingDown className="h-5 w-5" />} title={tr('أكبر نزولات آخر 24 ساعة', 'Biggest drops in 24h')} to="/drops" more={tr('كل النزولات', 'All drops')} />
          <div className="deal-grid">
            {dropItems.map(({ card: p, drop }, i) => (
              <Reveal key={p.id} delay={(i % 3) * 90} className="relative">
                <span className="num absolute -top-3 start-4 z-20 rounded-full bg-palm px-2.5 py-1 text-xs font-extrabold text-white shadow-lg">▼ {Math.round(drop.pct)}%</span>
                <V5DealCard product={p} index={i + 3} />
              </Reveal>
            ))}
          </div>
        </section>
      ) : null}

      {/* NEWEST — latest captured offers */}
      {newest.length ? (
        <section>
          <SectionTitle icon={<Sparkles className="h-5 w-5" />} title={tr('أحدث العروض', 'Newest offers')} to="/hot" more={tr('كل الصفقات', 'All deals')} />
          <CardGrid items={newest} />
        </section>
      ) : null}

      {homeDeals.isLoading && !hd ? <StateMessage kind="loading" /> : null}

      <HomeSuspiciousSection />

      {/* HIGHLIGHTS */}
      <section>
        <SectionTitle icon={<Sparkles className="h-5 w-5" />} title={tr('مميزات بتفرق معاك', 'Features that matter')} to="/features" more={tr('كل الـ 106 ميزة', 'All 106 features')} />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {highlights.map((h, i) => (
            <Reveal key={h.to + i} delay={(i % 3) * 90}>
              <Link to={h.to as '/'} className="block h-full">
                <Spotlight className="glass lift h-full rounded-3xl p-6">
                  <span className="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-[var(--saffron)] to-[var(--palm)] text-white shadow-lg"><h.icon className="h-6 w-6" /></span>
                  <h3 className="mt-4 text-lg font-bold">{locale === 'ar' ? h.ar : h.en}</h3>
                  <p className="mt-2 text-sm leading-6 text-muted">{locale === 'ar' ? h.dar : h.den}</p>
                </Spotlight>
              </Link>
            </Reveal>
          ))}
        </div>
      </section>

      {/* STORES */}
      <section>
        <SectionTitle title={t('stores.title')} to="/stores" more={tr('مقارنة المتاجر', 'Compare stores')} />
        <p className="-mt-2 mb-4 max-w-3xl text-sm leading-6 text-muted">{t('stores.note')}</p>
        <StoreRing stores={storeChips} />
        <div className="flex flex-wrap gap-2">
          {storeChips.map((store) => (
            <Link key={store.slug} to="/search" search={{ store: store.slug }} className="glass lift inline-flex items-center gap-2 rounded-full py-2 pe-4 ps-2 text-sm">
              <StoreMark name={localized(locale, { ar: store.nameAr, en: store.nameEn })} slug={store.slug} size={24} />
              {localized(locale, { ar: store.nameAr, en: store.nameEn })}
              <span className="ms-2 text-xs text-muted">{store.label}</span>
            </Link>
          ))}
        </div>
      </section>

      {/* CTA */}
      <Reveal>
        <section className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-[#1c1915] to-[#3a2a12] p-8 text-[#f6f0e6] sm:p-12">
          <img src="/art/gold-banner-1024.webp" srcSet="/art/gold-banner-640.webp 640w, /art/gold-banner-1024.webp 1024w" sizes="(max-width: 768px) 100vw, 1024px" alt="" loading="lazy" decoding="async" width={1024} height={576} className="ds-banner-dark ds-dark-only" />
          <img src="/art/cta-night-1024.webp" srcSet="/art/cta-night-640.webp 640w, /art/cta-night-1024.webp 1024w" sizes="(max-width: 768px) 100vw, 1024px" alt="" loading="lazy" decoding="async" width={1024} height={576} className="ds-cta-img ds-light-only" />
          <div className="mesh opacity-60" aria-hidden="true" />
          <div className="relative flex flex-wrap items-center justify-between gap-6">
            <div className="max-w-xl">
              <h2 className="text-3xl font-bold">{tr('خلّي صفقة تراقب بدالك.', 'Let Safqa watch prices for you.')}</h2>
              <p className="mt-2 text-[#d9cdbb]">{tr('حط السعر اللي يناسبك، وأول ما المنتج يوصله هيوصلك تنبيه.', 'Set the price that works for you and get alerted the moment it gets there.')}</p>
            </div>
            <div className="flex gap-3">
              <Link to={user ? '/watchlist' : '/login'}><Button size="lg" className="shine"><Bell className="h-4 w-4" />{tr('فعّل التنبيهات', 'Turn on alerts')}</Button></Link>
              <Link to="/assistant"><Button size="lg" variant="outline" className="border-white/30 bg-white/10 text-white hover:bg-white/20"><Bot className="h-4 w-4" />{tr('اسأل المساعد', 'Ask the assistant')}</Button></Link>
            </div>
          </div>
        </section>
      </Reveal>
      </Later>
    </div>
  );
}

function HomeCalendarSection({ Arrow }: { Arrow: typeof ArrowLeft }) {
  const { client } = useSession();
  const { locale } = usePrefs();
  const tr = useTr();
  const calendar = useQuery({ queryKey: ['calendar'], queryFn: () => client.calendar() });
  const next = calendar.data?.items[0];
  if (!next) return null;
  return (
    <Reveal>
      <section className="page-hero relative overflow-hidden rounded-[2rem] border border-border p-6 sm:p-8">
        <img src="/art/gold-banner-1024.webp" srcSet="/art/gold-banner-640.webp 640w, /art/gold-banner-1024.webp 1024w" sizes="(max-width: 768px) 100vw, 1024px" alt="" loading="lazy" decoding="async" width={1024} height={576} className="ds-banner-dark ds-dark-only" />
        <img src="/art/season-1024.webp" srcSet="/art/season-640.webp 640w, /art/season-1024.webp 1024w" sizes="(max-width: 768px) 100vw, 1024px" alt="" loading="lazy" decoding="async" width={1024} height={576} className="ds-season-img ds-light-only" />
        <div className="mesh" aria-hidden="true" />
        <div className="relative flex flex-wrap items-center justify-between gap-6">
          <div>
            <p className="flex items-center gap-2 text-sm font-semibold text-primary"><CalendarDays className="h-4 w-4" />{tr('الموسم الجاي', 'Next sale season')}</p>
            <h2 className="mt-1 text-3xl font-bold">{locale === 'ar' ? next.nameAr : next.nameEn}</h2>
            <p className="mt-2 max-w-md text-sm text-muted">{tr('ابدأ راقب المنتجات من دلوقتي عشان تعرف لو الخصم ساعتها حقيقي.', 'Start watching products now so you can tell if the sale price is real.')}</p>
            <Link to="/calendar" className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-primary">{tr('التقويم كامل', 'Full calendar')} <Arrow className="h-4 w-4" /></Link>
          </div>
          <Countdown date={next.date} />
        </div>
      </section>
    </Reveal>
  );
}

function HomeSuspiciousSection() {
  const { client } = useSession();
  const { t } = usePrefs();
  const deals = useQuery({ queryKey: ['deals'], queryFn: () => client.deals() });
  if (!deals.data || deals.data.suspicious.length === 0) return null;
  return (
    <section>
      <SectionTitle icon={<ShieldAlert className="h-5 w-5 text-destructive" />} title={t('home.suspicious')} />
      <div className="deal-grid">
        {deals.data.suspicious.map((product, i) => (
          <Reveal key={`${product.id}-${product.bestOffer?.id}`} delay={(i % 3) * 90}><DealCard product={product} index={i + 6} /></Reveal>
        ))}
      </div>
    </section>
  );
}

export function SectionTitle({ title, icon, to, more }: { title: string; icon?: React.ReactNode; to?: string; more?: string }) {
  return (
    <div className="mb-5 flex items-end justify-between gap-3">
      <h2 className="ds-title min-w-0 flex-1 text-2xl font-bold">{icon ? <span className="text-primary">{icon}</span> : <Ornament className="h-5 w-5" />}{title}</h2>
      {to && more ? <Link to={to as '/'} className="text-sm font-semibold text-primary hover:underline">{more}</Link> : null}
    </div>
  );
}
