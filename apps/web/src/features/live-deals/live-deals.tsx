import { Money } from '../../lib/money';
// ⚡ «عروض لايف» row (2026-12-09, Omar t242u). Deals the hunter/edge detect appear here within seconds over a
// WebSocket, animate in, and carry a «جديد» badge for 6 h. Honest by construction: every card says what we
// observed (a real drop vs. its last price, below its 30-day median, or its lowest price we have seen).
// Isolated feature folder: the home page renders <LiveDeals /> and nothing else here leaks out.
import { formatEGP } from '@safqa/shared';
import { Link } from '@tanstack/react-router';
import { useEffect, useMemo, useState } from 'react';
import { imgSrc } from '../../lib/early';
import { usePrefs } from '../../lib/prefs';
import { useTr } from '../../lib/tr';
import { earlyInfo, earlyListeners, isNewDeal, notifyOptIn, setNotify, useLiveDeals, type LiveDeal } from './live-feed';
import './live-deals.css';

function ago(iso: string, tr: (a: string, e: string) => string, now: number) {
  const s = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (s < 60) return tr('دلوقتي', 'just now');
  if (s < 3600) return tr(`من ${Math.round(s / 60)} دقيقة`, `${Math.round(s / 60)}m ago`);
  if (s < 86400) return tr(`من ${Math.round(s / 3600)} ساعة`, `${Math.round(s / 3600)}h ago`);
  return tr(`من ${Math.round(s / 86400)} يوم`, `${Math.round(s / 86400)}d ago`);
}

function Why({ d }: { d: LiveDeal }) {
  const tr = useTr(); const pct = Math.round(d.pct);
  const txt = d.proof === 'drop' ? tr(`نزل ${pct}% دلوقتي`, `Just dropped ${pct}%`) : d.proof === 'low' ? tr(`أقل سعر شفناه (−${pct}%)`, `Lowest we've seen (−${pct}%)`) : tr(`أقل من متوسطه بـ${pct}%`, `${pct}% under its 30-day median`);
  return <span className="rounded-full bg-palm px-2 py-0.5 text-[11px] font-extrabold leading-4 text-white">{txt}</span>;
}

function Tile({ d, now }: { d: LiveDeal; now: number }) {
  const { locale } = usePrefs(); const tr = useTr();
  const [bad, setBad] = useState(false);
  const src = imgSrc(d.img, 400);
  const fresh = isNewDeal(d, now);
  const arrived = d.arrivedAt && now - d.arrivedAt < 15_000;
  const inner = (
    <>
      <div className="relative aspect-square overflow-hidden rounded-2xl bg-white">
        {src && !bad ? <img src={src} alt="" width={400} height={400} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBad(true)} className="h-full w-full object-contain" /> : <div className="grid h-full place-items-center text-4xl" aria-hidden="true">🛍️</div>}
        <span className="absolute start-1.5 top-1.5"><Why d={d} /></span>
        {fresh ? <span data-qa="live-new" className="ld-new absolute end-1.5 top-1.5 rounded-full px-2 py-0.5 text-[11px] font-black leading-4 text-white shadow">{tr('جديد', 'NEW')}</span> : null}
      </div>
      <p className="mt-2 line-clamp-2 min-h-[2.5rem] text-[13px] font-semibold leading-5">{d.t}</p>
      <p className="mt-1 flex flex-wrap items-baseline gap-x-1.5">
        <b className="num text-lg text-primary"><Money v={d.p} locale={locale} /></b>
        {d.was > d.p ? <s className="num text-xs text-muted"><Money v={d.was} locale={locale} strike /></s> : null}
      </p>
      <p className="truncate text-[11px] text-muted">{d.storeAr} · {ago(d.publishedAt ?? d.detectedAt, tr, now)}</p>
    </>
  );
  const cls = `ld-tile v5-card press flex w-[44vw] max-w-[190px] shrink-0 snap-start flex-col rounded-3xl border bg-card p-2 sm:w-[180px] ${fresh ? 'border-red-400/70' : 'border-border'} ${arrived ? 'is-arrived' : ''}`;
  const attrs = { 'data-qa': 'live-deal', 'data-seq': d.seq ?? 0, 'data-detected-at': d.detectedAt, 'aria-label': `${d.t} — ${formatEGP(d.p, locale)}` };
  return d.id
    ? <Link to="/p/$id" params={{ id: d.id }} className={cls} {...attrs}>{inner}</Link>
    : <a href={d.url} target="_blank" rel="noopener noreferrer nofollow" className={cls} {...attrs}>{inner}</a>;
}

export function LiveDeals() {
  const tr = useTr();
  const { deals, status, stats } = useLiveDeals();
  const [onlyNew, setOnlyNew] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [notifOn, setNotifOn] = useState(() => notifyOptIn());
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(t); }, []);
  // Re-render right away when a deal arrives so its animation and «جديد» show instantly.
  const lastArrive = deals.reduce((m, d) => Math.max(m, d.arrivedAt ?? 0), 0);
  useEffect(() => { if (lastArrive) { setNow(Date.now()); const n = deals.filter((d) => d.arrivedAt === lastArrive).length; setToast(tr(`⚡ وصل ${n} عرض جديد دلوقتي`, `⚡ ${n} new deal(s) just arrived`)); const t = setTimeout(() => setToast(null), 4500); return () => clearTimeout(t); } return undefined; }, [lastArrive]); // eslint-disable-line react-hooks/exhaustive-deps
  const newCount = useMemo(() => deals.filter((d) => isNewDeal(d, now)).length, [deals, now]);
  const shown = onlyNew ? deals.filter((d) => isNewDeal(d, now)) : deals;
  const dot = status === 'live' ? '' : status === 'polling' ? 'is-poll' : status === 'offline' ? 'is-off' : 'is-poll';
  const statusTxt = status === 'live' ? tr('لايف', 'LIVE') : status === 'polling' ? tr('بيتحدث كل 20 ثانية', 'updates every 20 s') : status === 'offline' ? tr('مفيش اتصال', 'offline') : tr('بيتوصل…', 'connecting…');
  const canNotify = typeof window !== 'undefined' && 'Notification' in window;
  const [early, setEarly] = useState(() => earlyInfo());
  useEffect(() => { const l = (on: boolean, min: number) => setEarly({ on, min }); earlyListeners.add(l); setEarly(earlyInfo()); return () => { earlyListeners.delete(l); }; }, []);
  return (
    <section aria-labelledby="live-deals-h" data-qa="live-deals" data-status={status} className="relative">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <h2 id="live-deals-h" className="flex items-center gap-2 text-xl font-extrabold sm:text-2xl">
            ⚡ {tr('عروض لايف', 'Live deals')}
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border px-2 py-0.5 text-[11px] font-bold" role="status" aria-live="polite"><i className={`ld-dot ${dot}`} aria-hidden="true" />{statusTxt}</span>
            {early.on ? <span data-qa="live-early" className="rounded-full border border-amber-400/70 px-2 py-0.5 text-[11px] font-bold text-amber-300">⚡ {tr(`دخول مبكر${early.min ? ` — قبلك بـ${early.min} دقايق` : ''}`, `Early access${early.min ? ` — ${early.min} min head start` : ''}`)}</span> : null}
          </h2>
          <p className="text-xs text-muted">{tr('بتظهر هنا لحظة ما الصياد يلاقي سعر نزل فعلًا — من غير ما تعمل تحديث للصفحة', 'Appear here the moment the hunter sees a real price fall — no reload needed')}{stats?.today ? tr(` · ${stats.today} عرض النهارده`, ` · ${stats.today} today`) : ''}</p>
        </div>
        <div className="flex items-center gap-1.5" role="group" aria-label={tr('فلتر', 'Filter')}>
          <button type="button" data-qa="live-filter-all" aria-pressed={!onlyNew} onClick={() => setOnlyNew(false)} className={`rounded-full px-3 py-1 text-xs font-bold ${!onlyNew ? 'bg-primary text-white' : 'border border-border'}`}>{tr('الكل', 'All')}</button>
          <button type="button" data-qa="live-filter-new" aria-pressed={onlyNew} onClick={() => setOnlyNew(true)} className={`rounded-full px-3 py-1 text-xs font-bold ${onlyNew ? 'bg-primary text-white' : 'border border-border'}`}>{tr(`جديد بس${newCount ? ` (${newCount})` : ''}`, `New only${newCount ? ` (${newCount})` : ''}`)}</button>
          {canNotify ? <button type="button" data-qa="live-notify" aria-pressed={notifOn} onClick={async () => setNotifOn(await setNotify(!notifOn))} title={tr('نبهني لما ييجي عرض لايف والصفحة مفتوحة في الخلفية', 'Notify me of live deals while this tab is in the background')} className={`rounded-full px-2.5 py-1 text-xs font-bold ${notifOn ? 'bg-amber-500 text-white' : 'border border-border'}`}>{notifOn ? '🔔' : '🔕'}</button> : null}
        </div>
      </div>
      {toast ? <div className="ld-toast pointer-events-none absolute inset-x-0 -top-2 z-10 mx-auto w-fit rounded-full bg-red-600 px-3 py-1 text-xs font-bold text-white shadow-lg" aria-hidden="true">{toast}</div> : null}
      <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2" style={{ minHeight: 250 }}>
        {shown.length
          ? shown.slice(0, 24).map((d) => <Tile key={d.key} d={d} now={now} />)
          : <div className="grid w-full place-items-center rounded-3xl border border-dashed border-border p-6 text-center text-sm text-muted">{onlyNew ? tr('مفيش عروض جديدة في آخر 6 ساعات — أول ما الصياد يلاقي واحد هيظهر هنا على طول', 'No new deals in the last 6 h — the next one will show up here instantly') : tr('الصياد شغال… أول عرض حقيقي يلاقيه هيظهر هنا لحظيًا', 'The hunter is running… the first real deal it finds appears here instantly')}</div>}
      </div>
    </section>
  );
}
