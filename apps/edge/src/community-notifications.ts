// Next-Gen Instant Notifications Center with Broadcasts & Granular User Controls (Zero-D1, 100% KV-backed)
import { type Env, nowIso, parseJ, uid } from './util';

export type NotificationCategory = 'deals' | 'rewards' | 'reports' | 'social' | 'announcements';

export interface NotificationItem {
  id: string;
  category: NotificationCategory;
  titleAr: string;
  bodyAr: string;
  link?: string | null;
  fromFounder?: boolean;
  broadcast?: boolean;
  critical?: boolean;
  createdAt: string;
}

export interface NotificationPreferences {
  deals: boolean;
  rewards: boolean;
  reports: boolean;
  social: boolean;
  announcements: boolean;
  quietHours: boolean;
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPreferences = {
  deals: true,
  rewards: true,
  reports: true,
  social: true,
  announcements: true,
  quietHours: false,
};

const KV_USER_NOTIFS = (userId: string) => `ntf:u:${userId}`;
const KV_BROADCASTS = 'ntf:broadcasts:v1';
const KV_PREFS = (userId: string) => `ntf:prefs:${userId}`;
const KV_READ = (userId: string) => `ntf:read:${userId}`;

export async function readNotificationPrefs(env: Env, userId: string): Promise<NotificationPreferences> {
  const raw = await env.KV.get(KV_PREFS(userId)).catch(() => null);
  const parsed = parseJ<Partial<NotificationPreferences>>(raw, {});
  return { ...DEFAULT_NOTIFICATION_PREFS, ...parsed };
}

export async function saveNotificationPrefs(
  env: Env,
  userId: string,
  patch: Partial<NotificationPreferences>,
): Promise<NotificationPreferences> {
  const cur = await readNotificationPrefs(env, userId);
  const next: NotificationPreferences = {
    deals: typeof patch.deals === 'boolean' ? patch.deals : cur.deals,
    rewards: typeof patch.rewards === 'boolean' ? patch.rewards : cur.rewards,
    reports: typeof patch.reports === 'boolean' ? patch.reports : cur.reports,
    social: typeof patch.social === 'boolean' ? patch.social : cur.social,
    announcements: typeof patch.announcements === 'boolean' ? patch.announcements : cur.announcements,
    quietHours: typeof patch.quietHours === 'boolean' ? patch.quietHours : cur.quietHours,
  };
  await env.KV.put(KV_PREFS(userId), JSON.stringify(next), { expirationTtl: 180 * 24 * 3600 }).catch(() => undefined);
  return next;
}

export async function pushUserNotification(
  env: Env,
  userId: string,
  input: Omit<NotificationItem, 'id' | 'createdAt'>,
): Promise<NotificationItem> {
  const item: NotificationItem = {
    ...input,
    id: uid('ntf_'),
    createdAt: nowIso(),
  };
  const cur = parseJ<NotificationItem[]>(await env.KV.get(KV_USER_NOTIFS(userId)).catch(() => null), []);
  await env.KV.put(KV_USER_NOTIFS(userId), JSON.stringify([item, ...cur].slice(0, 80)), {
    expirationTtl: 30 * 24 * 3600,
  }).catch(() => undefined);
  return item;
}

export async function pushBroadcastNotification(
  env: Env,
  input: {
    category: NotificationCategory;
    titleAr: string;
    bodyAr: string;
    link?: string | null;
    fromFounder?: boolean;
    critical?: boolean;
  },
): Promise<NotificationItem> {
  const item: NotificationItem = {
    id: uid('brc_'),
    category: input.category,
    titleAr: input.titleAr,
    bodyAr: input.bodyAr,
    link: input.link ?? null,
    fromFounder: input.fromFounder ?? true,
    broadcast: true,
    critical: Boolean(input.critical),
    createdAt: nowIso(),
  };
  const cur = parseJ<NotificationItem[]>(await env.KV.get(KV_BROADCASTS).catch(() => null), []);
  await env.KV.put(KV_BROADCASTS, JSON.stringify([item, ...cur].slice(0, 60)), {
    expirationTtl: 30 * 24 * 3600,
  }).catch(() => undefined);
  return item;
}

export async function listMergedNotifications(env: Env, userId: string): Promise<{
  items: (NotificationItem & { read: boolean })[];
  unreadCount: number;
  preferences: NotificationPreferences;
}> {
  const [personalRaw, brcRaw, readRaw, prefs] = await Promise.all([
    env.KV.get(KV_USER_NOTIFS(userId)).catch(() => null),
    env.KV.get(KV_BROADCASTS).catch(() => null),
    env.KV.get(KV_READ(userId)).catch(() => null),
    readNotificationPrefs(env, userId),
  ]);
  const personal = parseJ<NotificationItem[]>(personalRaw, []);
  const broadcasts = parseJ<NotificationItem[]>(brcRaw, []);
  const readSet = new Set<string>(parseJ<string[]>(readRaw, []));

  const merged = [...personal, ...broadcasts]
    .filter((n) => {
      if (!prefs[n.category]) return false;
      if (prefs.quietHours && !n.critical) return false;
      return true;
    })
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, 80)
    .map((n) => ({ ...n, read: readSet.has(n.id) }));

  const unreadCount = merged.filter((x) => !x.read).length;
  return { items: merged, unreadCount, preferences: prefs };
}

export async function markNotificationsRead(
  env: Env,
  userId: string,
  notificationId?: string | 'all',
): Promise<{ unreadCount: number }> {
  const { items } = await listMergedNotifications(env, userId);
  const readSet = new Set<string>(parseJ<string[]>(await env.KV.get(KV_READ(userId)).catch(() => null), []));
  if (!notificationId || notificationId === 'all') {
    for (const it of items) readSet.add(it.id);
  } else {
    readSet.add(notificationId);
  }
  await env.KV.put(KV_READ(userId), JSON.stringify(Array.from(readSet).slice(-200)), {
    expirationTtl: 60 * 24 * 3600,
  }).catch(() => undefined);
  const unreadCount = items.filter((x) => !readSet.has(x.id)).length;
  return { unreadCount };
}
