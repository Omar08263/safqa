import { CheckCircle2, Crown, Lock, ShieldCheck, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../ui/button';
import {
  c2Api,
  extractGuardAlert,
  type GuardAlertPayload,
  type VerificationCatalogItem,
  type VerificationSummary,
  type VerificationType,
} from '../../lib/community-v2';
import { VerificationBadge, VerifiedName } from './verified-name';

export function VerificationCenter({
  catalog,
  summary,
  signedIn,
  userName,
  onUpdated,
  onGuardAlert,
}: {
  catalog: VerificationCatalogItem[];
  summary: VerificationSummary | null;
  signedIn: boolean;
  userName?: string;
  onUpdated: (next: VerificationSummary) => void;
  onGuardAlert: (alert: GuardAlertPayload) => void;
}) {
  const [busyType, setBusyType] = useState<VerificationType | null>(null);
  const [note, setNote] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  async function applyFor(type: VerificationType) {
    if (!signedIn) {
      onGuardAlert({ enforcement: 'warn', messageAr: 'سجّل دخولك الأول للتقديم أو تفعيل التوثيق.' });
      return;
    }
    setBusyType(type);
    setFeedback(null);
    try {
      const res = await c2Api.applyVerification(type, note.trim() || undefined);
      if (res.status === 'granted' && res.summary) {
        onUpdated(res.summary);
        setFeedback('مبروك! تم تفعيل التوثيق فوراً وظهرت شارتك في كل مجتمع صفقة ✨');
      } else if (res.status === 'pending_hub_approval') {
        setFeedback('تم استلام طلبك وإرساله للوحة المؤسس (Hub) للمراجعة والاعتماد.');
        const fresh = await c2Api.myVerification();
        onUpdated(fresh);
      }
    } catch (e) {
      onGuardAlert(extractGuardAlert(e));
    } finally {
      setBusyType(null);
    }
  }

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="rounded-3xl border border-amber-500/30 bg-gradient-to-l from-amber-500/10 via-card to-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-amber-400" />
              <h2 className="text-lg font-extrabold">مركز توثيق صفقة</h2>
              <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-300">
                6 أنواع توثيق
              </span>
            </div>
            <p className="mt-1 text-xs text-muted">
              شارات حقيقية بشروط واضحة ومميزات فعلية داخل مجتمع صفقة — بالإضافة لتوثيق المؤسس الحصري لصاحب الموقع.
            </p>
          </div>
          {summary?.primary ? (
            <div className="rounded-2xl border border-border bg-card/80 px-3.5 py-2 text-xs">
              <span className="text-muted">توثيقك النشط: </span>
              <VerifiedName name={userName || 'حسابك'} verification={summary.primary} size="sm" showRolePill />
            </div>
          ) : null}
        </div>
        {feedback ? (
          <p className="mt-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-300">
            {feedback}
          </p>
        ) : null}
      </div>

      {/* Verification Types Grid */}
      <div className="grid gap-4 md:grid-cols-2">
        {catalog.map((item) => {
          const st = summary?.statuses.find((s) => s.type === item.type);
          const isFounderCard = item.type === 'founder';
          const earned = Boolean(st?.earned);
          const pending = Boolean(st?.pending);

          return (
            <article
              key={item.type}
              className={`relative flex flex-col justify-between rounded-3xl border p-4 sm:p-5 transition ${
                isFounderCard
                  ? 'border-amber-400/50 bg-gradient-to-b from-amber-500/12 via-zinc-950/90 to-card shadow-lg'
                  : earned
                    ? 'border-emerald-500/40 bg-card'
                    : 'border-border bg-card'
              }`}
            >
              <div>
                {/* Top Preview Strip */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <VerificationBadge type={item.type} size="lg" />
                    <div>
                      <h3 className="text-sm font-extrabold">{item.nameAr}</h3>
                      <p className="text-[11px] text-muted">{item.taglineAr}</p>
                    </div>
                  </div>
                  {isFounderCard ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[10px] font-extrabold text-amber-300">
                      <Crown className="h-3 w-3" /> حصري لصاحب الموقع
                    </span>
                  ) : earned ? (
                    <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-300">
                      موثق ✅
                    </span>
                  ) : pending ? (
                    <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[10px] font-extrabold text-amber-300">
                      قيد المراجعة ⏳
                    </span>
                  ) : null}
                </div>

                {/* Live Animated Name + Badge Preview */}
                <div className="mt-3 flex items-center justify-between rounded-2xl border border-border/70 bg-accent/50 px-3.5 py-2.5">
                  <span className="text-[11px] text-muted">معاينة حية:</span>
                  <VerifiedName
                    name={isFounderCard ? 'عمر · مؤسس صفقة' : userName || 'صائد صفقة'}
                    verification={item.type}
                    size="md"
                    showRolePill
                  />
                </div>

                {/* Conditions Checklist + Progress */}
                <div className="mt-3 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-muted">الشروط</span>
                    {st && !isFounderCard ? <span className="num font-bold text-primary">{st.progressPct}%</span> : null}
                  </div>
                  {st && !isFounderCard ? (
                    <div className="h-1.5 overflow-hidden rounded-full bg-accent">
                      <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${st.progressPct}%` }} />
                    </div>
                  ) : null}
                  <ul className="space-y-1 pt-1">
                    {(st?.checks ?? item.conditionsAr.map((c, idx) => ({ key: String(idx), labelAr: c, met: false }))).map((ck) => (
                      <li key={ck.key} className="flex items-center gap-1.5 text-xs">
                        {ck.met ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                        ) : (
                          <Lock className="h-3.5 w-3.5 shrink-0 text-muted" />
                        )}
                        <span className={ck.met ? 'text-foreground' : 'text-muted'}>{ck.labelAr}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Perks */}
                <div className="mt-3 rounded-2xl bg-accent/40 p-3">
                  <p className="mb-1.5 flex items-center gap-1 text-[11px] font-bold text-primary">
                    <Sparkles className="h-3.5 w-3.5" /> المميزات التي يفتحها هذا التوثيق:
                  </p>
                  <ul className="space-y-1 text-[11px] leading-relaxed text-muted">
                    {item.perksAr.map((perk) => (
                      <li key={perk}>• {perk}</li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Action Footer */}
              <div className="mt-4 pt-2 border-t border-border/60">
                {isFounderCard ? (
                  <p className="text-center text-[11px] font-semibold text-amber-300/90">
                    {summary?.isFounder
                      ? '👑 مُفعّل تلقائياً لحسابك بصفتك مؤسس ومالك موقع صفقة'
                      : '🔒 حصري ومربوط بسيرفر صفقة لهوية صاحب الموقع فقط — غير قابل للطلب'}
                  </p>
                ) : earned ? (
                  <p className="text-center text-xs font-bold text-emerald-400">مُفعّل على حسابك بنجاح ✅</p>
                ) : item.mode === 'manual_approval' ? (
                  <div className="space-y-2">
                    <input
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="نبذة سريعة أو رابط متجرك الرسمي (اختياري)…"
                      className="h-9 w-full rounded-xl border border-border bg-accent/50 px-3 text-xs outline-none focus:border-primary"
                    />
                    <Button
                      size="sm"
                      className="w-full"
                      disabled={pending || busyType === item.type}
                      onClick={() => applyFor(item.type)}
                    >
                      {pending ? 'الطلب قيد المراجعة في Hub' : busyType === item.type ? 'جاري الإرسال…' : 'تقديم طلب للمؤسس'}
                    </Button>
                  </div>
                ) : (
                  <Button
                    size="sm"
                    variant={st?.eligible ? 'default' : 'outline'}
                    className="w-full"
                    disabled={busyType === item.type}
                    onClick={() => applyFor(item.type)}
                  >
                    {busyType === item.type
                      ? 'جاري التحقق…'
                      : st?.eligible
                        ? 'تفعيل التوثيق الفوري ✨'
                        : 'تحقق من الشروط وتفعيل'}
                  </Button>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
