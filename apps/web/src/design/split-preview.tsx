// Tablet / wide-screen master–detail: the result grid on one side, the picked deal on the other.
// Uses only the card data already on screen (no extra API/D1 reads). Phones keep normal navigation.
import { formatEGP, localized } from '@safqa/shared';
import { Link } from '@tanstack/react-router';
import { ArrowLeft, ArrowRight, ExternalLink, X } from 'lucide-react';
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { RemoteThumb } from '../components/v5';
import { ScoreRing } from '../components/bits';
import { useDevice } from '../lib/device';
import { isV5Id, type V5Card } from '../lib/v5';
import { ProductThumb } from '../features/visuals';
import type { ProductCard } from '@safqa/shared';
import { usePrefs } from '../lib/prefs';
import { useTr } from '../lib/tr';
import { StoreMark } from './art';

export function useSplitMode() {
  const device = useDevice();
  const [w, setW] = useState(() => (typeof window === 'undefined' ? 0 : window.innerWidth));
  useEffect(() => { const on = () => setW(window.innerWidth); window.addEventListener('resize', on); return () => window.removeEventListener('resize', on); }, []);
  return device !== 'phone' && w >= 1000;
}

export function SplitResults({ items, children }: { items: (V5Card | ProductCard)[]; children: ReactNode }) {
  const split = useSplitMode();
  const [sel, setSel] = useState<string | null>(null);
  const pane = useRef<HTMLElement>(null);
  const picked = items.find((p) => p.id === sel) ?? null;
  useEffect(() => { if (sel && !items.some((p) => p.id === sel)) setSel(null); }, [items, sel]);
  useEffect(() => {
    if (!picked) return undefined;
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSel(null);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const i = items.findIndex((p) => p.id === sel);
        const n = items[Math.min(items.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)))];
        if (n && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement)) { e.preventDefault(); setSel(n.id); }
      }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [picked, items, sel]);
  if (!split) return <>{children}</>;
  const onClickCapture = (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    const a = (e.target as HTMLElement).closest('a[href*="/p/"], a[href*="/product/"]');
    const btn = (e.target as HTMLElement).closest('button');
    if (!a || btn) return;
    const id = decodeURIComponent(a.getAttribute('href')!.split(/\/p\/|\/product\//)[1]!.split(/[?#/]/)[0]!);
    if (!items.some((p) => p.id === id)) return;
    e.preventDefault(); e.stopPropagation();
    setSel(id);
    requestAnimationFrame(() => pane.current?.focus({ preventScroll: true }));
  };
  return (
    <div className={`ds-split ${picked ? 'has-pick' : ''}`}>
      <div className="min-w-0" onClickCapture={onClickCapture}>{children}</div>
      <aside ref={pane} tabIndex={-1} className="ds-split-pane" aria-live="polite" aria-label="Preview">
        {picked ? <Preview p={picked} onClose={() => setSel(null)} /> : <EmptyPane />}
      </aside>
    </div>
  );
}

function EmptyPane() {
  const tr = useTr();
  return (
    <div className="ds-card ds-empty grid h-full place-items-center p-8 text-center">
      <div>
        <p className="text-4xl" aria-hidden="true">👈</p>
        <p className="mt-2 font-bold">{tr('اختار منتج وشوف تفاصيله هنا', 'Pick a product to see it here')}</p>
        <p className="t-meta mt-1">{tr('من غير ما تسيب النتايج · ↑ ↓ للتنقل · Esc للإغلاق', 'Without leaving results · ↑ ↓ to move · Esc to close')}</p>
      </div>
    </div>
  );
}

function Preview({ p, onClose }: { p: V5Card | ProductCard; onClose: () => void }) {
  const { locale } = usePrefs();
  const tr = useTr();
  const o = p.bestOffer;
  const title = localized(locale, { ar: p.titleAr, en: p.titleEn });
  const Arrow = locale === 'ar' ? ArrowLeft : ArrowRight;
  if (!o) return null;
  const store = localized(locale, { ar: o.store.nameAr, en: o.store.nameEn });
  const save = o.listPriceEgp && o.listPriceEgp > o.priceEgp ? o.listPriceEgp - o.priceEgp : 0;
  return (
    <div key={p.id} className="ds-card ds-split-card spring-in p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="ds-store-line t-meta"><StoreMark name={store} slug={o.store.slug} size={20} /><span className="truncate font-semibold">{store}</span>{p.offerCount > 1 ? <span className="num">· {tr(`${p.offerCount} متاجر`, `${p.offerCount} stores`)}</span> : null}</p>
        <button type="button" onClick={onClose} className="btn btn-icon flex-none" aria-label={tr('اقفل المعاينة', 'Close preview')}><X className="h-4 w-4" /></button>
      </div>
      {'image' in p && p.image ? <RemoteThumb src={p.image} alt={title} slug={p.category?.slug} className="mt-3 w-full" priority /> : <ProductThumb id={p.id} slug={p.category?.slug} alt={title} className="mt-3 w-full" />}
      <h2 className="mt-3 text-lg font-bold leading-7">{title}</h2>
      <div className="mt-3 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="t-price !text-2xl">{formatEGP(o.priceEgp, locale)}</p>
          {save ? <p className="t-meta num mt-1"><span className="line-through">{formatEGP(o.listPriceEgp!, locale)}</span> · <span className="font-semibold text-palm">{tr('توفير', 'Save')} {formatEGP(save, locale)}</span></p> : null}
          {!o.inStock ? <p className="t-meta mt-1 text-destructive">{tr('خلصان دلوقتي', 'Out of stock now')}</p> : null}
        </div>
        <ScoreRing score={o.dealScore} />
      </div>
      <div className="mt-4 grid gap-2">
        <Link to={isV5Id(p.id) ? '/p/$id' : '/product/$id'} params={{ id: p.id }} className="btn btn-primary press w-full">{tr('صفحة المنتج كاملة', 'Full product page')} <Arrow className="h-4 w-4" /></Link>
        {o.url ? <a href={o.url} target="_blank" rel="noopener noreferrer nofollow" className="btn btn-secondary press w-full"><ExternalLink className="h-4 w-4" />{tr(`افتح في ${store}`, `Open at ${store}`)}</a> : null}
      </div>
    </div>
  );
}
