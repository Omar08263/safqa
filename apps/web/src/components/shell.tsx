import { Link, useNavigate, useRouterState } from '@tanstack/react-router';
import { TelegramFollowButton } from './telegram-follow';
import { sectionFor } from '../brand/tokens';
import { PriceFreshness } from './price-freshness';
import { Bell, Command, Menu, MoonStar, Search, Sun, Type, X } from 'lucide-react';
import { FormEvent, lazy, ReactNode, Suspense, useEffect, useRef, useState } from 'react';
import { allNav, primaryNav } from '../features/nav';
import { BackToTop, Logo, ScrollProgress } from '../fx/fx';
import { track } from '../lib/activity';
import { AppearanceEffect } from '../lib/appearance';
import { useLocal } from '../lib/local';
import { usePrefs } from '../lib/prefs';
import { scheduleDesignHydrate } from '../lib/design-sync';
import { useSession } from '../lib/session';
import { useTr } from '../lib/tr';
import { BASE_TITLE, titleFor } from '../lib/page-title';
import { useQuery } from '@tanstack/react-query';
import { CompareTray, InstallButton, OfflineBanner } from './chrome';
import { BottomNav, NavRail } from './bottom-nav';
import { MenuSheet } from './menu-sheet';
import { AppearanceMenu } from './appearance-picker';
import { NewsButton } from '../news/host';
import { NewBadge } from '../design/new-badge';
import { useAnyNew } from '../lib/news';
import { RemoteBanner } from './remote-banner';
import { OccasionLayer } from '../events/occasion';
import { Button } from './ui/button';
import { inApp } from '../lib/app-mode';
import { sget } from '../lib/safe-storage';

const WelcomeTour = lazy(() => import('./welcome').then((m) => ({ default: m.WelcomeTour })));
const WhatsNew = lazy(() => import('./whats-new').then((m) => ({ default: m.WhatsNew })));
const NewsHost = lazy(() => import('../news/host').then((m) => ({ default: m.NewsHost })));
const AgentsRuntime = lazy(() => import('./agents-runtime').then((m) => ({ default: m.AgentsRuntime })));
const SmartInstallBanner = lazy(() => import('./install-banner').then((m) => ({ default: m.SmartInstallBanner })));
const CommandPalette = lazy(() => import('./palette').then((m) => ({ default: m.CommandPalette })));
const ShortcutsDialog = lazy(() => import('./palette').then((m) => ({ default: m.ShortcutsDialog })));
const BOT_UA = /bot|crawl|spider|slurp|facebookexternalhit|whatsapp|telegram|preview|lighthouse/i;

export function Avatar({ name, size = 32 }: { name: string; size?: number }) {
  const [profile] = useLocal<{ avatar?: string }>('safqa.profile.v1', {});
  const picture = profile.avatar || sget('safqa.googlePicture');
  const initials = name.trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  return picture ? (
    <img src={picture} alt="" width={size} height={size} className="rounded-full object-cover ring-2 ring-primary/40" style={{ width: size, height: size }} referrerPolicy="no-referrer" decoding="async" />
  ) : (
    <span className="grid place-items-center rounded-full bg-gradient-to-br from-[var(--saffron)] to-[var(--palm)] text-xs font-bold text-white" style={{ width: size, height: size }}>{initials || '؟'}</span>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const tr = useTr();
  const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  const { locale, setLocale, theme, toggleTheme, setDesign, setTheme } = usePrefs();
  useEffect(() => { scheduleDesignHydrate((d, m) => { setDesign(d); setTheme(m); }); }, []);
  const { user, logout, client } = useSession();
  const navigate = useNavigate();
  const path = useRouterState({ select: (state) => state.location.pathname });
  // One <title> per route (pages that set their own — product, news, roadmap — are not in the table).
  useEffect(() => {
    const t = titleFor(path, locale === 'ar');
    if (t) document.title = t;
    else if (path === '/') document.title = BASE_TITLE;
  }, [path, locale]);
  const firstPath = useRef(path);
  // Each section has its own hue (packages/brand/tokens.json → data-section on <html>).
  useEffect(() => {
    document.documentElement.dataset.section = sectionFor(path);
  }, [path]);
  const [palette, setPalette] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  const [menu, setMenu] = useState(false);
  const [userMenu, setUserMenu] = useState(false);
  const [idleReady, setIdleReady] = useState(false);
  useEffect(() => {
    if (typeof navigator !== 'undefined' && BOT_UA.test(navigator.userAgent)) return undefined;
    const t = window.setTimeout(() => setIdleReady(true), 8000);
    return () => window.clearTimeout(t);
  }, []);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const anyNew = useAnyNew();
  const alerts = useQuery({ queryKey: ['alerts'], queryFn: () => client.alerts(), enabled: Boolean(user) });
  const unread = (alerts.data?.items ?? []).filter((a) => !a.read).length;

  useEffect(() => track.visit(), []);
  // SEO: one canonical per page (index.html ships the homepage canonical; without this every route claimed to be the homepage).
  useEffect(() => { let l = document.querySelector<HTMLLinkElement>('link[rel="canonical"]'); if (!l) { l = document.createElement('link'); l.rel = 'canonical'; document.head.appendChild(l); } l.href = `https://safqaeg.pages.dev${path === '/' ? '/' : path.replace(/\/$/, '')}`; }, [path]);
  useEffect(() => {
    setMenu(false);
    setUserMenu(false);
    window.scrollTo({ top: 0 });
  }, [path]);

  // Global keyboard shortcuts.
  useEffect(() => {
    let g = false;
    let gTimer = 0;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette((o) => !o);
        return;
      }
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (g) {
        g = false;
        const hit = allNav.find((n) => n.key === e.key.toLowerCase());
        if (hit) {
          e.preventDefault();
          void navigate({ to: hit.to as '/' });
        }
        return;
      }
      if (e.key === '/') {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === '?') setShortcuts(true);
      else if (e.key === 'T') toggleTheme();
      else if (e.key === 'L') setLocale(locale === 'ar' ? 'en' : 'ar');
      else if (e.key === 'g') {
        g = true;
        window.clearTimeout(gTimer);
        gTimer = window.setTimeout(() => (g = false), 1200);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [locale, navigate, setLocale, toggleTheme]);

  function onSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const q = String(data.get('q') ?? '');
    track.search(q);
    void navigate({ to: '/search', search: { q } });
  }

  const label = (n: { ar: string; en: string }) => (locale === 'ar' ? n.ar : n.en);

  return (
    <div className="min-h-screen" style={{ paddingBottom: 'var(--bottom-bar, 0px)' }}>
      <AppearanceEffect />
      <ScrollProgress />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:start-3 focus:top-3 focus:z-[100] focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground">{tr('تخطّى للمحتوى', 'Skip to content')}</a>
      <RemoteBanner />
      <OfflineBanner />
      <header className="ds-brand no-print sticky top-0 z-30 border-b border-border/70 bg-background/75 backdrop-blur-xl">
        <div className="ds-container flex items-center gap-3 py-3">
          <Link to="/" className="flex-none" data-tour="logo" aria-label="Safqa">
            <Logo size={38} sub={tr('ذكاء الأسعار في مصر', 'Price intelligence for Egypt')} />
          </Link>
          <form onSubmit={onSearch} className="not-phone min-w-0 flex-1" data-tour="search" role="search">
            <div className="relative mx-auto max-w-md">
              <input ref={searchRef} name="q" aria-label={tr('ابحث عن منتج', 'Search products')} placeholder={coarse ? tr('ابحث عن منتج…', 'Search products…') : tr('ابحث عن منتج… (اضغط /)', 'Search products… (press /)')} className="search-input h-10 w-full rounded-full border border-border bg-card/80 px-4 pe-16 text-sm outline-none transition focus:border-primary focus:ring-4 focus:ring-primary/15" />
              <button type="button" onClick={() => setPalette(true)} className="kbd-hint absolute end-1.5 top-1/2 flex -translate-y-1/2 items-center gap-1 rounded-full border border-border px-2 py-1 text-xs text-muted" aria-label={tr('لوحة الأوامر', 'Command palette')}>
                <Command className="h-3 w-3" />K
              </button>
            </div>
          </form>
          <nav className="only-desktop items-center gap-0.5 text-sm" data-tour="nav" aria-label={tr('القائمة الرئيسية', 'Main')}>
            {primaryNav.slice(1).map((n) => (
              <Link key={n.to} to={n.to as '/'} data-section={sectionFor(n.to)} className={`relative whitespace-nowrap rounded-full px-3 py-1.5 transition ${path.startsWith(n.to) ? 'bg-accent font-semibold text-foreground' : 'text-muted hover:text-foreground'}`} aria-current={path.startsWith(n.to) ? 'page' : undefined}>
                {label(n)}
              </Link>
            ))}
          </nav>
          <div className="ms-auto flex items-center gap-1" data-tour="prefs">
            <button type="button" className="only-phone h-11 w-11 place-items-center rounded-full hover:bg-accent" onClick={() => setPalette(true)} aria-label={tr('دوّر على منتج', 'Search products')} title={tr('دوّر على منتج', 'Search products')}><Search className="h-[18px] w-[18px]" /></button>
            <Button variant="ghost" size="sm" onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')} aria-label={locale === 'ar' ? 'EN — English' : 'ع — العربية'}>{locale === 'ar' ? 'EN' : 'ع'}</Button>
            <AppearanceMenu>
              <Type className="h-4 w-4" />
            </AppearanceMenu>
            <button type="button" onClick={toggleTheme} className="hidden h-9 w-9 place-items-center rounded-full hover:bg-accent min-[400px]:grid" aria-label={theme === 'dark' ? tr('الوضع النهاري', 'Light mode') : tr('الوضع الليلي', 'Dark mode')}>
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <MoonStar className="h-4 w-4" />}
            </button>
            <NewsButton />
            {user ? (
              <Link to="/alerts" className="relative grid h-9 w-9 place-items-center rounded-full hover:bg-accent" aria-label={tr('التنبيهات', 'Alerts')}>
                <Bell className="h-4 w-4" />
                {unread > 0 ? <span className="absolute -end-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-xs font-bold text-white">{unread}</span> : null}
              </Link>
            ) : null}
            <div className="relative" data-tour="account">
              {user ? (
                <button type="button" onClick={() => setUserMenu(!userMenu)} className="flex items-center gap-2 rounded-full p-0.5 hover:bg-accent" aria-label={tr('حسابي', 'Account menu')} aria-haspopup="menu" aria-expanded={userMenu}>
                  <Avatar name={user.name} />
                </button>
              ) : (
                <Link to="/login"><Button size="sm" className="shine">{tr('دخول', 'Sign in')}</Button></Link>
              )}
              {userMenu && user ? (
                <div className="glass page-enter absolute end-0 top-11 z-40 w-56 rounded-2xl bg-card p-2 text-sm shadow-2xl" role="menu">
                  <p className="px-3 py-2 font-semibold">{user.name}<span className="block truncate text-xs font-normal text-muted">{user.email}</span></p>
                  {['/dashboard', '/profile', '/watchlist', '/collections', '/achievements', '/settings'].map((to) => {
                    const n = allNav.find((x) => x.to === to);
                    return n ? (
                      <Link key={to} to={to as '/'} className="flex items-center gap-2 rounded-xl px-3 py-2 hover:bg-accent" role="menuitem"><n.icon className="h-4 w-4 text-primary" />{label(n)}</Link>
                    ) : null;
                  })}
                  <button type="button" className="w-full rounded-xl px-3 py-2 text-start text-destructive hover:bg-accent" onClick={() => void logout()}>{tr('الخروج', 'Sign out')}</button>
                </div>
              ) : null}
            </div>
            <button type="button" className="not-desktop h-9 w-9 place-items-center rounded-full hover:bg-accent" onClick={() => setMenu(!menu)} aria-label={tr('القائمة', 'Menu')} aria-expanded={menu} style={{ position: 'relative' }}>
              {menu ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
              {anyNew && !menu ? <NewBadge variant="dot" className="nb-dot--abs" /> : null}
            </button>
          </div>
        </div>
      </header>

      <MenuSheet open={menu} onClose={() => setMenu(false)} />
      <NavRail />
      <main id="main" className="rail-pad ds-container min-h-[100svh] py-6 sm:py-8">
        <OccasionLayer />
        <div key={path} className={path === firstPath.current ? undefined : "page-enter"}>{children}</div>
      </main>

      {inApp ? (
        // inside the app: no website footer (the tab bar and «المزيد» menu are the navigation) — just legal + freshness
        <footer className="app-footer rail-pad no-print mt-10 border-t border-border/60 pb-4 pt-4">
          <div className="flex justify-center pb-2"><PriceFreshness compact /></div>
          <p className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs text-muted">
            <Link to="/privacy" className="py-2">{tr('الخصوصية', 'Privacy')}</Link>
            <Link to="/terms" className="py-2">{tr('الشروط', 'Terms')}</Link>
            <Link to="/status" className="py-2">{tr('حالة الأنظمة', 'Status')}</Link>
            <Link to="/whats-new" className="py-2">{tr('إيه الجديد', "What's new")}</Link>
          </p>
        </footer>
      ) : (
      <footer className="rail-pad no-print mt-16 border-t border-border/70 bg-card/40">
        <div className="ds-container grid gap-8 py-10 md:grid-cols-[1.2fr_2fr]">
          <div>
            <Logo size={44} />
            <p className="mt-3 max-w-sm text-sm leading-6 text-muted">{tr('صفقة بتتابع أسعار المتاجر المصرية، بتكشف الخصومات المضخّمة، وبتقولك إمتى تشتري.', 'Safqa tracks Egyptian store prices, exposes inflated discounts, and tells you when to buy.')}</p>
            <div className="mt-4 flex flex-wrap gap-2"><InstallButton /><TelegramFollowButton compact /><Button variant="outline" size="sm" onClick={() => setShortcuts(true)}>{tr('اختصارات الكيبورد', 'Keyboard shortcuts')} <kbd className="text-xs">?</kbd></Button></div>
          </div>
          <ul className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
            {allNav.map((n) => (
              <li key={n.to}><Link to={n.to as '/'} className="text-muted hover:text-foreground">{label(n)}</Link></li>
            ))}
          </ul>
        </div>
        <div className="flex justify-center pb-3"><PriceFreshness compact /></div>
        <p className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 pb-3 text-xs text-muted">
          <a href="/privacy.html" className="hover:text-foreground">{tr('سياسة الخصوصية', 'Privacy Policy')}</a>
          <Link to="/privacy" className="hover:text-foreground">{tr('الخصوصية داخل الموقع', 'In-app privacy')}</Link>
          <a href="/terms.html" className="hover:text-foreground">{tr('الشروط والأحكام', 'Terms of Service')}</a>
          <Link to="/terms" className="hover:text-foreground">{tr('قواعد المجتمع', 'Community rules')}</Link>
          <Link to="/community" className="hover:text-foreground">{tr('مجتمع صفقة', 'Safqa community')}</Link>
          <Link to="/pay" className="hover:text-foreground">{tr('الباقات والدفع', 'Plans & payment')}</Link>
          <Link to="/status" className="hover:text-foreground">{tr('🟢 حالة الأنظمة', '🟢 Status')}</Link>
          <Link to="/roadmap" className="hover:text-foreground">{tr('خارطة صفقة', 'Roadmap')}</Link>
          <Link to="/systems" className="hover:text-foreground">{tr('أنظمة مفتوحة المصدر', 'Open-source systems')}</Link>
          <a href="mailto:rxcc@agentmail.to" className="hover:text-foreground">rxcc@agentmail.to</a>
        </p>
        <p className="pb-6 text-center text-xs text-muted">© 2026 Safqa · {tr('صُنع في مصر', 'Made in Egypt')} 🇪🇬</p>
      </footer>
      )}

      <BottomNav onMore={() => setMenu((m) => !m)} moreOpen={menu} />

      <CompareTray />
      <BackToTop label={tr('لفوق', 'Back to top')} />
      <Suspense fallback={null}>
        {palette ? <CommandPalette open={palette} onOpenChange={setPalette} /> : null}
        {shortcuts ? <ShortcutsDialog open={shortcuts} onOpenChange={setShortcuts} /> : null}
        <WelcomeTour />
        {idleReady ? <WhatsNew /> : null}
        <NewsHost />
        {idleReady ? <AgentsRuntime /> : null}
        <SmartInstallBanner />
      </Suspense>
    </div>
  );
}
