// Real-user Core Web Vitals (Wave 2). ~10% of sessions report LCP / INP / CLS / FCP / TTFB with Google's
// rating, once, when the page is hidden (one sendBeacon). The edge aggregates counts only (apps/edge/src/rum.ts);
// no ids, no URLs. The Android app (TWA, html[data-app=android]) is reported as its own surface.
import { EDGE_URL } from './edge';
import { sgetSession, ssetSession } from './safe-storage';

const SAMPLE = 0.1;
const KEY = 'safqa.rum.v1';

function sampled(): boolean {
  try {
    let v = sgetSession(KEY);
    if (v === null) {
      v = Math.random() < SAMPLE ? '1' : '0';
      ssetSession(KEY, v);
    }
    return v === '1' || new URLSearchParams(location.search).has('rum');
  } catch {
    return false;
  }
}

export function installRum() {
  if (typeof window === 'undefined' || !sampled() || navigator.webdriver)
    return;
  void import('web-vitals').then(({ onCLS, onFCP, onINP, onLCP, onTTFB }) => {
    const m = new Map<string, { n: string; v: number; r: string }>();
    const put = (x: { name: string; value: number; rating: string }) => {
      m.set(x.name, {
        n: x.name,
        v: Math.round(x.name === 'CLS' ? x.value * 1000 : x.value),
        r: x.rating,
      });
    };
    for (const on of [onCLS, onFCP, onINP, onLCP, onTTFB]) on(put);
    let sent = false;
    const send = () => {
      if (sent || !m.size || document.visibilityState !== 'hidden') return;
      sent = true;
      const app =
        document.documentElement.dataset.app === 'android' ? 1 : undefined;
      const body = JSON.stringify({ m: [...m.values()], app });
      try {
        if (
          navigator.sendBeacon?.(
            `${EDGE_URL}/api/v2/rum`,
            new Blob([body], { type: 'text/plain' }),
          )
        )
          return;
      } catch {
        /* fall through */
      }
      void fetch(`${EDGE_URL}/api/v2/rum`, {
        method: 'POST',
        body,
        keepalive: true,
        headers: { 'content-type': 'application/json' },
      }).catch(() => 0);
    };
    addEventListener('visibilitychange', send, { capture: true });
    addEventListener('pagehide', send, { capture: true });
  });
}
