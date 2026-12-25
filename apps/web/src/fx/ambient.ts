// Ambient background: three soft colour pools behind the page (CSS in styles-fx.css, colours follow the theme).
// Created after the page is idle, skipped on data-saver / very weak devices / reduced motion, paused in hidden tabs.
export function installAmbient() {
  if (typeof document === 'undefined' || document.querySelector('.fx-ambient')) return;
  const nav = navigator as Navigator & { connection?: { saveData?: boolean }; deviceMemory?: number };
  if (nav.connection?.saveData || (nav.deviceMemory && nav.deviceMemory <= 2) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2)) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const mount = () => {
    const el = document.createElement('div');
    el.className = 'fx-ambient';
    el.setAttribute('aria-hidden', 'true');
    el.append(document.createElement('i'), document.createElement('i'), document.createElement('i'));
    document.body.prepend(el);
    requestAnimationFrame(() => el.classList.add('on'));
    document.addEventListener('visibilitychange', () => el.classList.toggle('paused', document.hidden));
  };
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
  if (idle) idle(mount, { timeout: 2500 });
  else setTimeout(mount, 1200);
}
