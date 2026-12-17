// #27/#28 follow buttons, #14 store ratings widgets.
import { Star, UserCheck, UserPlus } from 'lucide-react';
import { createContext, type ReactNode, useContext } from 'react';
import { useState } from 'react';
import { useToast } from '../fx/fx';
import { signedInToBackend } from '../lib/edge';
import { useTr } from '../lib/tr';
import { type FollowKind, rateStore, useFollowCount, useFollowCounts, useMyFollows, useStoreRatings, useToggleFollow } from './api';
import { useQueryClient } from '@tanstack/react-query';

const FollowCountsCtx = createContext<Record<string, Record<string, number>> | null>(null)
export function FollowCountsProvider({ kind, children }: { kind: FollowKind; children: ReactNode }) {
  const q = useFollowCounts(kind);
  return <FollowCountsCtx.Provider value={{ [kind]: q.data?.counts ?? {} }}>{children}</FollowCountsCtx.Provider>;
}

export function FollowButton({ kind, target, label, compact = false }: { kind: FollowKind; target: string; label?: string; compact?: boolean }) {
  const tr = useTr(); const toast = useToast();
  const batch = useContext(FollowCountsCtx);
  const batched = batch != null && kind in batch;
  const mine = useMyFollows(); const count = useFollowCount(kind, target, !batched); const t = useToggleFollow();
  const on = Boolean(mine.data?.items.some((x) => x.kind === kind && x.target === target));
  const n = batched ? (batch?.[kind]?.[target] ?? 0) : (count.data?.followers ?? 0);
  const click = () => {
    if (!signedInToBackend()) { toast(tr('سجّل دخول الأول عشان تتابع', 'Sign in to follow'), 'info'); return; }
    t.mutate({ kind, target }, {
      onSuccess: (r) => toast(r.following ? (label ? tr(`بقيت متابع ${label} — عروضه هتظهرلك في «متابعاتي»`, `Following ${label}`) : tr('بقيت متابع ✓', 'Following ✓')) : tr('لغيت المتابعة', 'Unfollowed'), 'success'),
      onError: (e: Error) => toast(e.message, 'error'),
    });
  };
  return (
    <button type="button" onClick={click} disabled={t.isPending} aria-pressed={on} data-qa={`follow-${kind}`}
      className={`press inline-flex items-center gap-1.5 rounded-full border font-bold ${compact ? 'px-3 py-1 text-xs' : 'px-4 py-2 text-sm'} ${on ? 'border-transparent bg-foreground text-background' : 'border-border bg-card'}`}>
      {on ? <UserCheck className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
      {on ? tr('متابَع', 'Following') : tr('تابع', 'Follow')}{label ? <bdi className="max-w-[9rem] truncate">{label}</bdi> : null}
      {n > 0 ? <bdi className="num opacity-70">{n.toLocaleString('en-US')}</bdi> : null}
    </button>
  );
}

export function Stars({ v, size = 'h-3.5 w-3.5' }: { v: number; size?: string }) {
  return <span className="inline-flex" aria-label={`${v} / 5`}>{[1, 2, 3, 4, 5].map((i) => <Star key={i} className={`${size} ${i <= Math.round(v) ? 'fill-[var(--saffron)] text-[var(--saffron)]' : 'text-muted/40'}`} />)}</span>;
}

/** Aggregate cell for the stores table: real ratings only; «لسه مفيش تقييمات» otherwise. */
export function StoreRatingCell({ store }: { store: string }) {
  const tr = useTr(); const q = useStoreRatings();
  const r = q.data?.items.find((x) => x.store === store);
  if (!r) return <span className="text-xs text-muted">{tr('لسه مفيش تقييمات', 'No ratings yet')}</span>;
  const avg = (r.delivery + r.returns + r.service) / 3;
  return (
    <div className="text-xs leading-5">
      <div className="flex items-center gap-1"><Stars v={avg} /><bdi className="num font-bold">{avg.toFixed(1)}</bdi><span className="text-muted">(<bdi className="num">{r.n}</bdi>)</span></div>
      <div className="text-muted">{tr('توصيل', 'Delivery')} <bdi className="num">{r.delivery}</bdi> · {tr('مرتجع', 'Returns')} <bdi className="num">{r.returns}</bdi> · {tr('خدمة', 'Service')} <bdi className="num">{r.service}</bdi></div>
    </div>
  );
}

export function RateStoreForm({ store, name, onDone }: { store: string; name: string; onDone?: () => void }) {
  const tr = useTr(); const toast = useToast(); const qc = useQueryClient();
  const [v, setV] = useState({ delivery: 0, returns: 0, service: 0, text: '' }); const [busy, setBusy] = useState(false);
  const row = (k: 'delivery' | 'returns' | 'service', label: string) => (
    <div className="flex items-center justify-between gap-2">
      <span className="text-sm">{label}</span>
      <span className="flex" role="radiogroup" aria-label={label}>{[1, 2, 3, 4, 5].map((i) => (
        <button key={i} type="button" role="radio" aria-checked={v[k] === i} aria-label={`${i}`} onClick={() => setV({ ...v, [k]: i })} className="press grid h-9 w-9 place-items-center"><Star className={`h-6 w-6 ${i <= v[k] ? 'fill-[var(--saffron)] text-[var(--saffron)]' : 'text-muted/50'}`} /></button>
      ))}</span>
    </div>
  );
  const send = async () => {
    if (!signedInToBackend()) { toast(tr('سجّل دخول الأول عشان تقيّم', 'Sign in to rate'), 'info'); return; }
    if (!v.delivery || !v.returns || !v.service) { toast(tr('اختار النجوم في التلات بنود', 'Pick stars for all three'), 'info'); return; }
    setBusy(true);
    try { await rateStore(store, v); toast(tr(`شكرًا! تقييمك لـ ${name} اتسجل`, 'Thanks! Rating saved'), 'success'); void qc.invalidateQueries({ queryKey: ['f30', 'sr'] }); onDone?.(); }
    catch (e) { toast((e as Error).message, 'error'); }
    setBusy(false);
  };
  return (
    <div className="space-y-1 rounded-2xl border border-border bg-background p-3" data-qa="rate-store">
      <p className="font-bold">{tr(`قيّم ${name} من تجربتك`, `Rate ${name}`)}</p>
      {row('delivery', tr('سرعة التوصيل', 'Delivery speed'))}
      {row('returns', tr('المرتجع والاسترداد', 'Returns & refunds'))}
      {row('service', tr('خدمة العملاء', 'Customer service'))}
      <textarea value={v.text} onChange={(e) => setV({ ...v, text: e.target.value.slice(0, 500) })} rows={2} placeholder={tr('اكتب تجربتك باختصار (اختياري، من غير روابط)', 'Short note (optional, no links)')} className="mt-1 w-full rounded-xl border border-border bg-card p-2 text-sm" />
      <button type="button" onClick={() => void send()} disabled={busy} className="press mt-1 rounded-full bg-primary px-4 py-2 text-sm font-bold text-primary-foreground">{tr('ابعت التقييم', 'Submit')}</button>
    </div>
  );
}
