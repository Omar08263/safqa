import { formatEGP, localized } from '@safqa/shared';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { ArrowLeft, ArrowRight, BadgeCheck, Bell, Bot, CalendarDays, Calculator, GitCompare, Layers, Medal, PiggyBank, Search, ShieldAlert, Sparkles, TrendingDown } from 'lucide-react';
import { FormEvent, useRef } from 'react';
import { useAutoScroll } from '../design/marquee';
import { DealCard, StateMessage } from '../components/bits';
import { Countdown } from '../components/countdown';
import { HomeV5 } from '../components/home-v5';
import { SimpleHome } from '../f30/simple-home';
import { FeaturedDeals } from '../components/featured-deals';
import { CardGrid, V5DealCard } from '../components/v5';
import { useHomeDeals, useV5Meta } from '../lib/v5';
import { PriceFreshness } from '../components/price-freshness';
import { Button } from '../components/ui/button';
import { features } from '../features/registry';
import { ProductThumb } from '../features/visuals';
import { CountUp, Reveal, Spotlight } from '../fx/fx';
import { track } from '../lib/activity';
import { greeting, useDevice } from '../lib/device';
import { usePrefs } from '../lib/prefs';
import { useSession } from '../lib/session';
import { useTr } from '../lib/tr';
import { HeroArt, Lattice, Ornament, StoreMark } from '../design/art';

export function HomePage() {
  const { client, user } = useSession();
  const { locale, t } = usePrefs();
  const tr = useTr();
  const navigate = useNavigate();
  const deals = useQuery({ queryKey: ['deals'], queryFn: () => client.deals() });
  const calendar = useQuery({ queryKey: ['calendar'], queryFn: () => client.calendar() });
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
  const cleanBest = (hd?.best ?? []).filter(hasRealTitle);
  const top = (cleanBest.length ? cleanBest : (hd?.best ?? [])).slice(0, 3);
  const dropItems = hd?.drops ?? [];
  const newest = (hd?.newest ?? []).filter(hasRealTitle);
  const tickerItems = [...new Map([...(hd?.best ?? []), ...dropItems.map((d) => d.card), ...newest].map((p) => [p.id, p])).values()];
  const next = calendar.data?.items[0];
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
      {/* HERO */}
      <section className="bleed relative -mt-8 overflow-hidden px-4 pb-6 pt-10 sm:pt-16">
        <div className="mesh" aria-hidden="true" />
        <div className="grid-bg pointer-events-none absolute inset-0" aria-hidden="true" />
        <Lattice className="ds-hero-lattice" />
        {device === 'phone' ? (<><HeroArt className="ds-hero-mobile-art ds-light-only" /><img src="/art/gold-hero-480.webp" alt="" decoding="async" loading="lazy" fetchPriority="low" width={480} height={480} className="ds-gold-hero is-mobile ds-dark-only" /></>) : null}
        <div className="relative mx-auto grid max-w-[var(--layout-max)] items-center gap-10 grid-cols-[minmax(0,1fr)] md:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
          <div className="relative">
            <span className="glass inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold">
                <span className="pulse-dot h-2 w-2 rounded-full bg-[var(--palm)] text-[var(--palm)]" />
                {/* 2026-12-04 (counter race fix): the badge shows a number ONLY from real meta
                    (seeded from this device's last good meta — see useV5Meta). It must never
                    fall back to the bundled snapshot count (229) while meta is in flight;
                    until a real count exists, neutral text without any number. */}
                {v5meta?.products ? tr(`بنتابع ${v5meta.products.toLocaleString('en')} منتج و${(v5meta.offers ?? 0).toLocaleString('en')} عرض في ${(v5meta.stores ?? []).filter((s) => s.products).length} متاجر مصرية`, `Tracking ${v5meta.products.toLocaleString('en')} products and ${(v5meta.offers ?? 0).toLocaleString('en')} offers across ${(v5meta.stores ?? []).filter((s) => s.products).length} Egyptian stores`) : tr('بنتابع أسعار المنتجات في متاجر مصرية', 'Tracking product prices across Egyptian stores')}
              </span>
              <PriceFreshness className="ms-2 mt-2 sm:mt-0" />
            <p className="mt-5 text-[15px] font-semibold text-muted" data-testid="greeting">
                {(() => {
                  const g = greeting();
                  const name = user?.name && !/demo/i.test(user.name) ? `، ${user.name.split(' ')[0]}` : '';
                  return tr(`${g.ar}${name} ${g.emoji} · خلّينا نلاقيلك صفقة النهارده`, `${g.en} ${g.emoji} · let's find today's deal`);
                })()}
              </p>
            <h1 className="mt-2 text-4xl font-bold leading-[1.15] sm:text-6xl">
                <span className="text-gradient">{tr('اعرف السعر العادل', 'Know the fair price')}</span>
                <br />
                {tr('قبل ما تدفع جنيه.', 'before you pay a pound.')}
              </h1>
            <p className="mt-5 max-w-xl text-lg leading-8 text-muted">{t('home.lede')}</p>
            <form onSubmit={onSearch} className="glass mt-7 flex max-w-xl items-center gap-2 rounded-full p-1.5 ps-4 shadow-xl">
                <Search className="h-5 w-5 text-muted" />
                <input name="q" enterKeyHint="search" aria-label={tr('ابحث', 'Search')} placeholder={tr('جرّب: آيفون، بلايستيشن، سماعة…', 'Try: iPhone, PlayStation, headphones…')} className="h-11 min-w-0 flex-1 bg-transparent outline-none" />
                {/* min-w-0: the input no longer pushes «دوّر» off the edge at 360–390px */}
                <Button type="submit" size="lg" className="shine">{tr('دوّر', 'Search')}</Button>
              </form>
              <div className="mt-3 flex flex-wrap gap-2 text-xs">
                {[tr('آيفون', 'iPhone'), tr('بلايستيشن', 'PlayStation'), tr('سماعات', 'headphones'), tr('غسالة', 'washer')].map((q) => (
                  <Link key={q} to="/search" search={{ q }} className="rounded-full border border-border bg-card/70 px-3 py-1 hover:border-primary">{q}</Link>
                ))}
              </div>
            <div className="mt-8 flex flex-wrap gap-3">
                <Link to={user ? '/dashboard' : '/login'}><Button size="lg">{user ? tr('لوحة التحكم', 'My dashboard') : tr('ابدأ مجانًا', 'Start free')} <Arrow className="h-4 w-4" /></Button></Link>
                <Link to="/features"><Button size="lg" variant="outline"><Sparkles className="h-4 w-4 text-primary" /> {tr(`شوف الـ ${features.length} ميزة`, `See all ${features.length} features`)}</Button></Link>
              </div>
          </div>
          {/* floating live cards */}
          {device !== 'phone' ? (
            <div className="ds-hero-side relative hidden md:block" aria-hidden="true">
              <HeroArt className="ds-hero-big ds-light-only mx-auto" />
              <img src="/art/gold-hero-720.webp" srcSet="/art/gold-hero-480.webp 480w, /art/gold-hero-720.webp 720w" sizes="(max-width: 1100px) 40vw, 480px" alt="" decoding="async" fetchPriority="low" width={720} height={720} className="ds-gold-hero ds-dark-only" />
            </div>
          ) : null}
        </div>
      </section>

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

      <FeaturedDeals />
      <HomeV5 />

      {/* STATS (live catalog meta + home-deals snapshot, 2026-12-06) */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { v: v5meta?.products ?? 0, l: tr('منتج من متاجر مصرية', 'products from Egyptian stores'), icon: BadgeCheck },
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

      {/* TOP 3 — biggest proven real discounts (price <= own 30-day median) */}
      {top.length ? (
        <section>
          <SectionTitle icon={<Medal className="h-5 w-5" />} title={tr('أحسن 3 صفقات النهارده', "Today's top 3 deals")} to="/hot" more={tr('كل الصفقات', 'All deals')} />
          <div className="deal-grid">
            {top.map((p, i) => (
              <Reveal key={p.id} delay={i * 100} className="relative">
                <span className="absolute -top-3 start-4 z-20 grid h-9 w-9 place-items-center rounded-full text-lg shadow-lg" style={{ background: ['#f0b429', '#cbd5e1', '#d4935a'][i] }}>{i + 1}</span>
                <V5DealCard product={p} index={i} />
              </Reveal>
            ))}
          </div>
        </section>
      ) : null}

      {/* CALENDAR COUNTDOWN */}
      {next ? (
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
      ) : null}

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

      {deals.data && deals.data.suspicious.length > 0 ? (
        <section>
          <SectionTitle icon={<ShieldAlert className="h-5 w-5 text-destructive" />} title={t('home.suspicious')} />
          <div className="deal-grid">
            {deals.data.suspicious.map((product, i) => (
              <Reveal key={`${product.id}-${product.bestOffer?.id}`} delay={(i % 3) * 90}><DealCard product={product} index={i + 6} /></Reveal>
            ))}
          </div>
        </section>
      ) : null}

      {/* HIGHLIGHTS */}
      <section>
        <SectionTitle icon={<Sparkles className="h-5 w-5" />} title={tr('مميزات بتفرق معاك', 'Features that matter')} to="/features" more={tr(`كل الـ ${features.length} ميزة`, `All ${features.length} features`)} />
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
    </div>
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
