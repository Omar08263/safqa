// Can this device afford the 3D layer? (Safqa 6.4 «صفقة العنقاء»)
// No: reduced motion, Save-Data, 2G, weak CPU/RAM, no WebGL, elderly/calm mode. Then the static art stays.
type Nav = Navigator & { connection?: { saveData?: boolean; effectiveType?: string }; deviceMemory?: number };

let webgl: boolean | null = null;
function hasWebGL(): boolean {
  if (webgl !== null) return webgl;
  try {
    const c = document.createElement('canvas');
    webgl = !!(c.getContext('webgl', { failIfMajorPerformanceCaveat: true }) || c.getContext('experimental-webgl'));
  } catch { webgl = false; }
  return webgl;
}

export function reducedMotion(): boolean {
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function lightMode(): boolean {
  const n = navigator as Nav;
  if (n.connection?.saveData) return true;
  if (/(^|-)2g$/.test(n.connection?.effectiveType || '')) return true;
  const h = document.documentElement;
  return h.dataset.calm === '1' || h.classList.contains('calm') || h.dataset.big === '1';
}

/** Full WebGL scene allowed. */
export function can3D(): boolean {
  if (typeof location !== 'undefined' && /[?&]fx3d=1\b/.test(location.search)) return true; // QA switch
  if (typeof window === 'undefined' || reducedMotion() || lightMode()) return false;
  const n = navigator as Nav;
  // Crawlers / audits / QA bots get the static art (no GPU work for nobody to watch).
  if (/bot|crawl|spider|lighthouse|headless|chrome-lighthouse/i.test(n.userAgent)) return false;
  // Low-end Android stays on the static art: needs 4 GB+ (when reported) and 6+ cores.
  if (n.deviceMemory !== undefined && n.deviceMemory < 4) return false;
  if (n.hardwareConcurrency && n.hardwareConcurrency < 6) return false;
  return hasWebGL();
}

/** Cheap CSS motion (tilt, glints) allowed. */
export function canMotion(): boolean {
  return typeof window !== 'undefined' && !reducedMotion() && !lightMode();
}

/** Run after first paint + idle (never competes with the first render). */
export function whenIdle(cb: () => void, delay = 900): () => void {
  let t = 0, id = 0, done = false;
  const w = window as Window & { requestIdleCallback?: (c: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (n: number) => void };
  const go = () => { if (done) return; t = window.setTimeout(() => { id = w.requestIdleCallback ? w.requestIdleCallback(() => { done = true; cb(); }, { timeout: 4000 }) : window.setTimeout(() => { done = true; cb(); }, 300); }, delay); };
  if (document.readyState === 'complete') go(); else window.addEventListener('load', go, { once: true });
  return () => { done = true; clearTimeout(t); if (id) (w.cancelIdleCallback ? w.cancelIdleCallback(id) : clearTimeout(id)); window.removeEventListener('load', go); };
}
