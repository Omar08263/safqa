// Honest restriction (2026-12-09) — replaces the old «full expulsion»
// (fake crash / redirect trap / fake NXDOMAIN / 2019 dark room).
// A flagged visitor sees ONE clear Arabic page: access is restricted, the
// general reason, when it ends, and the appeal button. Level 1 ('limited')
// only pauses games + guard chat; level 2+ ('restricted') locks the gate.
import { EDGE_URL } from '../lib/edge';

export type ExpelMode = 'limited' | 'restricted';
export interface Restriction { level: number; until: number | null; reason: string }

const EVT = 'safqa:restricted';

/** Appeal form for a wrongly-flagged visitor (plain page, no scam patterns). */
export function appealUrl(fp?: string): string {
  const f = fp ?? '';
  return `${EDGE_URL}/api/v6/access/expel?appeal=1${f ? `&fp=${encodeURIComponent(f)}` : ''}`;
}

/** Ask the gate to show the restriction page (works from anywhere, e.g. the data layer). */
export function announceRestriction(r: Restriction | null | undefined): void {
  try { window.dispatchEvent(new CustomEvent<Restriction | null>(EVT, { detail: r ?? null })); } catch { /* no window */ }
}

export function onRestriction(fn: (r: Restriction | null) => void): () => void {
  const h = (e: Event) => fn((e as CustomEvent<Restriction | null>).detail ?? null);
  window.addEventListener(EVT, h);
  return () => window.removeEventListener(EVT, h);
}

/** Act on any gate/games response: true when the visitor is now restricted. */
export function handleExpel(mode: string | null | undefined, r?: Restriction | null): boolean {
  if (mode === 'restricted') { announceRestriction(r ?? null); return true; }
  return false;
}

export function fmtUntil(ms: number | null): string {
  if (ms == null) return '';
  try {
    return new Intl.DateTimeFormat('ar-EG', { timeZone: 'Africa/Cairo', weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }).format(new Date(ms));
  } catch { return new Date(ms).toLocaleString(); }
}
