// Spotlight / coach marks: dims the page, rings the real element, explains it. RTL-correct, keyboard + reduced-motion friendly.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import './coach.css';
import './news.css';

export interface CoachStep { target: string; title: string; body: string }
type Box = { x: number; y: number; w: number; h: number };
const calm = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function CoachTour({ steps, onDone }: { steps: CoachStep[]; onDone: () => void }) {
  const [i, setI] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const tip = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number; arrow: 'up' | 'down' }>({ left: 16, top: 16, arrow: 'up' });
  const step = steps[i]!;

  const measure = useCallback(() => {
    const el = document.querySelector<HTMLElement>(step.target);
    if (!el) { setBox(null); return; }
    const r = el.getBoundingClientRect();
    const pad = 8;
    setBox({ x: r.left - pad, y: r.top - pad, w: r.width + pad * 2, h: r.height + pad * 2 });
  }, [step.target]);

  useLayoutEffect(() => {
    const el = document.querySelector<HTMLElement>(step.target);
    if (!el) { if (i < steps.length - 1) setI(i + 1); else onDone(); return; }
    el.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' });
    measure();
    const t = window.setTimeout(measure, 450);
    return () => clearTimeout(t);
  }, [i, step.target, measure, steps.length, onDone]);
  useEffect(() => {
    let raf = 0;
    const on = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(measure); };
    window.addEventListener('resize', on); window.addEventListener('scroll', on, true);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', on); window.removeEventListener('scroll', on, true); };
  }, [measure]);
  // Tooltip placement: below the target if it fits, otherwise above; clamped inside the viewport.
  useLayoutEffect(() => {
    if (!box || !tip.current) return;
    const tw = Math.min(340, innerWidth - 24);
    const th = tip.current.offsetHeight;
    const below = box.y + box.h + 14 + th < innerHeight - 8;
    const left = Math.max(12, Math.min(innerWidth - tw - 12, box.x + box.w / 2 - tw / 2));
    setPos({ left, top: below ? box.y + box.h + 14 : Math.max(8, box.y - th - 14), arrow: below ? 'up' : 'down' });
  }, [box, i]);
  const next = useCallback(() => (i >= steps.length - 1 ? onDone() : setI(i + 1)), [i, steps.length, onDone]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDone();
      else if (e.key === 'ArrowLeft' || e.key === 'Enter') { e.preventDefault(); next(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); setI((n) => Math.max(0, n - 1)); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [next, onDone]);

  return (
    <div className="cm-root" dir="rtl" role="dialog" aria-modal="true" aria-label="جولة تعريفية">
      <button type="button" className="cm-shield" aria-label="تخطّي الجولة" onClick={onDone} />
      {box ? <div className="cm-spot" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} aria-hidden="true"><i /></div> : null}
      <div ref={tip} className="cm-tip" data-arrow={pos.arrow} style={{ left: pos.left, top: pos.top }}>
        <div className="cm-step" aria-hidden="true">{steps.map((s, n) => <i key={s.target} data-on={n <= i} />)}</div>
        <h3>{step.title}</h3>
        <p>{step.body}</p>
        <div className="cm-act">
          <button type="button" className="cm-skip" onClick={onDone}>تخطّي</button>
          <button type="button" className="nw-btn nw-btn--gold nw-btn--sm" autoFocus onClick={next}>{i >= steps.length - 1 ? 'فهمت 👌' : 'التالي'}</button>
        </div>
      </div>
    </div>
  );
}
