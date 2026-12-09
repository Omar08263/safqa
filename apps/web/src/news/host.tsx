// Mounted once in the shell: opens «اعرف الجديد» after an update (once per set of new entries), marks a feature's badge
// as seen when its page is opened, and exposes openStory() to the whole app. The story chunk loads on demand.
import { Link, useRouterState } from '@tanstack/react-router';
import { Newspaper } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { NewBadge } from '../design/new-badge';
import { type NewsEntry, markRouteSeen, markSeen, seedSeenForNewVisitor, storyEntries, unreadEntries, useNews, useUnread } from '../lib/news';
import { readLocal, writeLocal } from '../lib/local';
import { claimAutoPopup } from '../lib/popups';
import { useFlag } from '../lib/remote';

const Story = lazy(() => import('./story').then((m) => ({ default: m.BulletinStory })));
const OPEN = 'safqa:story';
const SHOWN = 'safqa.story.shown.v1';
export const openStory = (id?: string) => window.dispatchEvent(new CustomEvent(OPEN, { detail: id }));

const NO_AUTO = /^\/(login|auth|admin|news)(\/|$)/;

export function NewsHost() {
  const { items } = useNews();
  const enabled = useFlag('whats_new');
  const path = useRouterState({ select: (s) => s.location.pathname });
  const [open, setOpen] = useState<{ entries: NewsEntry[]; startId?: string } | null>(null);

  // opening a feature hides its badge (device + account)
  useEffect(() => { markRouteSeen(path); }, [path, items]);
  // a «new store» badge stays visible for a few seconds on /stores, then counts as seen
  useEffect(() => {
    if (!path.startsWith('/stores')) return undefined;
    const t = window.setTimeout(() => markSeen(items.filter((e) => e.kind === 'store').map((e) => `n:${e.id}`)), 8000);
    return () => clearTimeout(t);
  }, [path, items]);
  // brand-new visitors: nothing is "new" yet
  useEffect(() => {
    const onboarded = readLocal<boolean>('safqa.welcome.v4', false) || readLocal<boolean>('safqa.tourDone.v1', false);
    if (!onboarded) seedSeenForNewVisitor();
  }, []);
  // after an update: one walkthrough of the unread features
  useEffect(() => {
    if (!enabled || NO_AUTO.test(path)) return undefined;
    const onboarded = readLocal<boolean>('safqa.welcome.v4', false) || readLocal<boolean>('safqa.tourDone.v1', false);
    if (!onboarded) return undefined;
    const fresh = unreadEntries(items).filter((e) => e.story && e.kind !== 'announcement');
    if (!fresh.length) return undefined;
    const key = fresh.map((e) => e.id).sort().join(',');
    if (readLocal<string>(SHOWN, '') === key) return undefined;
    const t = window.setTimeout(() => {
      if (!claimAutoPopup()) return; // another popup owns this visit — try again next time, never stack
      writeLocal(SHOWN, key);
      setOpen({ entries: fresh });
    }, 2200);
    return () => clearTimeout(t);
  }, [enabled, items, path]);
  useEffect(() => {
    const h = (e: Event) => { const all = storyEntries(items); if (all.length) setOpen({ entries: all, startId: (e as CustomEvent<string | undefined>).detail }); };
    window.addEventListener(OPEN, h);
    return () => window.removeEventListener(OPEN, h);
  }, [items]);

  if (!open) return null;
  return <Suspense fallback={null}><Story entries={open.entries} startId={open.startId} onClose={() => setOpen(null)} /></Suspense>;
}

/** Header button: «نشرة صفقة» with the unread count (gold) or nothing when all read. Hidden on narrow phones (the menu has it). */
export function NewsButton() {
  const { count } = useUnread();
  return (
    <Link to="/news" className="relative hidden h-9 w-9 place-items-center rounded-full hover:bg-accent sm:grid" aria-label={count ? `نشرة صفقة — ${count} جديد` : 'نشرة صفقة'} data-nav-to="/news">
      <Newspaper className="h-4 w-4" />
      {count > 0 ? <span className="absolute -end-1 -top-1"><NewBadge variant="count" count={count} /></span> : null}
    </Link>
  );
}
