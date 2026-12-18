import { Award, CheckCircle2, Lock, ShieldAlert, Sparkles, X } from 'lucide-react';
import {
  ABILITY_LABELS,
  DEFAULT_LADDER,
  type HunterTierState,
  type TierLadderItem,
} from '../../lib/community-v2';

export function TierStrip({
  tier,
  onOpen,
}: {
  tier: HunterTierState | null;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card/80 px-4 py-3 text-start transition hover:border-primary/50"
    >
      <div className="flex items-center gap-3 min-w-0">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-primary/15 text-xl">
          {tier ? tier.badge : '🧭'}
        </span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold">
              {tier ? `المستوى ${tier.level}: ${tier.nameAr}` : 'مسار فتح الميزات ومستويات الصيادين'}
            </span>
            {tier?.restriction ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2 py-0.5 text-[11px] font-bold text-red-400">
                <ShieldAlert className="h-3 w-3" /> تقييد نشط
              </span>
            ) : null}
          </div>
          <p className="text-xs text-muted">
            {tier
              ? tier.nextLevelPoints
                ? `${tier.totalPoints} / ${tier.nextLevelPoints} نقطة لفتح المستوى التالي`
                : `وصلت لأعلى مستوى (${tier.totalPoints} نقطة) — كل الميزات مفتوحة!`
              : 'سجّل دخولك وتفاعل بصدق لفتح النشر، ستوري الصفقات، الاستطلاعات، وغرف القادة.'}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-3">
        {tier ? (
          <div className="w-24 sm:w-32">
            <div className="h-2 overflow-hidden rounded-full bg-accent">
              <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${tier.progressPct}%` }} />
            </div>
          </div>
        ) : null}
        <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-3 py-1 text-xs font-bold text-primary">
          <Sparkles className="h-3.5 w-3.5" />
          مسار الميزات
        </span>
      </div>
    </button>
  );
}

export function TierRoadmapModal({
  open,
  onClose,
  tier,
  ladder,
}: {
  open: boolean;
  onClose: () => void;
  tier: HunterTierState | null;
  ladder: TierLadderItem[];
}) {
  if (!open) return null;
  const items = ladder.length ? ladder : DEFAULT_LADDER;
  const currentLevel = tier?.level ?? 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-5">
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-border bg-card p-5 shadow-2xl">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Award className="h-5 w-5 text-primary" />
            <h3 className="text-base font-extrabold">نظام المستويات وفتح الميزات</h3>
          </div>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="rounded-full p-1.5 hover:bg-accent">
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-1.5 text-xs text-muted">
          كل نشاط حقيقي في صفقة (مشاركة صفقة صادقة، التحقق من السعر، التصويت في الاستطلاعات، سجل قوانين نظيف) بيرفع مستواك ويفتحلك ميزات جديدة تلقائياً.
        </p>

        {tier?.restriction ? (
          <div className="mt-3 rounded-2xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200">
            <p className="font-bold">⚠️ تم تقييد بعض الميزات تلقائياً بواسطة حارس القوانين ({tier.restriction.ruleId})</p>
            <p className="mt-1 opacity-90">{tier.restriction.reasonAr}</p>
          </div>
        ) : null}

        <div className="mt-4 space-y-3">
          {items.map((lv) => {
            const reached = currentLevel >= lv.level;
            return (
              <div
                key={lv.level}
                className={`rounded-2xl border p-3.5 transition ${
                  reached ? 'border-primary/40 bg-primary/5' : 'border-border bg-accent/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xl">{lv.badge}</span>
                    <div>
                      <p className="text-sm font-bold">
                        المستوى {lv.level} — {lv.nameAr}
                      </p>
                      <p className="num text-[11px] text-muted">
                        {lv.minPoints === 0 ? 'مفتوح للجميع فور التسجيل' : `يفتح عند ${lv.minPoints} نقطة`}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      reached ? 'bg-emerald-500/20 text-emerald-300' : 'bg-accent text-muted'
                    }`}
                  >
                    {reached ? 'مفتوح ✅' : 'مقفول 🔒'}
                  </span>
                </div>

                <ul className="mt-2.5 space-y-1.5">
                  {lv.abilities.map((ab) => {
                    const guardLocked = tier?.lockedByGuard.includes(ab);
                    const unlocked = tier ? tier.unlockedAbilities.includes(ab) : lv.level === 1;
                    return (
                      <li key={ab} className="flex items-center gap-2 text-xs">
                        {guardLocked ? (
                          <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-red-400" />
                        ) : unlocked ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                        ) : (
                          <Lock className="h-3.5 w-3.5 shrink-0 text-muted" />
                        )}
                        <span className={guardLocked ? 'text-red-300 line-through' : unlocked ? '' : 'text-muted'}>
                          {ABILITY_LABELS[ab]?.ar ?? ab}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
