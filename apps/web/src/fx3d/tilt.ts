// One delegated listener gives every card on the site depth: 3D tilt toward the pointer plus a
// moving gold glint (CSS vars --rx/--ry/--gx/--gy, styles in styles-3d.css). Touch: a short press-tilt.
// Skipped with reduced motion / Save-Data. No per-card listeners, no layout reads in the hot path
// beyond one getBoundingClientRect per frame for the hovered card.
import { canMotion } from './capable';

const SEL = '.top-deal, .v5-card, .deal-card, .s3d-card, .s3d-pd-photo, [data-tilt]';
export function installTilt() {
  if (typeof window === 'undefined' || !canMotion() || (window as unknown as { __safqaTilt?: boolean }).__safqaTilt) return;
  (window as unknown as { __safqaTilt?: boolean }).__safqaTilt = true;
  let cur: HTMLElement | null = null, raf = 0, ex = 0, ey = 0;
  const reset = (el: HTMLElement | null) => { if (!el) return; el.classList.remove('is-tilting'); el.style.removeProperty('--rx'); el.style.removeProperty('--ry'); };
  const apply = () => {
    raf = 0; if (!cur) return;
    const r = cur.getBoundingClientRect(); const px = (ex - r.left) / r.width, py = (ey - r.top) / r.height;
    cur.style.setProperty('--ry', `${((px - 0.5) * 14).toFixed(2)}deg`);
    cur.style.setProperty('--rx', `${((0.5 - py) * 12).toFixed(2)}deg`);
    cur.style.setProperty('--gx', `${(px * 100).toFixed(1)}%`);
    cur.style.setProperty('--gy', `${(py * 100).toFixed(1)}%`);
  };
  const move = (e: PointerEvent) => {
    const el = (e.target as Element | null)?.closest?.(SEL) as HTMLElement | null;
    if (el !== cur) { reset(cur); cur = el; cur?.classList.add('is-tilting'); }
    if (!cur) return; ex = e.clientX; ey = e.clientY; if (!raf) raf = requestAnimationFrame(apply);
  };
  const end = () => { reset(cur); cur = null; };
  document.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' || e.pointerType === 'pen') move(e); }, { passive: true });
  document.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') move(e); }, { passive: true });
  document.addEventListener('pointerup', (e) => { if (e.pointerType === 'touch') setTimeout(end, 160); }, { passive: true });
  document.addEventListener('pointercancel', end, { passive: true });
  document.addEventListener('pointerleave', end, { passive: true });
  window.addEventListener('scroll', () => { if (cur) end(); }, { passive: true });
}
