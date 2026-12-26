// «اعرف الجديد» — swipeable full-screen walkthrough of the new features (one slide per entry).
import { useNavigate } from '@tanstack/react-router';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NewBadge } from '../design/new-badge';
import { type NewsEntry, isSeen, markSeen } from '../lib/news';
import { play } from '../lib/sound';
import './news.css';
import './story.css';

const calm = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const WHERE: Record<string, string> = { web: 'الموقع', app: 'التطبيق', hub: 'الـ Hub' };
const num = (n: number) => String(n);

export function BulletinStory({ entries, startId, onClose }: { entries: NewsEntry[]; startId?: string; onClose: () => void }) {
  const navigate = useNavigate();
  const start = Math.max(0, entries.findIndex((e) => e.id === startId));
  const [i, setI] = useState(start);
  const track = useRef<HTMLDivElement | null>(null);
  const slides = useRef<(HTMLElement | null)[]>([]);
  const idx = useRef(start);
  const last = entries.length - 1;
  const cur = entries[i]!;

  const go = useCallback((n: number, smooth = true) => {
    const t = Math.max(0, Math.min(last, n));
    idx.current = t;
    setI(t);
    slides.current[t]?.scrollIntoView({ inline: 'start', block: 'nearest', behavior: smooth && !calm() ? 'smooth' : 'auto' });
  }, [last]);

  useEffect(() => { play('swell'); document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = ''; }; }, []);
  useEffect(() => { if (start > 0) go(start, false); }, [start, go]);
  // The slide that is mostly visible becomes the current one (swipe/scroll-snap drives it).
  useEffect(() => {
    const root = track.current;
    if (!root) return undefined;
    const io = new IntersectionObserver((ents) => {
      for (const en of ents) if (en.isIntersecting && en.intersectionRatio > 0.6) { const n = slides.current.indexOf(en.target as HTMLElement); if (n >= 0 && n !== idx.current) { idx.current = n; setI(n); } }
    }, { root, threshold: [0.6] });
    for (const s of slides.current) if (s) io.observe(s);
    return () => io.disconnect();
  }, [entries]);
  // A slide counts as read after it was in view for a moment.
  useEffect(() => { const id = cur.id; const t = window.setTimeout(() => markSeen(`n:${id}`), 900); return () => clearTimeout(t); }, [cur.id]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft' || e.key === ' ' || e.key === 'PageDown') { e.preventDefault(); if (idx.current >= last) onClose(); else go(idx.current + 1); } // RTL: left = next
      else if (e.key === 'ArrowRight' || e.key === 'PageUp') { e.preventDefault(); go(idx.current - 1); }
      else if (e.key === 'Home') go(0);
      else if (e.key === 'End') go(last);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [go, last, onClose]);
  const closeBtn = useRef<HTMLButtonElement | null>(null);
  useEffect(() => { closeBtn.current?.focus(); }, []);

  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const onMove = (e: React.PointerEvent) => { if (e.pointerType === 'mouse' && !calm()) setTilt({ x: (e.clientX / innerWidth - 0.5) * 2, y: (e.clientY / innerHeight - 0.5) * 2 }); };
  const unread = useMemo(() => new Set(entries.filter((e) => !isSeen(`n:${e.id}`)).map((e) => e.id)), [entries]);

  return (
    <div className="ns-root nw" role="dialog" aria-modal="true" aria-label="اعرف الجديد في صفقة" dir="rtl" style={{ '--acc': cur.accent } as CSSProperties} onPointerMove={onMove}>
      <div className="ns-dust" aria-hidden="true" />
      <header className="ns-top">
        <div className="ns-dots" role="tablist" aria-label="الشرائح">
          {entries.map((e, n) => <button key={e.id} type="button" role="tab" className="ns-dot" aria-label={`شريحة ${n + 1} من ${entries.length}: ${e.title}`} aria-current={n === i} aria-selected={n === i} data-done={n < i} onClick={() => go(n)}><i /></button>)}
        </div>
        <span className="ns-count" aria-live="polite"><bdi dir="ltr">{num(i + 1)} / {num(entries.length)}</bdi></span>
        <button ref={closeBtn} type="button" className="ns-x" aria-label="اقفل" onClick={() => { play('soft'); onClose(); }}><X className="h-5 w-5" /></button>
      </header>

      <div className="ns-body">
        <nav className="ns-index" aria-label="كل الجديد">
          {entries.map((e, n) => (
            <button key={e.id} type="button" aria-current={n === i} onClick={() => go(n)}>
              <img src={e.image} alt="" loading="lazy" width="40" height="40" decoding="async" />
              <span className="min-w-0">{e.title}</span>
              {unread.has(e.id) ? <span className="u"><NewBadge variant="dot" /></span> : null}
            </button>
          ))}
        </nav>
        <div className="ns-track" ref={track}>
          {entries.map((e, n) => (
            <section key={e.id} ref={(el) => { slides.current[n] = el; }} className={`ns-slide ${n === i ? 'is-active' : ''}`} aria-roledescription="slide" aria-label={`${n + 1} من ${entries.length}`} aria-hidden={n !== i} style={{ '--acc': e.accent } as CSSProperties} inert={n !== i ? true : undefined}>
              <figure className="ns-media" style={{ transform: n === i && !calm() ? `translate3d(${tilt.x * -6}px, ${tilt.y * -4}px, 0)` : undefined, transition: 'transform .3s ease-out' }}>
                <img src={e.image} alt="" loading={Math.abs(n - i) < 2 ? 'eager' : 'lazy'} decoding="async" draggable={false} />
                <span className="ns-rings" aria-hidden="true" />
              </figure>
              <div className="ns-copy">
                <div className="ns-meta"><NewBadge label={e.badge} latin />{e.where.map((w) => <span key={w} className="nw-where">{WHERE[w] ?? w}</span>)}</div>
                <h2 className="ns-h">{e.title}</h2>
                <p className="ns-p">{e.summary}</p>
                {e.bullets.length ? <ol className="ns-steps" style={{ '--k': e.bullets.length } as CSSProperties}>{e.bullets.map((b, k) => <li key={b} style={{ '--n': k } as CSSProperties}>{b}</li>)}</ol> : null}
                <div className="ns-cta">
                  {e.cta ? <button type="button" className="nw-btn nw-btn--gold" onClick={() => { markSeen(`n:${e.id}`); play('magic'); onClose(); void navigate({ to: e.cta!.to as '/' }); }}>{e.cta.label} ←</button> : null}
                </div>
              </div>
            </section>
          ))}
        </div>
      </div>

      <footer className="ns-foot">
        <button type="button" className={`nw-btn ${i === 0 ? 'ns-nobtn' : ''}`} onClick={() => go(i - 1)} aria-label="السابق"><ChevronRight className="h-5 w-5" />السابق</button>
        <span className="ns-kb sp"><kbd>→</kbd><kbd>←</kbd> للتنقل <kbd>Esc</kbd> للإغلاق</span>
        <span className="sp" />
        <button type="button" className="nw-btn nw-btn--gold" onClick={() => { if (i >= last) { play('deal'); onClose(); } else go(i + 1); }} aria-label={i >= last ? 'خلصنا' : 'التالي'}>{i >= last ? 'خلصنا 🎉' : <>التالي<ChevronLeft className="h-5 w-5" /></>}</button>
      </footer>
    </div>
  );
}
