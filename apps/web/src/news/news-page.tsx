// /news — «نشرة صفقة»: editorial hero + feed of one rich card per new feature, announcements and live deal highlights.
// phone: 1 col · tablet: 2-col magazine with a wide lead card · desktop ≥1280: editorial hero + 3-col grid + keyboard (←→↑↓ move, Enter open, S story, M mark read).
import { Link, useNavigate } from '@tanstack/react-router';
import { Check, Compass } from 'lucide-react';
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { V5DealCard } from '../components/v5';
import { NewBadge } from '../design/new-badge';
import { type NewsEntry, markSeen, storyEntries, unreadEntries, useNews } from '../lib/news';
import { play } from '../lib/sound';
import { useV5Deals } from '../lib/v5';
import { type CoachStep, CoachTour } from './coach';
import { openStory } from './host';
import './news.css';
import { sget, sset } from '../lib/safe-storage';

const WHERE: Record<string, string> = { web: 'الموقع', app: 'التطبيق', hub: 'الـ Hub' };
const KIND: Record<string, string> = { feature: 'ميزة جديدة', update: 'تحديث', announcement: 'خبر', deal: 'عرض', store: 'متجر جديد' };
const FILTERS = [['all', 'الكل'], ['feature', 'ميزات'], ['update', 'تحديثات'], ['news', 'أخبار وعروض']] as const;
type F = (typeof FILTERS)[number][0];
const inFilter = (e: NewsEntry, f: F) => f === 'all' || (f === 'news' ? ['announcement', 'deal', 'store'].includes(e.kind) : e.kind === f);
const date = (iso: string) => new Date(iso).toLocaleDateString('ar-EG-u-nu-latn', { day: 'numeric', month: 'long' });
const COACH_KEY = 'safqa.coach.news.v1';
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function Card({ e, i, lead, unread, onOpen }: { e: NewsEntry; i: number; lead: boolean; unread: boolean; onOpen: (e: NewsEntry) => void }) {
  const ref = useRef<HTMLElement | null>(null);
  const raf = useRef(0);
  const navigate = useNavigate();
  const onMove = (ev: React.PointerEvent) => {
    if (ev.pointerType !== 'mouse' || calm()) return;
    const el = ref.current; if (!el) return;
    const r = el.getBoundingClientRect(); const x = (ev.clientX - r.left) / r.width; const y = (ev.clientY - r.top) / r.height;
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => { el.style.setProperty('--gx', `${x * 100}%`); el.style.setProperty('--gy', `${y * 100}%`); el.style.setProperty('--ry', `${(x - 0.5) * 5}deg`); el.style.setProperty('--rx', `${(0.5 - y) * 4}deg`); });
  };
  const open = () => { markSeen(`n:${e.id}`); onOpen(e); };
  return (
    <article ref={ref} className={`nw-card ${lead ? 'nw-card--lead' : ''} nw-ribbon-host`} data-kind={e.kind} data-tilt data-pinned={e.pinned ? '' : undefined} data-unread={unread ? '' : undefined} data-card={e.id} tabIndex={0}
      style={{ '--i': Math.min(i, 8), '--acc': e.accent } as CSSProperties} onPointerMove={onMove}
      onKeyDown={(ev) => { if (ev.key === 'Enter' && ev.target === ev.currentTarget) { ev.preventDefault(); open(); } }} aria-label={`${KIND[e.kind] ?? ''}: ${e.title}`}>
      {unread ? <NewBadge variant="ribbon" label={e.badge} latin delay={(i % 5) * 0.7} /> : null}
      <div className="nw-card__media">
        <img src={e.image} alt="" loading={i < 2 ? 'eager' : 'lazy'} decoding="async" width="960" height="720" draggable={false} />
        <span className="nw-card__where">{e.where.map((w) => <span key={w} className="nw-where">{WHERE[w] ?? w}</span>)}</span>
      </div>
      <div className="nw-card__body">
        <div className="nw-card__meta">{!unread ? <NewBadge label={e.badge} variant="inline" className="!ms-0" /> : null}<span>{KIND[e.kind]}</span><span className="dot" aria-hidden="true" /><time dateTime={e.at}>{date(e.at)}</time></div>
        <h3>{e.title}</h3>
        <p>{e.summary}</p>
        {e.bullets.length ? <ul className="nw-steps">{e.bullets.map((b) => <li key={b}>{b}</li>)}</ul> : null}
        <div className="nw-card__foot">
          {e.cta ? <button type="button" className="nw-btn nw-btn--gold nw-btn--sm" onClick={() => { open(); play('magic'); void navigate({ to: e.cta!.to as '/' }); }}>{e.cta.label} ←</button> : null}
          {e.story ? <button type="button" className="nw-btn nw-btn--sm" onClick={() => { open(); openStory(e.id); }}>شرح سريع</button> : null}
        </div>
      </div>
    </article>
  );
}

export function NewsPage() {
  const { items } = useNews();
  const [f, setF] = useState<F>('all');
  const [coach, setCoach] = useState(false);
  const grid = useRef<HTMLDivElement | null>(null);
  const hero = useRef<HTMLDivElement | null>(null);
  const shown = useRef<string[]>([]);
  const list = useMemo(() => items.filter((e) => inFilter(e, f)), [items, f]);
  const unread = unreadEntries(items);
  const unreadIds = new Set(unread.map((e) => e.id));
  const counts = useMemo(() => Object.fromEntries(FILTERS.map(([k]) => [k, items.filter((e) => inFilter(e, k)).length])), [items]);
  const stories = storyEntries(items);
  shown.current = list.map((e) => e.id);
  // leaving the page marks what was on it as read (so the ribbons stay while you read).
  useEffect(() => () => { markSeen(shown.current.map((id) => `n:${id}`)); }, []);
  useEffect(() => { document.title = 'نشرة صفقة — جديد صفقة'; }, []);

  // first visit: a short spotlight tour of the page itself
  useEffect(() => {
    if (sget(COACH_KEY) || document.querySelector('.ns-root')) return undefined;
    const t = window.setTimeout(() => { if (!document.querySelector('.ns-root')) setCoach(true); }, 1400);
    return () => clearTimeout(t);
  }, []);
  const steps: CoachStep[] = [
    { target: '[data-coach="story"]', title: 'اعرف الجديد', body: 'عرض سريع بشرايح بيشرحلك كل ميزة جديدة بصورتها. اسحب أو استخدم الأسهم.' },
    { target: '[data-card]:first-of-type .nb-ribbon, [data-card]', title: 'الشارة الدهبية', body: 'يعني لسه ماقريتهاش. بتختفي لوحدها لما تفتح الميزة أو تقفل الصفحة.' },
    { target: '[data-coach="filters"]', title: 'فلتر النشرة', body: 'اختار ميزات أو تحديثات أو أخبار وعروض. الأرقام جنب كل اختيار بتقولك فيه كام خبر.' },
  ];
  const doneCoach = useCallback(() => { sset(COACH_KEY, '1'); setCoach(false); }, []);

  // pointer parallax on the hero dial
  const onHeroMove = (ev: React.PointerEvent) => {
    if (ev.pointerType !== 'mouse' || calm()) return;
    const el = hero.current; if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--px', String(((ev.clientX - r.left) / r.width - 0.5) * 2));
    el.style.setProperty('--py', String(((ev.clientY - r.top) / r.height - 0.5) * 2));
  };

  // desktop keyboard: arrows move between cards, Enter opens, S = story, M = mark all read
  const onKey = (ev: React.KeyboardEvent) => {
    const g = grid.current; if (!g) return;
    const cards = [...g.querySelectorAll<HTMLElement>('[data-card]')];
    const at = cards.indexOf(document.activeElement as HTMLElement);
    const cols = (() => { const top = cards[0]?.offsetTop; return Math.max(1, cards.filter((c) => c.offsetTop === top).length); })();
    const go = (n: number) => { const c = cards[Math.max(0, Math.min(cards.length - 1, n))]; if (c) { ev.preventDefault(); c.focus({ preventScroll: false }); c.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' }); } };
    if (ev.key === 'ArrowLeft') go(at < 0 ? 0 : at + 1); // RTL
    else if (ev.key === 'ArrowRight') go(at < 0 ? 0 : at - 1);
    else if (ev.key === 'ArrowDown') go(at < 0 ? 0 : at + cols);
    else if (ev.key === 'ArrowUp') go(at < 0 ? 0 : at - cols);
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || (t && /INPUT|TEXTAREA|SELECT/.test(t.tagName))) return;
      if (e.key.toLowerCase() === 's' && stories.length) { e.preventDefault(); openStory(); }
      if (e.key.toLowerCase() === 'm') { markSeen(items.map((x) => `n:${x.id}`)); play('soft'); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [items, stories.length]);

  const drops = useV5Deals(undefined, 'drop');
  const dealItems = (drops.data?.pages[0]?.items ?? []).filter((p) => p.bestOffer && p.v5?.dropPct).slice(0, 4);

  return (
    <div className="nw" onKeyDown={onKey}>
      <div className="nw-stage">
        <div className="nw-hero" ref={hero} onPointerMove={onHeroMove}>
          <div className="nw-hero__copy">
            <span className="nw-eyebrow"><b>Safqa Bulletin</b>· جديد صفقة</span>
            <h1 className="nw-title">نشرة <span className="nw-foil">صفقة</span></h1>
            <p className="nw-lede">كل ميزة جديدة بشرحها وصورتها، وتحديثات، وأخبار وعروض. مكان واحد، ومن غير ما تفوتك حاجة.</p>
            <div className="nw-actions">
              <button type="button" className="nw-btn nw-btn--gold" data-coach="story" onClick={() => { play('swell'); openStory(); }} disabled={!stories.length}><Compass className="h-[18px] w-[18px]" />اعرف الجديد</button>
              <span className="nw-pill" aria-live="polite">{unread.length ? <><NewBadge variant="count" count={unread.length} /> {unread.length === 1 ? 'خبر لسه ماقريتوش' : 'خبر لسه ماقريتهمش'}</> : <><Check className="h-4 w-4 text-[var(--foil-2)]" /> إنت قريت كل حاجة</>}</span>
              {unread.length ? <button type="button" className="nw-btn nw-btn--sm" onClick={() => { markSeen(items.map((x) => `n:${x.id}`)); play('soft'); }}>علّم الكل مقروء</button> : null}
              <span className="nw-hint" aria-hidden="true"><kbd>S</kbd> عرض <kbd>←</kbd><kbd>→</kbd> تنقّل <kbd>M</kbd> مقروء</span>
            </div>
          </div>
          <div className="nw-dial" aria-hidden="true">
            <span className="nw-dial__rings" /><span className="nw-dial__ticks" /><span className="nw-dial__ring" />
            <span className="nw-dial__img"><img src="/news/hero.webp" alt="" width="1280" height="720" decoding="async" fetchPriority="high" /></span>
            <span className="nw-dial__glint" />
          </div>
        </div>

        <div className="nw-filters" role="group" aria-label="فلتر النشرة" data-coach="filters">
          {FILTERS.map(([k, label]) => <button key={k} type="button" className="nw-chip" aria-pressed={f === k} onClick={() => { setF(k); play('tap'); }}>{label}<span className="nw-n">{counts[k]}</span></button>)}
          <span className="nw-sp" />
        </div>

        <div className="nw-grid" ref={grid} aria-live="polite">
          {list.map((e, n) => <Card key={e.id} e={e} i={n} lead={n === 0 && f !== 'news'} unread={unreadIds.has(e.id)} onOpen={() => undefined} />)}
          {!list.length ? <p className="nw-lede" style={{ gridColumn: '1 / -1' }}>مفيش أخبار في القسم ده لسه.</p> : null}
        </div>
      </div>

      {dealItems.length ? (
        <section className="nw-deals" aria-labelledby="nw-deals-h">
          <h2 id="nw-deals-h">لمحات العروض</h2>
          <p className="nw-deals__sub">آخر نزول أسعار حقيقي رصدناه. <Link to="/drops" className="underline">كل النزولات</Link></p>
          <div className="nw-deals__grid">{dealItems.map((p, n) => <V5DealCard key={p.id} product={p} index={n} />)}</div>
        </section>
      ) : null}
      {coach ? <CoachTour steps={steps} onDone={doneCoach} /> : null}
    </div>
  );
}
