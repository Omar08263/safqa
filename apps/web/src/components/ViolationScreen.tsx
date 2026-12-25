// Instant Violation & Enforcement Screen («تنبيه مخالفة قوانين صفقة»)
// Appears in the exact same instant a rule is violated (warn / cooldown / feature_restrict / temp_suspend / perm_ban_queue).
import { AlertTriangle, Clock, Lock, Scale, ShieldBan } from 'lucide-react';
import { useEffect, useState } from 'react';
import { emitSentinelDecision, type SentinelDecision } from '../lib/sentinel';

const ACTION_LABELS: Record<string, { badge: string; title: string; tone: string }> = {
  warn: {
    badge: 'تحذير فوري',
    title: 'تنبيه مخالفة قوانين صفقة',
    tone: 'border-amber-400/45 bg-amber-500/10 text-amber-300',
  },
  cooldown: {
    badge: 'تهدئة فورية',
    title: 'تم تفعيل تهدئة مؤقتة فورًا',
    tone: 'border-orange-400/45 bg-orange-500/10 text-orange-300',
  },
  feature_restrict: {
    badge: 'تقييد ميزة فوري',
    title: 'تم تقييد هذه الميزة مؤقتًا',
    tone: 'border-red-400/45 bg-red-500/10 text-red-300',
  },
  temp_suspend: {
    badge: 'إيقاف مؤقت فوري',
    title: 'تم إيقاف الجلسة مؤقتًا لمخالفة القوانين',
    tone: 'border-red-500/55 bg-red-600/15 text-red-200',
  },
  perm_ban_queue: {
    badge: 'إيقاف وقائي + إحالة للحظر النهائي',
    title: 'إيقاف فوري وإحالة للمراجعة في Safqa Hub',
    tone: 'border-red-500/70 bg-red-600/20 text-red-100',
  },
};

function formatCountdown(ms: number): string {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? pad(h) + ':' + pad(m) + ':' + pad(s) : pad(m) + ':' + pad(s);
}

export function ViolationScreen({ decision }: { decision: SentinelDecision }) {
  const [now, setNow] = useState(() => Date.now());
  const isWarn = decision.action === 'warn';
  const remainingMs = decision.until > 0 ? Math.max(0, decision.until - now) : 0;
  const meta = ACTION_LABELS[decision.action] ?? ACTION_LABELS.temp_suspend!;

  useEffect(() => {
    if (isWarn || decision.until <= 0) return;
    const t = window.setInterval(() => {
      const cur = Date.now();
      setNow(cur);
      if (cur >= decision.until) {
        window.clearInterval(t);
        emitSentinelDecision(null);
      }
    }, 1000);
    return () => window.clearInterval(t);
  }, [decision.until, isWarn]);

  return (
    <div
      className="fixed inset-0 z-[210] flex items-center justify-center bg-black/90 p-3 sm:p-5"
      dir="rtl"
      role="alertdialog"
      aria-modal="true"
      aria-label="تنبيه مخالفة قوانين صفقة"
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-red-500/40 bg-[#0e0b0a] text-[#f5efe2] shadow-2xl">
        <div className="border-b border-white/10 bg-[#191110] px-5 py-4 text-center">
          <div className="mx-auto mb-2.5 grid h-14 w-14 place-items-center rounded-2xl border border-red-500/35 bg-red-500/15 text-red-400">
            {isWarn ? <AlertTriangle className="h-7 w-7 text-amber-400" /> : <ShieldBan className="h-7 w-7" />}
          </div>
          <span className={'inline-block rounded-full border px-3 py-1 text-xs font-bold ' + meta.tone}>
            {meta.badge}
          </span>
          <h2 className="mt-2.5 text-lg font-extrabold text-white">{meta.title}</h2>
        </div>

        <div className="space-y-3 p-5">
          <div className="rounded-xl border border-[#e6ba56]/25 bg-[#15120e] p-3.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-mono font-bold text-[#f4d078]">{decision.ruleId}</span>
              <span className="text-[#b8ab93]">{decision.categoryAr}</span>
            </div>
            <p className="mt-1.5 text-sm font-bold text-white">{decision.ruleTitleAr}</p>
            <p className="mt-1 text-xs leading-5 text-[#cbbca3]">{decision.reasonAr}</p>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-center">
            <div className="rounded-xl border border-white/10 bg-[#141210] p-2.5">
              <p className="text-[11px] text-[#9e917d]">عدد المخالفات</p>
              <p className="mt-0.5 text-base font-extrabold text-[#f4d078]">{decision.strikes}</p>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#141210] p-2.5">
              <p className="text-[11px] text-[#9e917d]">مستوى الخطورة</p>
              <p className="mt-0.5 text-base font-extrabold text-red-300">{decision.riskScore} / 200</p>
            </div>
          </div>

          {!isWarn && remainingMs > 0 && (
            <div className="flex items-center justify-between rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3">
              <span className="flex items-center gap-2 text-xs font-bold text-red-200">
                <Clock className="h-4 w-4" />
                الوقت المتبقي لرفع العقوبة
              </span>
              <span className="font-mono text-lg font-extrabold text-white" dir="ltr">
                {formatCountdown(remainingMs)}
              </span>
            </div>
          )}

          {decision.action === 'perm_ban_queue' && (
            <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs leading-5 text-amber-200">
              <Lock className="me-1 inline h-3.5 w-3.5" />
              تم تفعيل إيقاف وقائي فوري وإرسال ملف المخالفة إلى <b>Safqa Hub</b> لمراجعة المالك واتخاذ قرار الحظر النهائي.
            </p>
          )}

          <div className="flex flex-col gap-2 pt-1">
            {isWarn && (
              <button
                type="button"
                onClick={() => emitSentinelDecision(null)}
                className="min-h-[44px] w-full rounded-xl bg-gradient-to-b from-[#f0c766] to-[#c9962b] px-4 text-sm font-bold text-[#140f05]"
              >
                فهمت — سألتزم بقوانين صفقة
              </button>
            )}
            <a
              href="/rules"
              onClick={() => { if (isWarn) emitSentinelDecision(null); }}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#e6ba56]/30 bg-[#1a160f] px-4 text-xs font-bold text-[#f4d078]"
            >
              <Scale className="h-4 w-4" />
              <span>قراءة قوانين صفقة الكاملة (30 قاعدة)</span>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
