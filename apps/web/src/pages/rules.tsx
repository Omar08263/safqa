import { Scale, ShieldAlert, ShieldCheck, Zap } from 'lucide-react';
import { useEffect, useState } from 'react';
import { fetchSentinelRules, type SentinelRuleClient } from '../lib/sentinel';

const ACTION_AR: Record<string, string> = {
  warn: 'تحذير فوري',
  ai_verify: 'تحقق فوري مع خبير AI',
  cooldown: 'تهدئة مؤقتة فورية',
  feature_restrict: 'تقييد ميزة فوري',
  temp_suspend: 'إيقاف مؤقت فوري',
  perm_ban_queue: 'إيقاف وقائي + إحالة للـ Hub',
};

const SEV_STYLE: Record<string, string> = {
  low: 'border-sky-400/35 bg-sky-500/10 text-sky-300',
  medium: 'border-amber-400/35 bg-amber-500/10 text-amber-300',
  high: 'border-orange-400/40 bg-orange-500/10 text-orange-300',
  critical: 'border-red-500/45 bg-red-500/15 text-red-300',
};

export function RulesPage() {
  const [rules, setRules] = useState<SentinelRuleClient[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    fetchSentinelRules()
      .then((list) => { if (alive) setRules(list); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  const grouped = rules.reduce<Record<string, SentinelRuleClient[]>>((acc, r) => {
    (acc[r.categoryAr] ??= []).push(r);
    return acc;
  }, {});

  return (
    <div className="mx-auto max-w-4xl space-y-6 py-4" dir="rtl">
      <section className="rounded-3xl border border-[#e6ba56]/30 bg-card/90 p-5 sm:p-7">
        <div className="flex flex-wrap items-center gap-3">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-[#e6ba56]/15 text-[#e6ba56]">
            <Scale className="h-6 w-6" />
          </span>
          <div>
            <h1 className="text-xl font-extrabold text-foreground sm:text-2xl">
              قوانين صفقة ونظام الحماية الذكي اللحظي
            </h1>
            <p className="mt-0.5 text-xs text-muted sm:text-sm">
              {rules.length || 30} قاعدة دقيقة ومترابطة تعمل عبر الذكاء الاصطناعي لحظيًا لمنع أي أذى أو غش قبل وقوعه.
            </p>
          </div>
        </div>
        <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
          <div className="rounded-2xl border border-border/70 bg-background/60 p-3 text-xs">
            <p className="flex items-center gap-1.5 font-bold text-[#e6ba56]"><Zap className="h-4 w-4" />تنفيذ في نفس اللحظة</p>
            <p className="mt-1 text-muted">أي مخالفة تُطبّق عقوبتها فورًا: تحذير، تهدئة، تقييد ميزة، أو إيقاف مؤقت.</p>
          </div>
          <div className="rounded-2xl border border-border/70 bg-background/60 p-3 text-xs">
            <p className="flex items-center gap-1.5 font-bold text-emerald-400"><ShieldCheck className="h-4 w-4" />خبير AI فوري</p>
            <p className="mt-1 text-muted">عند الاشتباه تُفتح شاشة تحقق فورية مع خبير ذكاء اصطناعي؛ ورفضها يفعّل العقوبة فورًا.</p>
          </div>
          <div className="rounded-2xl border border-border/70 bg-background/60 p-3 text-xs">
            <p className="flex items-center gap-1.5 font-bold text-red-400"><ShieldAlert className="h-4 w-4" />حظر نهائي بموافقة المالك</p>
            <p className="mt-1 text-muted">المخالفات الجسيمة المتكررة توقف الجلسة وقائيًا وتُحال لـ Safqa Hub لموافقة المالك.</p>
          </div>
        </div>
      </section>

      {loading ? (
        <p className="py-8 text-center text-sm text-muted">بنحمّل القوانين الحية…</p>
      ) : (
        Object.entries(grouped).map(([cat, list]) => (
          <section key={cat} className="space-y-3">
            <h2 className="text-base font-extrabold text-[#f4d078] sm:text-lg">{cat} ({list.length})</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {list.map((r) => (
                <article key={r.id} className="rounded-2xl border border-border/80 bg-card/85 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-extrabold text-[#e6ba56]">{r.id}</span>
                    <span className={'rounded-full border px-2.5 py-0.5 text-[11px] font-bold ' + (SEV_STYLE[r.severity] ?? SEV_STYLE.medium)}>
                      {ACTION_AR[r.defaultAction] ?? r.defaultAction}
                    </span>
                  </div>
                  <h3 className="mt-2 text-sm font-bold text-foreground">{r.titleAr}</h3>
                  <p className="mt-1 text-xs leading-5 text-muted">{r.descriptionAr}</p>
                </article>
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}

export default RulesPage;
