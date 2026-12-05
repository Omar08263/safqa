// Clean "product not found" state (2026-12-05): a deleted product or stale link
// must read as a plain not-found with a way forward — never as a server outage
// (Omar's permanent rule: no «سيرفر غير متاح»-style message on any page).
import { Link } from '@tanstack/react-router';
import { Illustration } from './illustrations';
import { useTr } from '../lib/tr';

export function ProductNotFound() {
  const tr = useTr();
  return (
    <div className="rounded-3xl border border-dashed border-border p-8 text-center">
      <Illustration kind="search" title="" size={150} />
      <p className="mt-2 font-bold">{tr('المنتج ده مش موجود', 'This product does not exist')}</p>
      <p className="t-meta mt-1">{tr('ممكن يكون اتشال من المتاجر أو الرابط قديم — جرّب تدوّر على منتج تاني.', 'It may have been removed from stores, or the link is old — try searching for another product.')}</p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <Link to="/" className="press rounded-full bg-primary px-4 py-2 text-sm font-bold text-primary-foreground">{tr('الرئيسية', 'Home')}</Link>
        <Link to="/search" className="press rounded-full border border-border bg-card px-4 py-2 text-sm font-bold">{tr('ابحث عن منتج', 'Search products')}</Link>
      </div>
    </div>
  );
}
