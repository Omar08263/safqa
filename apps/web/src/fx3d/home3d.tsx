// Safqa 6.4 «صفقة العنقاء» — the 3D home: a living phoenix stage + a 3D store ring.
import { localized } from '@safqa/shared';
import { Link, useNavigate } from '@tanstack/react-router';
import { Search } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { StoreMark } from '../design/art';
import { CountUp } from '../fx/fx';
import { track } from '../lib/activity';
import { greeting } from '../lib/device';
import { usePrefs } from '../lib/prefs';
import { useSession } from '../lib/session';
import { useTr } from '../lib/tr';
import { catalogProducts, useV5Meta } from '../lib/v5';
import { canMotion } from './capable';
import { Stage3D } from './Stage3D';

export function HeroStage() {
  const tr = useTr();
  const { user } = useSession();
  const navigate = useNavigate();
  const meta = useV5Meta().data;
  const storesN = (meta?.stores ?? []).filter((s) => s.products).length;
  const g = greeting();
  const name = user?.name && !/demo/i.test(user.name) ? `، ${user.name.split(' ')[0]}` : '';
  function onSearch(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const q = String(new FormData(e.currentTarget).get('q') ?? '').trim();
    if (!q) return;
    track.search(q);
    void navigate({ to: '/search', search: { q } });
  }
  return (
    <section className="s3d-hero bleed" data-qa="hero-3d" aria-labelledby="hero-h">
      <div className="s3d-sky" aria-hidden="true" />
      <Stage3D />
      <div className="s3d-copy">
        <p className="s3d-badge">
          <span className="pulse-dot h-2 w-2 rounded-full bg-[var(--palm)] text-[var(--palm)]" />
          {meta?.products
            ? <>{tr('بنتابع', 'Tracking')} <b className="num"><CountUp value={catalogProducts(meta)} /></b> {tr(`منتج في ${storesN} متجر`, `products in ${storesN} stores`)}</>
            : tr('بنتابع أسعار متاجر مصر لحظة بلحظة', 'Tracking Egyptian store prices live')}
        </p>
        <p className="s3d-greet" data-testid="greeting">{tr(`${g.ar}${name} ${g.emoji}`, `${g.en} ${g.emoji}`)}</p>
        <h1 id="hero-h" className="s3d-title"><span className="s3d-gold">{tr('اعرف السعر العادل', 'Know the fair price')}</span><br />{tr('قبل ما تدفع جنيه.', 'before you pay a pound.')}</h1>
        <form onSubmit={onSearch} className="s3d-search" role="search">
          <Search className="h-4 w-4 shrink-0 opacity-70" aria-hidden="true" />
          <input name="q" enterKeyHint="search" aria-label={tr('ابحث', 'Search')} placeholder={tr('آيفون، بلايستيشن، غسالة…', 'iPhone, PlayStation…')} />
          <button type="submit">{tr('دوّر', 'Search')}</button>
        </form>
      </div>
    </section>
  );
}

/** 3D store carousel: stores on a slowly turning gold ring; drag / swipe to spin, tap to open the store. */
export function StoreRing({ stores }: { stores: { slug: string; nameAr: string; nameEn: string; label: string }[] }) {
  const { locale } = usePrefs();
  const tr = useTr();
  const ring = useRef<HTMLDivElement>(null);
  const items = stores.slice(0, 12);
  const [still] = useState(() => !canMotion());
  useEffect(() => {
    const el = ring.current; if (!el || still || items.length < 3) return;
    let a = 0, v = 0.08, drag = false, lx = 0, raf = 0, vis = false;
    const io = new IntersectionObserver(([e]) => { vis = !!e?.isIntersecting; if (vis && !raf) raf = requestAnimationFrame(tick); }, { threshold: 0.05 });
    io.observe(el);
    function tick() { raf = 0; if (!vis || document.hidden) return; if (!drag) { a += v; v += (0.08 - v) * 0.02; } el!.style.setProperty('--a', `${a.toFixed(2)}deg`); raf = requestAnimationFrame(tick); }
    const down = (e: PointerEvent) => { drag = true; lx = e.clientX; };
    const move = (e: PointerEvent) => { if (!drag) return; const d = e.clientX - lx; lx = e.clientX; a += d * 0.35; v = d * 0.35; };
    const up = () => { drag = false; };
    el.addEventListener('pointerdown', down, { passive: true }); window.addEventListener('pointermove', move, { passive: true }); window.addEventListener('pointerup', up, { passive: true });
    return () => { cancelAnimationFrame(raf); io.disconnect(); el.removeEventListener('pointerdown', down); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  }, [still, items.length]);
  if (items.length < 3) return null;
  const step = 360 / items.length;
  return (
    <div className={`s3d-ring-wrap ${still ? 'is-still' : ''}`} aria-label={tr('المتاجر', 'Stores')}>
      <div ref={ring} className="s3d-ring" style={{ ['--n' as string]: items.length }}>
        {items.map((s, i) => (
          <Link key={s.slug} to="/search" search={{ store: s.slug }} className="s3d-ring-item" style={{ ['--i' as string]: i, transform: `rotateY(${i * step}deg) translateZ(var(--r))` }}>
            <StoreMark name={localized(locale, { ar: s.nameAr, en: s.nameEn })} slug={s.slug} size={30} />
            <b>{localized(locale, { ar: s.nameAr, en: s.nameEn })}</b>
            <span>{s.label}</span>
          </Link>
        ))}
      </div>
      <div className="s3d-ring-floor" aria-hidden="true" />
    </div>
  );
}
