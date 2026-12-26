// «نشرة صفقة» client: the feed (compiled-in seed → refreshed from /api/v2/news), «seen» flags and badge helpers.
// Seen flags: localStorage (instant, offline) + the account (users.settings.seen via /api/v2/news/seen, batched, only when signed in).
import { useEffect, useSyncExternalStore } from 'react';
import seedDoc from '../../../../packages/shared/src/news-seed.json';
import { EDGE_URL, getAccess, isJwt, onTokens } from './auth-tokens';

export type Badge = 'جديد' | 'حصري' | 'تحديث';
export interface NewsEntry {
  id: string; kind: 'feature' | 'update' | 'announcement' | 'deal' | 'store'; aud: 'all' | 'users' | 'hub'; badge: Badge;
  title: string; summary: string; bullets: string[]; image: string; accent: string; cta?: { label: string; to: string }; feature?: string;
  where: string[]; story: boolean; pinned?: boolean; store?: string; productId?: string; at: string;
}
export interface NewsDoc { at: string; badgeDays: number; items: NewsEntry[]; source: string }

const CACHE = 'safqa.news.cache.v1';
const SEEN = 'safqa.seen.v1';
const DAY = 86400_000;

const seed = (): NewsDoc => ({ at: '', badgeDays: seedDoc.badgeDays, source: 'seed', items: (seedDoc.items as unknown as NewsEntry[]).filter((e) => e.aud !== 'hub').sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || Date.parse(b.at) - Date.parse(a.at)) });

// ---- tiny external store ----
let doc: NewsDoc = (() => { try { const c = JSON.parse(localStorage.getItem(CACHE) || 'null') as NewsDoc | null; if (c?.items?.length) return c; } catch { /* ignore */ } return seed(); })();
let seen = new Set<string>((() => { try { return JSON.parse(localStorage.getItem(SEEN) || '[]') as string[]; } catch { return []; } })());
let version = 0;
const subs = new Set<() => void>();
const emit = () => { version++; for (const s of subs) s(); };
const sub = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const snap = () => version;

let fetched = false;
export function refreshNews(force = false) {
  if (fetched && !force) return;
  fetched = true;
  fetch(`${EDGE_URL}/api/v2/news`, { signal: AbortSignal.timeout?.(10_000) }).then((r) => (r.ok ? r.json() : null)).then((j: NewsDoc | null) => {
    if (!j?.items?.length) return;
    doc = j;
    try { localStorage.setItem(CACHE, JSON.stringify(j)); } catch { /* quota */ }
    emit();
  }).catch(() => undefined);
}

// ---- seen ----
const persist = () => { try { localStorage.setItem(SEEN, JSON.stringify([...seen].slice(-400))); } catch { /* quota */ } };
let queue = new Set<string>();
let timer = 0;
const signedIn = () => isJwt(getAccess());
function flush() {
  timer = 0;
  if (!queue.size || !signedIn()) return;
  const ids = [...queue].slice(0, 40);
  fetch(`${EDGE_URL}/api/v2/news/seen`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${getAccess()}` }, body: JSON.stringify({ ids }), signal: AbortSignal.timeout?.(10_000) })
    .then((r) => (r.ok ? r.json() : null)).then((j: { ok?: boolean } | null) => { if (j?.ok) for (const i of ids) queue.delete(i); }).catch(() => undefined);
}
export function markSeen(ids: string | string[]) {
  const list = (Array.isArray(ids) ? ids : [ids]).filter((i) => i && !seen.has(i));
  if (!list.length) return;
  for (const i of list) { seen.add(i); queue.add(i); }
  persist();
  emit();
  if (signedIn() && !timer) timer = window.setTimeout(flush, 2500);
}
/** After sign-in: merge the account's flags into this device and push the device's flags up (once per session). */
let synced = false;
export function syncSeen() {
  if (synced || !signedIn()) return;
  synced = true;
  fetch(`${EDGE_URL}/api/v2/news/seen`, { headers: { authorization: `Bearer ${getAccess()}` }, signal: AbortSignal.timeout?.(10_000) }).then((r) => (r.ok ? r.json() : null)).then((j: { seen?: string[] } | null) => {
    const remote = new Set(j?.seen ?? []);
    let changed = false;
    for (const i of remote) if (!seen.has(i)) { seen.add(i); changed = true; }
    if (changed) { persist(); emit(); }
    const up = [...seen].filter((i) => !remote.has(i)).slice(-40);
    for (const i of up) queue.add(i);
    if (queue.size) flush();
  }).catch(() => { synced = false; });
}
export const isSeen = (id: string) => seen.has(id);

export function useNews() {
  useSyncExternalStore(sub, snap, snap);
  useEffect(() => { refreshNews(); syncSeen(); return onTokens(() => { synced = false; syncSeen(); }); }, []);
  return { items: doc.items, badgeDays: doc.badgeDays ?? 21, source: doc.source };
}

// ---- derived ----
const fresh = (e: NewsEntry, days: number, now = Date.now()) => now - Date.parse(e.at) < days * DAY;
const forUsers = (items: NewsEntry[]) => items.filter((e) => e.aud !== 'hub');
export const featureKey = (e: NewsEntry) => (e.feature ? `f:${e.feature}` : '');

/** The entry whose badge should show on the nav item / card that leads to `to` (null once the user opened it or it is old). */
export function badgeEntry(items: NewsEntry[], badgeDays: number, to: string): NewsEntry | null {
  for (const e of forUsers(items)) {
    if (!e.cta || e.cta.to !== to || !e.feature) continue;
    if (e.kind === 'announcement' || !fresh(e, badgeDays)) continue;
    if (!seen.has(featureKey(e))) return e;
  }
  return null;
}
/** Stores flagged «جديد» by a published `store` entry. */
export function newStoreSlugs(items: NewsEntry[], badgeDays: number): Map<string, NewsEntry> {
  const m = new Map<string, NewsEntry>();
  for (const e of items) if (e.kind === 'store' && e.store && fresh(e, badgeDays) && !seen.has(`n:${e.id}`)) m.set(e.store, e);
  return m;
}
export const unreadEntries = (items: NewsEntry[]) => forUsers(items).filter((e) => fresh(e, 45) && !seen.has(`n:${e.id}`));
export const storyEntries = (items: NewsEntry[]) => forUsers(items).filter((e) => e.story && e.kind !== 'announcement');

export function useNewFor(to: string): NewsEntry | null {
  const { items, badgeDays } = useNews();
  return badgeEntry(items, badgeDays, to);
}
export function useUnread() {
  const { items } = useNews();
  const list = unreadEntries(items);
  return { count: list.length, list };
}
/** Any badge visible anywhere (drives the dot on «المزيد»). */
export function useAnyNew(): boolean {
  const { items, badgeDays } = useNews();
  return forUsers(items).some((e) => e.cta && e.feature && e.kind !== 'announcement' && fresh(e, badgeDays) && !seen.has(featureKey(e)));
}
/** Opening a feature's route hides its badge (call with the current pathname). */
export function markRouteSeen(path: string) {
  for (const e of forUsers(doc.items)) if (e.cta && e.feature && (path === e.cta.to || (e.cta.to !== '/' && path.startsWith(`${e.cta.to}/`)))) markSeen(featureKey(e));
}
/** First-ever visitors: nothing is "new" to them — mark the current feed seen so badges start from the next release. */
export function seedSeenForNewVisitor() {
  if (localStorage.getItem(SEEN) != null) return;
  const ids: string[] = [];
  for (const e of doc.items) { ids.push(`n:${e.id}`); if (e.feature) ids.push(featureKey(e)); }
  for (const i of ids) seen.add(i);
  persist();
}
