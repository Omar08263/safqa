// Ticker motion without transforms: scroll the strip itself (Arabic text never sits on a transformed layer).
// Pauses on hover/touch/focus, when off-screen, when the tab is hidden, under reduced motion and «calm» mode.
import { useEffect, type RefObject } from 'react';

export function useAutoScroll(ref: RefObject<HTMLElement | null>, speed = 0.5, ready: unknown = true) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || document.documentElement.classList.contains('calm')) return undefined;
    let raf = 0; let paused = false; let visible = true; let acc = 0;
    const rtl = getComputedStyle(el).direction === 'rtl';
    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (paused || !visible || document.hidden) return;
      acc += speed;
      const step = Math.trunc(acc); if (!step) return; acc -= step;
      const half = el.scrollWidth / 2;
      let x = Math.abs(el.scrollLeft) + step;
      if (x >= half) x -= half;
      el.scrollLeft = rtl ? -x : x;
    };
    const io = new IntersectionObserver(([e]) => { visible = Boolean(e?.isIntersecting); });
    io.observe(el);
    const stop = () => { paused = true; }; const go = () => { paused = false; };
    el.addEventListener('pointerenter', stop); el.addEventListener('pointerleave', go);
    el.addEventListener('touchstart', stop, { passive: true }); el.addEventListener('touchend', () => setTimeout(go, 2500), { passive: true });
    el.addEventListener('focusin', stop); el.addEventListener('focusout', go);
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); io.disconnect(); el.removeEventListener('pointerenter', stop); el.removeEventListener('pointerleave', go); el.removeEventListener('focusin', stop); el.removeEventListener('focusout', go); };
  }, [ref, speed, ready]);
}
