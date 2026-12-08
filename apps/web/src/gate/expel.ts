// «الطرد الكامل» — client choke point. The redirect trap is a top-level
// navigation to the Worker's expel chain: the server answers 302 after 302
// until the BROWSER itself gives up and shows its real ERR_TOO_MANY_REDIRECTS
// page. One navigation, no client loop, reversible (tab close / cooldown end).
import { EDGE_URL } from '../lib/edge';
import { getFingerprint } from './games/fingerprint';

export type ExpelMode = 'tarpit' | 'crash' | 'redirect' | 'nxdomain';

/** URL of the expel chain (the Worker 302s in a loop while the penalty lasts). */
export function expelUrl(fp?: string): string {
  const f = fp ?? '';
  return `${EDGE_URL}/api/v6/access/expel${f ? `?fp=${encodeURIComponent(f)}` : ''}`;
}

/** Appeal form for a wrongly-flagged visitor (plain page, no scam patterns). */
export function appealUrl(fp?: string): string {
  const f = fp ?? '';
  return `${EDGE_URL}/api/v6/access/expel?appeal=1${f ? `&fp=${encodeURIComponent(f)}` : ''}`;
}

/** Fire the redirect trap: leave the site for the expel chain. */
export function triggerExpelRedirect(fp?: string): void {
  try {
    const f = fp ?? getFingerprint();
    // location.replace: no history entry back into the site for the trap.
    location.replace(expelUrl(f));
  } catch { /* navigation unavailable — the gate stays locked */ }
}

/** Act on an expel mode returned by any gate/games response. Returns true if it acted. */
export function handleExpel(mode: string | null | undefined, fp?: string): boolean {
  if (mode === 'redirect') { triggerExpelRedirect(fp); return true; }
  return false;
}
