import { Bell, CheckCheck, Crown, Megaphone, Settings2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '../ui/button';
import {
  c2Api,
  extractGuardAlert,
  type GuardAlertPayload,
  type NotificationCategory,
  type NotificationItem,
  type NotificationPreferences,
  type VerificationSummary,
} from '../../lib/community-v2';

const PREF_LABELS: { key: keyof NotificationPreferences; label: string }[] = [
  { key: 'deals', label: '⚡ عروض الفلاش ونزول الأسعار' },
  { key: 'rewards', label: '🎁 المكافآت والنقاط وفتح الميزات' },
  { key: 'reports', label: '🛡️ نتائج البلاغات والشكاوى' },
  { key: 'social', label: '💬 التفاعلات والردود والمنشن' },
  { key: 'announcements', label: '👑 رسائل المؤسس والإعلانات العامة' },
  { key: 'quietHours', label: '🌙 ساعات الهدوء (كتم الإشعارات غير العاجلة)' },
];

export function NotificationsCenterButton({
  signedIn,
  verification,
  onGuardAlert,
}: {
  signedIn: boolean;
  verification: VerificationSummary | null;
  onGuardAlert: (alert: GuardAlertPayload) => void;
}) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'list' | 'prefs' | 'broadcast'>('list');
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [prefs, setPrefs] = useState<NotificationPreferences>({
    deals: true,
    rewards: true,
    reports: true,
    social: true,
    announcements: true,
    quietHours: false,
  });

  // Founder broadcast form
  const [bCat, setBCat] = useState<NotificationCategory>('announcements');
  const [bTitle, setBTitle] = useState('');
  const [bBody, setBBody] = useState('');
  const [sending, setSending] = useState(false);

  async function refresh() {
    if (!signedIn) return;
    try {
      const r = await c2Api.notifications();
      setItems(r.items ?? []);
      setUnread(r.unreadCount ?? 0);
      if (r.preferences) setPrefs(r.preferences);
    } catch {
      /* ignore offline */
    }
  }

  useEffect(() => {
    void refresh();
  }, [signedIn]);

  async function togglePref(key: keyof NotificationPreferences) {
    const next = { ...prefs, [key]: !prefs[key] };
    setPrefs(next);
    try {
      const r = await c2Api.saveNotificationPrefs({ [key]: next[key] });
      setPrefs(r.preferences);
      void refresh();
    } catch (e) {
      onGuardAlert(extractGuardAlert(e));
    }
  }

  async function markAllRead() {
    try {
      await c2Api.markNotificationsRead('all');
      setItems((prev) => prev.map((x) => ({ ...x, read: true })));
      setUnread(0);
    } catch (e) {
      onGuardAlert(extractGuardAlert(e));
    }
  }

  async function sendBroadcast() {
    if (!bTitle.trim() || !bBody.trim() || sending) return;
    setSending(true);
    try {
      await c2Api.broadcastNotification({ category: bCat, titleAr: bTitle.trim(), bodyAr: bBody.trim() });
      setBTitle('');
      setBBody('');
      setView('list');
      void refresh();
    } catch (e) {
      onGuardAlert(extractGuardAlert(e));
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          setOpen(true);
          void refresh();
        }}
        className="relative"
      >
        <Bell className="h-4 w-4" />
        <span>الإشعارات</span>
        {unread > 0 ? (
          <span className="num -mr-1 rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-black text-zinc-950">
            {unread}
          </span>
        ) : null}
      </Button>

      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-5">
          <div className="flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-border bg-card shadow-2xl">
            <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-primary" />
                <h3 className="text-sm font-extrabold">مركز الإشعارات الفوري</h3>
              </div>
              <div className="flex items-center gap-1.5">
                {verification?.isFounder ? (
                  <button
                    type="button"
                    onClick={() => setView(view === 'broadcast' ? 'list' : 'broadcast')}
                    title="إرسال إشعار للجميع"
                    className="rounded-full bg-amber-500/15 p-1.5 text-amber-300 hover:bg-amber-500/25"
                  >
                    <Megaphone className="h-4 w-4" />
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setView(view === 'prefs' ? 'list' : 'prefs')}
                  title="إعدادات الإشعارات"
                  className="rounded-full bg-accent p-1.5 text-muted hover:text-foreground"
                >
                  <Settings2 className="h-4 w-4" />
                </button>
                <button type="button" onClick={() => setOpen(false)} className="rounded-full p-1.5 hover:bg-accent">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {view === 'prefs' ? (
                <div className="space-y-2.5">
                  <p className="text-xs font-bold text-muted">تحكم بالكامل في الإشعارات التي تصلك:</p>
                  {PREF_LABELS.map((p) => (
                    <label
                      key={p.key}
                      className="flex cursor-pointer items-center justify-between rounded-2xl border border-border bg-accent/40 px-3.5 py-2.5 text-xs"
                    >
                      <span className="font-semibold">{p.label}</span>
                      <input
                        type="checkbox"
                        checked={prefs[p.key]}
                        onChange={() => togglePref(p.key)}
                        className="h-4 w-4 accent-amber-400"
                      />
                    </label>
                  ))}
                </div>
              ) : view === 'broadcast' && verification?.isFounder ? (
                <div className="space-y-3">
                  <p className="flex items-center gap-1.5 text-xs font-extrabold text-amber-300">
                    <Crown className="h-4 w-4" /> إرسال إشعار فوري لجميع مستخدمي صفقة
                  </p>
                  <select
                    value={bCat}
                    onChange={(e) => setBCat(e.target.value as NotificationCategory)}
                    className="h-10 w-full rounded-xl border border-border bg-accent/50 px-3 text-xs outline-none"
                  >
                    <option value="announcements">👑 إعلان عام من المؤسس</option>
                    <option value="deals">⚡ عرض فلاش عاجل</option>
                    <option value="social">💬 تحديث مجتمعي</option>
                  </select>
                  <input
                    value={bTitle}
                    onChange={(e) => setBTitle(e.target.value)}
                    placeholder="عنوان الإشعار…"
                    className="h-10 w-full rounded-xl border border-border bg-accent/50 px-3 text-xs outline-none"
                  />
                  <textarea
                    rows={3}
                    value={bBody}
                    onChange={(e) => setBBody(e.target.value)}
                    placeholder="نص الرسالة التي ستصل للمستخدمين فوراً…"
                    className="w-full rounded-xl border border-border bg-accent/50 p-3 text-xs outline-none"
                  />
                  <Button className="w-full" onClick={sendBroadcast} disabled={!bTitle.trim() || !bBody.trim() || sending}>
                    {sending ? 'جاري البث…' : 'إرسال الإشعار للجميع الآن 📣'}
                  </Button>
                </div>
              ) : (
                <>
                  {items.length > 0 ? (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={markAllRead}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-primary hover:underline"
                      >
                        <CheckCheck className="h-3.5 w-3.5" /> تحديد الكل كمقروء
                      </button>
                    </div>
                  ) : null}
                  {items.length === 0 ? (
                    <p className="py-10 text-center text-xs text-muted">
                      لا توجد إشعارات جديدة — ستصلك إشعارات فورية عند العروض والمكافآت ونتائج البلاغات.
                    </p>
                  ) : null}
                  {items.map((n) => (
                    <div
                      key={n.id}
                      className={`rounded-2xl border p-3 text-xs space-y-1 ${
                        n.fromFounder
                          ? 'border-amber-400/50 bg-amber-500/10'
                          : n.read
                            ? 'border-border bg-accent/25 opacity-80'
                            : 'border-primary/40 bg-primary/10'
                      }`}
                    >
                      <p className="font-bold">{n.titleAr}</p>
                      <p className="text-[11px] leading-relaxed text-muted">{n.bodyAr}</p>
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
