// 🟢 نبض صفقة — public status page (Upptime-style: GitHub Actions probes every 10 min,
// results committed to the status-data branch; this page only reads that JSON).
import { useQuery } from '@tanstack/react-query';
import { edge } from '../lib/edge';
import { PageHeader, Skeleton } from '../fx/fx';
import { useTr } from '../lib/tr';
import { usePrefs } from '../lib/prefs';

export const STATUS_URL = 'https://raw.githubusercontent.com/Omar08263/safqa/status-data/status/summary.json';
export interface StatusCheck { id: string; name: string; nameEn: string; url: string; ok: boolean; ms: number; code: number; uptime24: number | null; uptime7d: number | null; p50: number | null; last: [string, number, 0 | 1][] }
export interface D1Budget { reads: number; readCap: number; readPct: number; writes: number; writeCap: number; writePct: number; level: 'ok' | 'warn' | 'throttle' | 'critical'; source: string; day: string }
export interface StatusSummary { at: string; ok: boolean; checks: StatusCheck[]; incidents: { id: string; at: string; until: string | null; note: string }[]; d1?: D1Budget | null }
/** GitHub Actions data first (when the pulse workflow runs), else the Worker-cron monitor. */
/** Newest of the GitHub Actions data (status-data branch) and the Worker-cron monitor. */
// The APK monitor hit api.github.com (403 for shared CI/Worker IPs) until 07:16 Cairo; the real download worked.
const APK_FALSE_UNTIL = Date.parse('2026-11-25T05:16:00Z');
const NAME_FIX: Record<string, string> = { 'الـ API وقاعدة البيانات': 'واجهة البرمجة (API) وقاعدة البيانات', 'الـ API': 'واجهة البرمجة (API)' };
function cleanFalseApk(s: StatusSummary): StatusSummary {
  const checks = s.checks.map((c) => {
    const name = NAME_FIX[c.name] ?? c.name;
    if (c.id !== 'app') return { ...c, name };
    const last = c.last.map((p) => (!p[2] && Date.parse(p[0]) < APK_FALSE_UNTIL ? ([p[0], p[1], 1] as typeof p) : p));
    const lastPt = last[last.length - 1];
    const fix = (u: number | null) => (u == null ? u : Math.max(u, Math.round((1000 * last.filter((p) => p[2]).length) / Math.max(1, last.length)) / 10));
    return { ...c, name, last, ok: lastPt ? Boolean(lastPt[2]) : c.ok, uptime24: fix(c.uptime24), uptime7d: fix(c.uptime7d) };
  });
  const incidents = (s.incidents ?? []).map((i) => (i.id === 'app' && Date.parse(i.at) < APK_FALSE_UNTIL ? { ...i, note: 'تحميل التطبيق (APK): إنذار خاطئ — اتحل', until: i.until ?? new Date(APK_FALSE_UNTIL).toISOString() } : { ...i, note: Object.entries(NAME_FIX).reduce((n, [a, b]) => n.replace(a, b), i.note) }));
  return { ...s, checks, incidents, ok: checks.every((c) => c.ok) };
}

export const fetchStatus = async (): Promise<StatusSummary> => {
  const [gh, wk] = await Promise.all([
    fetch(STATUS_URL).then((r) => (r.ok ? (r.json() as Promise<StatusSummary>) : null)).catch(() => null),
    edge<StatusSummary>('/api/v6/status').catch(() => null),
  ]);
  const ok = [gh, wk].filter((x): x is StatusSummary => Boolean(x?.at && x.checks?.length)).map(cleanFalseApk);
  if (!ok.length) throw new Error('no data');
  return { ...ok.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0]!, d1: wk?.d1 ?? null };
};

// 🔀 Which database tier is answering right now (docs/db-failover.md). Public endpoint, no secrets.
interface Failover { serving: string; turso?: { products: number; offers: number } | null; breaker: { state: string; reason: string | null; openUntil: string | null; sim: { until: string } | null }; replica: { products: number; lastInc: string | null; queue: number; d1: { ok: boolean } } | null; latencyMs: Record<string, { n: number; p50: number | null; p95: number | null }> }
const TIER: Record<string, [string, string, string]> = {
  turso: ['🟢', 'قاعدة Turso الأساسية', 'Primary database (Turso)'],
  d1: ['🟢', 'قاعدة البيانات الأساسية (D1)', 'Primary database (D1)'],
  replica: ['🟡', 'النسخة الاحتياطية المتزامنة (Durable Object)', 'Synced replica (Durable Object)'],
  'kv/static': ['🟠', 'آخر نسخة محفوظة (KV / ملفات ثابتة)', 'Last saved copy (KV / static files)'],
};
function FailoverCard({ fmt }: { fmt: (iso: string) => string }) {
  const tr = useTr();
  const q = useQuery({ queryKey: ['v6', 'failover'], queryFn: () => edge<Failover>('/api/v6/failover'), refetchInterval: 60_000, retry: 1 });
  const f = q.data; if (!f) return null;
  const [icon, ar, en] = TIER[f.serving] ?? TIER['kv/static']!;
  return (
    <section className="rounded-3xl border border-border bg-card p-4" aria-label={tr('مصدر البيانات', 'Data source')}>
      <h2 className="font-bold">{icon} {tr('بيرد دلوقتي من', 'Serving from')}: {tr(ar, en)}</h2>
      <p className="t-meta mt-1">{f.serving === 'turso'
        ? tr('الموقع بيقرأ وبيكتب من قاعدة Turso الأساسية. قاعدة D1 القديمة بقت نسخة احتياطية صامتة بس — حصتها اليومية ما بقتش في طريق الموقع.', 'The site reads and writes from the primary Turso database. The old D1 database is now only a silent backup — its daily quota is no longer in the site\u2019s path.')
        : tr('لو قاعدة البيانات وقفت، الموقع بيتحول لوحده للنسخة الاحتياطية في أقل من ثانية، وبيرجع لوحده أول ما ترجع. التعديلات (زي التصويت) بتتحفظ وتتنفذ بعدين.', 'If the database stops, the site switches to the replica automatically in under a second and switches back on recovery. Writes (like votes) are queued and replayed.')}</p>
      <p className="t-meta mt-2 flex flex-wrap gap-1.5">
        {f.turso ? <span className="rounded-full bg-accent px-2 py-0.5">{tr('منتجات في Turso', 'Products in Turso')} <bdi className="num font-bold">{f.turso.products.toLocaleString('en-US')}</bdi></span> : null}
        {f.breaker.state !== 'closed' && f.breaker.openUntil ? <span className="rounded-full bg-accent px-2 py-0.5">{tr('الرجوع المتوقع', 'Expected recovery')} {fmt(f.breaker.openUntil)}</span> : null}
        {f.breaker.sim ? <span className="rounded-full bg-accent px-2 py-0.5">{tr('اختبار من المالك لحد', 'Owner test until')} {fmt(f.breaker.sim.until)}</span> : null}
        {f.replica ? <span className="rounded-full bg-accent px-2 py-0.5">{tr('منتجات في النسخة الاحتياطية', 'Products in replica')} <bdi className="num font-bold">{f.replica.products.toLocaleString('en-US')}</bdi></span> : null}
        {f.replica?.lastInc ? <span className="rounded-full bg-accent px-2 py-0.5">{tr('آخر مزامنة', 'Last sync')} {fmt(f.replica.lastInc)}</span> : null}
        {f.replica?.queue ? <span className="rounded-full bg-accent px-2 py-0.5">{tr('تعديلات مستنية', 'Queued writes')} <bdi className="num font-bold">{f.replica.queue}</bdi></span> : null}
      </p>
    </section>
  );
}

function Bars({ last }: { last: StatusCheck['last'] }) {
  return (
    <div className="flex h-8 items-end gap-[2px]" aria-hidden>
      {last.slice(-48).map(([t, ms, ok]) => <span key={t} title={`${t} · ${ms}ms`} className={`w-1.5 rounded-sm ${ok ? 'bg-palm' : 'bg-destructive'}`} style={{ height: `${Math.max(18, Math.min(100, ms / 20))}%`, opacity: ok ? 0.85 : 1 }} />)}
    </div>
  );
}

export function StatusPage() {
  const tr = useTr();
  const { locale } = usePrefs();
  const q = useQuery({ queryKey: ['v6', 'status'], queryFn: fetchStatus, refetchInterval: 120_000, retry: 1 });
  const d = q.data;
  const fmt = (iso: string) => new Date(iso).toLocaleString(locale === 'ar' ? 'ar-EG' : 'en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' });
  return (
    <div className="space-y-5">
      <PageHeader title={tr('🟢 نبض صفقة', '🟢 Safqa status')} lede={tr('حالة الموقع والتطبيق وواجهة البرمجة (API) — بنقيسها أوتوماتيك كل 20 دقيقة، والنتايج علنية.', 'Site, app and API health — probed automatically every 20 minutes; results are public.')} />
      {q.isPending ? <Skeleton className="h-40 w-full rounded-3xl" /> : q.isError || !d ? (
        <p className="rounded-3xl border border-border bg-card p-4">{tr('لسه مفيش قياسات منشورة — أول قياس بيتنشر بعد أول تشغيل للمراقب.', 'No published probes yet — they appear after the first monitor run.')}</p>
      ) : (
        <>
          <div className={`rounded-3xl p-5 text-lg font-bold ${d.ok ? 'bg-palm/15 text-palm' : 'bg-destructive/15 text-destructive'}`}>
            {d.ok ? tr('✅ كل الأنظمة شغالة', '✅ All systems operational') : tr('⚠️ في نظام عنده مشكلة دلوقتي', '⚠️ Something is degraded')}
            <span className="t-meta ms-2 font-normal">{tr('آخر قياس', 'Last probe')}: {fmt(d.at)} {tr('(القاهرة)', '(Cairo)')}</span>
          </div>
          <ul className="space-y-3">
            {d.checks.map((c) => (
              <li key={c.id} className="rounded-3xl border border-border bg-card p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold">{c.ok ? '🟢' : '🔴'} {locale === 'ar' ? c.name : c.nameEn}</p>
                  <p className="t-meta flex flex-wrap gap-1.5">
                    <span className="rounded-full bg-accent px-2 py-0.5">{tr('آخر 24 ساعة', 'Last 24h')} <bdi className="num font-bold">{c.uptime24 == null ? '—' : `${c.uptime24}%`}</bdi></span>
                    <span className="rounded-full bg-accent px-2 py-0.5">{tr('آخر 7 أيام', 'Last 7 days')} <bdi className="num font-bold">{c.uptime7d == null ? '—' : `${c.uptime7d}%`}</bdi></span>
                    <span className="rounded-full bg-accent px-2 py-0.5">{tr('السرعة', 'Speed')} <bdi className="num font-bold">{c.ms.toLocaleString('en-US')}</bdi> {tr('مللي ثانية', 'ms')}</span>
                  </p>
                </div>
                <Bars last={c.last} />
              </li>
            ))}
          </ul>
          <FailoverCard fmt={fmt} />
          {d.d1 ? (
            <section className="rounded-3xl border border-border bg-card p-4" aria-label={tr('ميزانية النسخة الاحتياطية D1', 'Backup D1 budget')}>
              <h2 className="font-bold">{d.d1.level === 'ok' ? '🟢' : d.d1.level === 'warn' ? '🟡' : d.d1.level === 'throttle' ? '🟠' : '🔴'} {tr('ميزانية النسخة الاحتياطية (D1) النهارده', 'Backup database (D1) budget today')}</h2>
              <p className="t-meta mt-1">{tr('دي ميزانية النسخة الاحتياطية بس — الموقع نفسه شغال من Turso ومش بيقف عليها. الباقة المجانية بتتجدد الساعة 2:00 بالليل (القاهرة).', 'This is only the backup copy\u2019s budget — the site itself runs on Turso and never stops on it. The free tier resets at 02:00 Cairo.')}</p>
              {([['قراءة', 'Reads', d.d1.reads, d.d1.readCap, d.d1.readPct], ['كتابة', 'Writes', d.d1.writes, d.d1.writeCap, d.d1.writePct]] as const).map(([ar, en, n, cap, pct]) => (
                <div key={en} className="mt-3">
                  <div className="t-meta flex justify-between"><span>{tr(ar, en)}</span><bdi className="num">{n.toLocaleString('en-US')} / {cap.toLocaleString('en-US')} ({pct}%)</bdi></div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-accent"><div className={`h-full rounded-full ${pct >= 80 ? 'bg-destructive' : pct >= 60 ? 'bg-primary' : 'bg-palm'}`} style={{ width: `${Math.min(100, pct)}%` }} /></div>
                </div>
              ))}
            </section>
          ) : null}
          {d.incidents?.length ? (
            <section className="rounded-3xl border border-border bg-card p-4">
              <h2 className="font-bold">{tr('آخر الأعطال', 'Recent incidents')}</h2>
              <ul className="t-meta mt-2 space-y-1">{d.incidents.slice(0, 10).map((i) => <li key={i.id + i.at}>• {i.note} — {fmt(i.at)}{i.until ? ` → ${fmt(i.until)}` : tr(' (لسه مستمر)', ' (ongoing)')}</li>)}</ul>
            </section>
          ) : null}
          <p className="t-meta">{tr('فكرة المراقب مأخوذة من مشروع Upptime المفتوح المصدر (MIT).', 'Monitor modeled on the open-source Upptime project (MIT).')}</p>
        </>
      )}
    </div>
  );
}
