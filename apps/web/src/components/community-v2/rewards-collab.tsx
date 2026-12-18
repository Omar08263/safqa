import { Flame, Gift, Lightbulb, Sparkles, ThumbsUp, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '../ui/button';
import {
  c2Api,
  type CoDevProposal,
  type CooperativeMission,
  extractGuardAlert,
  type GuardAlertPayload,
  type RewardCatalogItem,
  type UserRewardLedger,
  type VerificationSummary,
} from '../../lib/community-v2';

export function RewardsCollabHub({
  signedIn,
  verification,
  onGuardAlert,
}: {
  signedIn: boolean;
  verification: VerificationSummary | null;
  onGuardAlert: (alert: GuardAlertPayload) => void;
}) {
  const [ledger, setLedger] = useState<UserRewardLedger | null>(null);
  const [catalog, setCatalog] = useState<RewardCatalogItem[]>([]);
  const [missions, setMissions] = useState<CooperativeMission[]>([]);
  const [proposals, setProposals] = useState<CoDevProposal[]>([]);
  const [msg, setMsg] = useState<string | null>(null);

  // Proposal form
  const [propTitle, setPropTitle] = useState('');
  const [propDesc, setPropDesc] = useState('');
  const [propCat, setPropCat] = useState<CoDevProposal['category']>('feature');

  useEffect(() => {
    c2Api.missions().then((r) => setMissions(r.items ?? [])).catch(() => undefined);
    c2Api.proposals().then((r) => setProposals(r.items ?? [])).catch(() => undefined);
    if (signedIn) {
      c2Api.rewardsMe().then((r) => {
        setLedger(r.ledger);
        setCatalog(r.catalog ?? []);
      }).catch(() => undefined);
    } else {
      c2Api.rewardsCatalog().then((r) => setCatalog(r.items ?? [])).catch(() => undefined);
    }
  }, [signedIn]);

  async function doCheckin() {
    try {
      const r = await c2Api.checkin();
      setLedger(r.ledger);
      setMsg(`🎉 تم تسجيل الحضور النظيف! حصلت على +${r.awarded} نقطة (مضاعف ${r.multiplier}x)`);
    } catch (e) {
      onGuardAlert(extractGuardAlert(e));
    }
  }

  async function claim(id: string) {
    try {
      const r = await c2Api.claimReward(id);
      setLedger(r.ledger);
      setMsg('✨ تم تفعيل المكافأة على حسابك بنجاح!');
    } catch (e) {
      onGuardAlert(extractGuardAlert(e));
    }
  }

  async function contribute(id: string) {
    if (!signedIn) return onGuardAlert({ enforcement: 'warn', messageAr: 'سجّل دخولك للمشاركة في مهام التعاون.' });
    try {
      const r = await c2Api.contributeMission(id);
      setMissions((prev) => prev.map((m) => (m.id === id ? r.mission : m)));
      if (r.justCompleted) setMsg(`🏆 اكتملت المهمة الجماعية وحصل كل المساهمين على +${r.mission.rewardPoints} نقطة!`);
    } catch (e) {
      onGuardAlert(extractGuardAlert(e));
    }
  }

  async function submitProposal() {
    if (!propTitle.trim() || !propDesc.trim()) return;
    try {
      const r = await c2Api.createProposal({ category: propCat, title: propTitle.trim(), description: propDesc.trim() });
      setProposals((prev) => [r.proposal, ...prev]);
      setPropTitle('');
      setPropDesc('');
      setMsg('💡 تم إرسال مقترحك لمختبر تطوير صفقة + مكافأة نقاط فورية!');
    } catch (e) {
      onGuardAlert(extractGuardAlert(e));
    }
  }

  async function voteProp(id: string) {
    if (!signedIn) return onGuardAlert({ enforcement: 'warn', messageAr: 'سجّل دخولك للتصويت على المقترحات.' });
    try {
      const r = await c2Api.voteProposal(id);
      setProposals((prev) => prev.map((p) => (p.id === id ? r.proposal : p)));
    } catch (e) {
      onGuardAlert(extractGuardAlert(e));
    }
  }

  return (
    <div className="space-y-5">
      {msg ? (
        <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 text-xs font-bold text-emerald-300">
          {msg}
        </div>
      ) : null}

      {/* Points & Multipliers Card */}
      <div className="rounded-3xl border border-primary/30 bg-gradient-to-l from-primary/10 via-card to-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Gift className="h-5 w-5 text-primary" />
              <h2 className="text-base font-extrabold">محرك النقاط والمكافآت المتعددة</h2>
            </div>
            <p className="mt-1 text-xs text-muted">
              كل نشاط صادق يُضاعف تلقائياً حسب سلسلة نظافتك (حتى 2.5×)، درجة الثقة (حتى 1.5×)، التوثيق، وسياق الصفقة!
            </p>
          </div>
          {signedIn ? (
            <div className="flex items-center gap-2">
              <div className="rounded-2xl border border-border bg-card px-3.5 py-2 text-center">
                <p className="text-[10px] text-muted">رصيدك</p>
                <p className="num text-lg font-black text-amber-300">{ledger?.points ?? 0} نقطة</p>
              </div>
              <Button size="sm" onClick={doCheckin}>
                <Flame className="h-4 w-4" /> حضور يومي نظيف
              </Button>
            </div>
          ) : null}
        </div>

        {/* Unlockable Rewards Grid */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {catalog.map((item) => {
            const owned = ledger?.claimedRewards.includes(item.id);
            return (
              <div key={item.id} className="flex flex-col justify-between rounded-2xl border border-border bg-card/80 p-3.5 text-xs">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-xl">{item.emoji}</span>
                    <span className="num rounded-full bg-amber-500/15 px-2.5 py-0.5 font-extrabold text-amber-300">
                      {item.costPoints} نقطة
                    </span>
                  </div>
                  <p className="mt-2 font-bold">{item.nameAr}</p>
                  <p className="mt-0.5 text-[11px] text-muted">{item.descAr}</p>
                </div>
                <Button
                  size="sm"
                  variant={owned ? 'outline' : 'default'}
                  className="mt-3 w-full"
                  disabled={!signedIn || owned}
                  onClick={() => claim(item.id)}
                >
                  {owned ? 'مُفعّلة ✅' : 'تفعيل المكافأة'}
                </Button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Cooperative Community Missions */}
      <div className="rounded-3xl border border-border bg-card p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Users className="h-5 w-5 text-emerald-400" />
          <h3 className="text-sm font-extrabold">مهام التعاون الجماعي</h3>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          {missions.map((m) => {
            const pct = Math.min(100, Math.round((m.currentCount / m.targetCount) * 100));
            return (
              <div key={m.id} className="flex flex-col justify-between rounded-2xl border border-border bg-accent/35 p-3.5 text-xs">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-lg">{m.emoji}</span>
                    <span className="num rounded-full bg-emerald-500/15 px-2 py-0.5 font-bold text-emerald-300">
                      +{m.rewardPoints} نقطة للجميع
                    </span>
                  </div>
                  <p className="mt-2 font-bold">{m.titleAr}</p>
                  <p className="mt-0.5 text-[11px] text-muted">{m.descAr}</p>
                  <div className="mt-3">
                    <div className="mb-1 flex justify-between text-[10px]">
                      <span className="text-muted">التقدم الجماعي</span>
                      <span className="num font-bold">{m.currentCount}/{m.targetCount} ({pct}%)</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-card">
                      <div className="h-full rounded-full bg-emerald-400 transition-all" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                </div>
                <Button size="sm" variant="outline" className="mt-3 w-full" disabled={m.completed} onClick={() => contribute(m.id)}>
                  {m.completed ? 'اكتملت بنجاح 🏆' : 'ساهم في المهمة +1'}
                </Button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Safqa Co-Development Lab («مختبر تطوير صفقة») */}
      <div className="rounded-3xl border border-border bg-card p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Lightbulb className="h-5 w-5 text-amber-400" />
          <h3 className="text-sm font-extrabold">مختبر تطوير صفقة (اقترح ميزة أو متجر واكسب شارة شريك التطوير)</h3>
        </div>
        {signedIn ? (
          <div className="grid gap-2 sm:grid-cols-[140px_1fr]">
            <select
              value={propCat}
              onChange={(e) => setPropCat(e.target.value as CoDevProposal['category'])}
              className="h-10 rounded-xl border border-border bg-accent/50 px-3 text-xs outline-none"
            >
              <option value="feature">✨ ميزة جديدة</option>
              <option value="store">🏪 متجر مصري</option>
              <option value="rule">⚖️ تطوير قانون</option>
              <option value="ux">🎨 تحسين تجربة</option>
            </select>
            <input
              value={propTitle}
              onChange={(e) => setPropTitle(e.target.value)}
              placeholder="عنوان مقترحك التطويري…"
              className="h-10 rounded-xl border border-border bg-accent/50 px-3 text-xs outline-none focus:border-primary"
            />
            <textarea
              rows={2}
              value={propDesc}
              onChange={(e) => setPropDesc(e.target.value)}
              placeholder="اشرح فكرتك وكيف ستجعل صفقة أقوى للمستخدمين…"
              className="sm:col-span-2 rounded-xl border border-border bg-accent/50 p-3 text-xs outline-none focus:border-primary"
            />
            <div className="sm:col-span-2 flex justify-end">
              <Button size="sm" onClick={submitProposal} disabled={!propTitle.trim() || !propDesc.trim()}>
                <Sparkles className="h-4 w-4" /> إرسال المقترح (+20 نقطة)
              </Button>
            </div>
          </div>
        ) : null}

        <div className="space-y-2.5">
          {proposals.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-accent/30 p-3.5 text-xs">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold">{p.title}</span>
                  <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold text-primary">
                    {p.status === 'shipped' ? 'تم التنفيذ 🚀' : p.status === 'planned' ? 'مخطط للتنفيذ 📋' : 'مفتوح للتصويت'}
                  </span>
                </div>
                <p className="text-[11px] text-muted">{p.description}</p>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" onClick={() => voteProp(p.id)}>
                  <ThumbsUp className="h-3.5 w-3.5" />
                  <span className="num">{p.votes.length}</span>
                </Button>
                {verification?.isFounder && p.status === 'open' ? (
                  <Button
                    size="sm"
                    onClick={async () => {
                      const r = await c2Api.updateProposalStatus(p.id, 'shipped');
                      setProposals((prev) => prev.map((x) => (x.id === p.id ? r.proposal : x)));
                      setMsg('🚀 تم اعتماد المقترح ومنح صاحبه شارة «شريك التطوير» + مكافأة فورية!');
                    }}
                  >
                    اعتماد وتنفيذ
                  </Button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
