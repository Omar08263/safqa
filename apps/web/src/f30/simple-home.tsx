// #30 elderly mode: four big, plain actions at the top of Home (no carousels, no motion).
import { Link } from '@tanstack/react-router';
import { useBig } from '../components/appearance-picker';
import { useTr } from '../lib/tr';

export function SimpleHome() {
  const tr = useTr(); const big = useBig();
  if (!big) return null;
  const items = [
    { to: '/search', e: '🔎', ar: 'دوّر على منتج', en: 'Search a product' },
    { to: '/hot', e: '🔥', ar: 'أحسن العروض النهارده', en: "Today's best deals" },
    { to: '/watchlist', e: '👀', ar: 'المنتجات اللي براقبها', en: 'My watchlist' },
    { to: '/help', e: '🙋', ar: 'مساعدة', en: 'Help' },
  ];
  return (
    <section aria-label={tr('اختصارات سهلة', 'Simple shortcuts')} className="grid grid-cols-1 gap-3 sm:grid-cols-2" data-qa="simple-home">
      {items.map((x) => (
        <Link key={x.to} to={x.to as never} className="flex items-center gap-4 rounded-3xl border-2 border-border bg-card p-5 text-xl font-bold hover:border-primary">
          <span className="text-4xl" aria-hidden="true">{x.e}</span>{tr(x.ar, x.en)}
        </Link>
      ))}
    </section>
  );
}
