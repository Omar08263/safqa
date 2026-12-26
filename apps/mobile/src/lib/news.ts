// «نشرة صفقة» in the app: bundled seed → refreshed from /api/v2/news (cached), «seen» flags kept on the device (AsyncStorage)
// and on the account (POST /api/v2/news/seen, batched, signed-in only). Same ids as the site: n:<entry> read, f:<feature> opened.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useSyncExternalStore } from 'react';
import { api, API_URL, getAuth } from './api';
import seedDoc from './news-seed.json';

export type Badge = 'جديد' | 'حصري' | 'تحديث';
export interface NewsEntry {
  id: string; kind: 'feature' | 'update' | 'announcement' | 'deal' | 'store'; aud: 'all' | 'users' | 'hub'; badge: Badge;
  title: string; summary: string; bullets: string[]; image: string; accent: string; cta?: { label: string; to: string }; feature?: string;
  where: string[]; story: boolean; pinned?: boolean; store?: string; productId?: string; at: string;
}
interface Doc { badgeDays: number; items: NewsEntry[] }
const CACHE = 'safqa.news.cache.v1';
const SEEN = 'safqa.news.seen.v1';
export const STORY_SHOWN = 'safqa.news.storyShown.v1';
const DAY = 86400_000;

const forApp = (items: NewsEntry[]) => items.filter((e) => e.aud !== 'hub' && e.where.includes('app'));
const order = (items: NewsEntry[]) => [...items].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || Date.parse(b.at) - Date.parse(a.at));
let doc: Doc = { badgeDays: seedDoc.badgeDays, items: order(forApp(seedDoc.items as unknown as NewsEntry[])) };
let seen = new Set<string>();
let hydrating: Promise<void> | null = null;
let version = 0;
const subs = new Set<() => void>();
const emit = () => { version++; for (const s of subs) s(); };

export function hydrateNews(): Promise<void> {
  hydrating ??= (async () => {
    try {
      const [c, sn] = await Promise.all([AsyncStorage.getItem(CACHE), AsyncStorage.getItem(SEEN)]);
      if (c) { const j = JSON.parse(c) as Doc; if (j?.items?.length) doc = { badgeDays: j.badgeDays ?? 21, items: order(forApp(j.items)) }; }
      if (sn) seen = new Set(JSON.parse(sn) as string[]);
    } catch { /* offline defaults stay */ }
    emit();
    void refreshNews();
  })();
  return hydrating;
}
/** A brand-new install gets the onboarding, so nothing in today's feed is «new» to it — badges start from the next release. */
export async function seedSeenForNewInstall() {
  await hydrateNews();
  if (seen.size) return;
  for (const e of doc.items) { seen.add(`n:${e.id}`); if (e.feature) seen.add(`f:${e.feature}`); }
  await AsyncStorage.setItem(SEEN, JSON.stringify([...seen]));
  emit();
}
export const getNews = () => doc;
export async function refreshNews() {
  try {
    const r = await fetch(`${API_URL}/api/v2/news`, { signal: AbortSignal.timeout?.(10_000) });
    if (!r.ok) return;
    const j = (await r.json()) as Doc;
    if (!j?.items?.length) return;
    doc = { badgeDays: j.badgeDays ?? 21, items: order(forApp(j.items)) };
    void AsyncStorage.setItem(CACHE, JSON.stringify(j));
    emit();
  } catch { /* offline */ }
  void syncSeen();
}

const queue = new Set<string>();
let timer: ReturnType<typeof setTimeout> | null = null;
const signedIn = () => Boolean(getAuth().user);
async function flush() {
  timer = null;
  if (!queue.size || !signedIn()) return;
  const ids = [...queue].slice(0, 40);
  try {
    const j = await api<{ ok?: boolean }>('/api/v2/news/seen', { body: { ids } });
    if (j?.ok) for (const i of ids) queue.delete(i);
  } catch { /* retried on the next mark */ }
}
export function markSeen(ids: string | string[]) {
  const list = (Array.isArray(ids) ? ids : [ids]).filter((i) => i && !seen.has(i));
  if (!list.length) return;
  for (const i of list) { seen.add(i); queue.add(i); }
  void AsyncStorage.setItem(SEEN, JSON.stringify([...seen].slice(-400)));
  emit();
  if (signedIn() && !timer) timer = setTimeout(() => void flush(), 2500);
}
let synced = false;
async function syncSeen() {
  if (synced || !signedIn()) return;
  synced = true;
  try {
    const j = await api<{ seen?: string[] }>('/api/v2/news/seen');
    const remote = new Set(j.seen ?? []);
    let changed = false;
    for (const i of remote) if (!seen.has(i)) { seen.add(i); changed = true; }
    if (changed) { void AsyncStorage.setItem(SEEN, JSON.stringify([...seen].slice(-400))); emit(); }
    for (const i of [...seen].filter((x) => !remote.has(x)).slice(-40)) queue.add(i);
    void flush();
  } catch { synced = false; }
}

export function useNews() {
  useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => version, () => version);
  useEffect(() => { void hydrateNews(); }, []);
  return { items: doc.items, badgeDays: doc.badgeDays };
}
const fresh = (e: NewsEntry, days: number) => Date.now() - Date.parse(e.at) < days * DAY;
export const isSeen = (id: string) => seen.has(id);
export const featureKey = (e: NewsEntry) => (e.feature ? `f:${e.feature}` : '');
export const unreadEntries = (items: NewsEntry[]) => items.filter((e) => fresh(e, 45) && !seen.has(`n:${e.id}`));
export const storyEntries = (items: NewsEntry[]) => items.filter((e) => e.story && e.kind !== 'announcement');
export function useUnread() { const { items } = useNews(); const list = unreadEntries(items); return { count: list.length, list }; }
/** Where a card's button leads: an app screen when there is one, else the same page on the site. */
export const APP_ROUTES: Record<string, string> = { '/drops': '/drops', '/radar': '/radar', '/tools': '/tools', '/settings': '/settings', '/account': '/account', '/add': '/add', '/whats-new': '/whats-new' };
