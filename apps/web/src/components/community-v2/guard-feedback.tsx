import { AlertTriangle, Clock, ShieldAlert, X } from 'lucide-react';
import { Link } from '@tanstack/react-router';
import type { GuardAlertPayload } from '../../lib/community-v2';

export function GuardFeedbackBanner({
  alert,
  onDismiss,
}: {
  alert: GuardAlertPayload | null;
  onDismiss: () => void;
}) {
  if (!alert) return null;
  const isCritical = alert.enforcement === 'temp_suspend' || alert.enforcement === 'ban_recommendation';
  const isCooldown = alert.enforcement === 'cooldown';

  return (
    <div
      role="alert"
      className={`relative flex items-start gap-3 rounded-2xl border px-4 py-3 text-sm shadow-sm ${
        isCritical
          ? 'border-red-500/40 bg-red-500/10 text-red-200'
          : isCooldown
            ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
            : 'border-primary/40 bg-primary/10 text-foreground'
      }`}
    >
      <div className="mt-0.5 shrink-0">
        {isCritical ? (
          <ShieldAlert className="h-5 w-5 text-red-400" />
        ) : isCooldown ? (
          <Clock className="h-5 w-5 text-amber-400" />
        ) : (
          <AlertTriangle className="h-5 w-5 text-primary" />
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold">
            {isCritical
              ? 'تدخل فوري من حارس قوانين المجتمع'
              : isCooldown
                ? 'تهدئة مؤقتة لحماية المجتمع'
                : 'تنبيه فوري من حارس القوانين'}
          </span>
          {alert.ruleId ? (
            <span className="rounded-full bg-black/25 px-2 py-0.5 font-mono text-[11px]">{alert.ruleId}</span>
          ) : null}
          {alert.retryAfterSec ? (
            <span className="num rounded-full bg-black/25 px-2 py-0.5 text-[11px]">
              انتظر {alert.retryAfterSec} ثانية
            </span>
          ) : null}
        </div>
        <p className="text-xs leading-relaxed opacity-90">{alert.messageAr}</p>
        <div className="flex items-center gap-3 pt-0.5 text-[11px]">
          <Link to="/rules" className="font-semibold underline underline-offset-2">
            راجع قوانين مجتمع صفقة
          </Link>
        </div>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="إغلاق التنبيه"
        className="rounded-full p-1 opacity-70 hover:bg-white/10 hover:opacity-100"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
