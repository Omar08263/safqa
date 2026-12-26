// 🎉 Live occasion layer: theme accent, special-effect layer, banner, featured deals and a countdown.
// Data: GET /api/v2/events/active (KV + edge cache, never D1). Preview: ?event-preview=<id>&t=<token> from the Hub.
// Rules kept: decorative layer is aria-hidden + pointer-events:none; prefers-reduced-motion → still art, no motion;
// motion/transform only on SVG pieces, never on Arabic text.
import { Link, useRouterState } from '@tanstack/react-router';
import { X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { EDGE_URL } from '../lib/auth-tokens';
import { isV5Id } from '../lib/v5';
import { play, soundEnabled } from '../lib/sound';
import { ART, Piece } from './art';
import './occasion.css';
import { sget, sgetSession, sset, ssetSession } from '../lib/safe-storage';

export interface OccasionDeal { id: string; title: string; price: number | null; was: number | null; pct: number | null; store: string | null; image: string | null }
export interface Occasion {
  id: string; kind: string; name: string; startsAt: string; endsAt: string;
  theme: { accent: string; accent2: string; effect: string; intensity: 1 | 2 | 3; tint: boolean; sound: boolean };
  banner: { title: string; subtitle: string; cta: string; href: string; art: string };
  deals: OccasionDeal[];
}

const DISMISS = 'safqa.event.dismissed.v1';
const reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const egp = (n: number | null) => (n == null ? '' : Math.round(n).toLocaleString('en-US'));

function useOccasion(): { ev: Occasion | null; preview: boolean } {
  const [state, set] = useState<{ ev: Occasion | null; preview: boolean }>({ ev: null, preview: false });
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const pid = q.get('event-preview');
    const url = pid ? `${EDGE_URL}/api/v2/events/preview/${encodeURIComponent(pid)}?t=${encodeURIComponent(q.get('t') ?? '')}` : `${EDGE_URL}/api/v2/events/active`;
    let dead = false;
    fetch(url).then((r) => (r.ok ? r.json() : null)).then((j) => { if (!dead && j?.events?.[0]) set({ ev: j.events[0], preview: Boolean(pid) }); }).catch(() => undefined);
    return () => { dead = true; };
  }, []);
  return state;
}

function left(endsAt: string) {
  const ms = Date.parse(endsAt) - Date.now();
  if (ms <= 0) return null;
  const d = Math.floor(ms / 86400_000);
  const h = Math.floor((ms % 86400_000) / 3600_000);
  const m = Math.floor((ms % 3600_000) / 60_000);
  return { d, h, m };
}

export function OccasionLayer() {
  const { ev, preview } = useOccasion();
  const path = useRouterState({ select: (s) => s.location.pathname });
  // Full banner + deals on the home and deals pages; a compact strip everywhere else so it never crowds the page.
  const full = path === '/' || path.startsWith('/hot') || path.startsWith('/drops') || preview;
  const [hidden, setHidden] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => { if (ev && !preview && sget(DISMISS) === ev.id) setHidden(true); }, [ev, preview]);
  useEffect(() => {
    if (!ev) return;
    const root = document.documentElement;
    root.style.setProperty('--event-a', ev.theme.accent);
    root.style.setProperty('--event-b', ev.theme.accent2);
    root.dataset.event = ev.kind;
    if (ev.theme.tint) root.classList.add('event-tint');
    const seenKey = `safqa.event.chime.${ev.id}`;
    if (ev.theme.sound && soundEnabled() && !sgetSession(seenKey)) { ssetSession(seenKey, '1'); setTimeout(() => play('chime'), 900); }
    const t = setInterval(() => tick((x) => x + 1), 60_000);
    return () => { clearInterval(t); root.classList.remove('event-tint'); delete root.dataset.event; };
  }, [ev]);
  const pieces = useMemo(() => {
    if (!ev || ev.theme.effect === 'none') return [];
    const n = reduced() ? Math.min(6, 4 * ev.theme.intensity) : [0, 10, 16, 24][ev.theme.intensity] ?? 12;
    return Array.from({ length: n }, (_, i) => ({ i, x: (i * 37 + 11) % 100, d: 9 + ((i * 7) % 9), delay: -((i * 13) % 17), s: 0.7 + ((i * 5) % 6) / 10 }));
  }, [ev]);
  if (!ev || hidden) return null;
  const a = ev.theme.accent; const b = ev.theme.accent2;
  const hanging = ev.theme.effect === 'lanterns' || ev.theme.effect === 'flags';
  const rising = ev.theme.effect === 'balloons';
  const twinkle = ev.theme.effect === 'stars' || ev.theme.effect === 'sparkles' || ev.theme.effect === 'crescent';
  const L = left(ev.endsAt);
  const Art = ART[ev.banner.art];
  return (
    <>
      {pieces.length ? (
        <div className={`ev-fx ${hanging ? 'ev-hang' : rising ? 'ev-rise' : twinkle ? 'ev-twinkle' : 'ev-fall'} ${reduced() ? 'ev-still' : ''}`} aria-hidden="true">
          {pieces.map((p) => (
            <span key={p.i} className="ev-piece" style={{ insetInlineStart: `${p.x}%`, animationDuration: `${p.d}s`, animationDelay: `${p.delay}s`, ['--s' as string]: p.s, top: hanging ? 0 : twinkle ? `${(p.i * 29) % 70}%` : undefined }}>
              <Piece kind={ev.theme.effect} a={a} b={b} i={p.i} />
            </span>
          ))}
        </div>
      ) : null}
      <section className={`ev-banner no-print ${full ? 'mb-5' : 'mb-3'}`} aria-label={ev.name}>
        <div className="ev-card relative overflow-hidden rounded-3xl border border-border">
          <div className="ev-glow" aria-hidden="true" />
          <div className={`relative flex items-center ${full ? 'gap-4 p-4 sm:p-5' : 'gap-3 px-3 py-2 pe-10'}`}>
            {Art ? <div className="ev-art flex-none" aria-hidden="true">{Art({ a, b, size: full ? 72 : 36 })}</div> : null}
            <div className="min-w-0 flex-1">
              {preview ? <span className="ev-chip mb-1 inline-block rounded-full px-2 py-0.5 text-xs font-bold">👁️ وضع المعاينة — الزوار مش شايفينه</span> : null}
              <h2 className={full ? 'text-lg font-bold leading-snug sm:text-xl' : 'text-sm font-bold leading-6'}>{ev.banner.title}</h2>
              {full && ev.banner.subtitle ? <p className="mt-1 text-sm leading-6 text-muted">{ev.banner.subtitle}</p> : null}
              <div className={`${full ? 'mt-2' : 'mt-0.5'} flex flex-wrap items-center gap-2`}>
                <Link to={ev.banner.href as '/'} className={`ev-cta inline-flex items-center rounded-full font-bold ${full ? 'h-9 px-4 text-sm' : 'h-7 px-3 text-xs'}`}>{ev.banner.cta}</Link>
                {L ? <span className="text-xs text-muted">باقي <bdi className="tabular-nums">{L.d}</bdi> يوم و<bdi className="tabular-nums">{L.h}</bdi> ساعة{L.d === 0 ? <> و<bdi className="tabular-nums">{L.m}</bdi> دقيقة</> : null}</span> : null}
              </div>
            </div>
            <button type="button" className="ev-x absolute end-2 top-2 grid h-8 w-8 place-items-center rounded-full" aria-label="إخفاء المناسبة" onClick={() => { if (!preview) sset(DISMISS, ev.id); setHidden(true); }}><X className="h-4 w-4" /></button>
          </div>
          {full && ev.deals.length ? (
            <div className="ev-deals relative flex gap-3 overflow-x-auto px-4 pb-4 sm:px-5" role="list" aria-label="عروض المناسبة">
              {ev.deals.map((d) => (
                <Link key={d.id} to={isV5Id(d.id) ? '/p/$id' : '/product/$id'} params={{ id: d.id }} className="ev-deal flex w-44 flex-none flex-col rounded-2xl border border-border bg-card/90 p-2" role="listitem">
                  {d.image ? <img decoding="async" src={d.image} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-20 w-full rounded-xl bg-white object-contain" onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} /> : <div className="h-20 rounded-xl bg-accent" />}
                  <span className="mt-1 line-clamp-2 text-xs leading-5">{d.title}</span>
                  <span className="mt-auto text-sm font-bold"><bdi className="tabular-nums">{egp(d.price)}</bdi>{'\u00a0'}ج.م{d.pct ? <span className="ms-1 text-xs text-palm">−<bdi>{Math.round(d.pct)}</bdi>%</span> : null}</span>
                  {d.store ? <span className="text-xs text-muted">{d.store}</span> : null}
                </Link>
              ))}
            </div>
          ) : null}
        </div>
      </section>
    </>
  );
}
