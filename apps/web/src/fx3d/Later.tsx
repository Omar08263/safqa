// Mount heavy below-the-fold sections only when they come near the screen (keeps the first
// render small: mobile TBT/LCP). Reserves height so nothing shifts.
import { type ReactNode, useEffect, useRef, useState } from 'react';

export function Later({ children, minHeight = 320, margin = '150px' }: { children: ReactNode; minHeight?: number; margin?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (on || !ref.current) return;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setOn(true); io.disconnect(); } }, { rootMargin: margin });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [on, margin]);
  if (on) return <>{children}</>;
  return <div ref={ref} style={{ minHeight }} aria-hidden="true" />;
}
