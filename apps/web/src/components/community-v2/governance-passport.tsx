import { Check, Copy, FileCheck2, Flag, Shield, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '../ui/button';
import {
  c2Api,
  type ComplaintCategory,
  type ComplaintDraft,
  type ComplaintTicket,
  extractGuardAlert,
  type GovernancePassport,
  type GuardAlertPayload,
} from '../../lib/community-v2';
import { VerifiedName } from './verified-name';

const CATEGORIES: { id: ComplaintCategory; label: string }[] = [
  { id: 'scam', label: 'نصب / رابط مشبوه' },
  { id: 'abuse', label: 'إساءة / سب / تهديد' },
  { id: 'fake_price', label: 'سعر وهمي / تضليل' },
  { id: 'spam', label: 'سبام / إغراق / ترويج خارجي' },
  { id: 'impersonation', label: 'انتحال شخصية / المؤسس' },
  { id: 'game_cheat', label: 'غش في الألعاب' },
  { id: 'appeal', label: 'تظلم / مراجعة قرار' },
];

const STATUS_AR: Record<ComplaintTicket['status'], { label: string; cls: string }> = {
  action_taken: { label: 'تم تطبيق إجراء فوري ⚡', cls: 'bg-emerald-500/20 text-emerald-300' },
  under_review: { label: 'قيد المراجعة 🔎', cls: 'bg-amber-500/20 text-amber-300' },
  resolved: { label: 'تم الحل ✅', cls: 'bg-sky-500/20 text-sky-300' },
  dismissed: { label: 'مغلق', cls: 'bg-accent text-muted' },
};

export function SafqaIdPill({ safqaId }: { safqaId?: string | null }) {
  const [copied, setCopied] = useState(false);
  if (!safqaId) return null;
  const isFounder = safqaId === 'SFQ-FOUNDER';
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(safqaId);
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      }}
      title="اضغط لنسخ معرّف صفقة الدائم"
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-extrabold transition ${
        isFounder
          ? 'safqa-founder-pill'
          : 'border border-border bg-accent/80 text-foreground hover:border-primary/50'
      }`}
    >
      <span>{safqaId}</span>
      {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3 opacity-70" />}
    </button>
  );
}

export function GovernancePassportView({
  signedIn,
  userName,
  onGuardAlert,
}: {
  signedIn: boolean;
  userName?: string;
  onGuardAlert: (alert: GuardAlertPayload) => void;
}) {
  const [passport, setPassport] = useState<GovernancePassport | null>(null);
  const [loading, setLoading] = useState(false);

  // Complaint form
  const [targetSafqaId, setTargetSafqaId] = useState('');
  const [category, setCategory] = useState<ComplaintCategory>('scam');
  const [reason, setReason] = useState('');
  const [evidenceText, setEvidenceText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [justFiled, setJustFiled] = useState<ComplaintTicket | null>(null);

  useEffect(() => {
    if (!signedIn) return;
    let alive = true;
    setLoading(true);
    c2Api
      .governanceMe()
      .then((res) => {
        if (alive) setPassport(res);
      })
      .catch(() => {
        if (alive) setPassport(null);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [signedIn]);

  async function submitComplaint() {
    if (!targetSafqaId.trim() || !reason.trim() || submitting) return;
    setSubmitting(true);
    try {
      const res = await c2Api.fileComplaint({
        targetSafqaId: targetSafqaId.trim().toUpperCase(),
        targetType: category === 'appeal' ? 'appeal' : 'user',
        category,
        reason: reason.trim(),
        evidenceText: evidenceText.trim() || reason.trim(),
      });
      setJustFiled(res.ticket);
      setTargetSafqaId('');
      setReason('');
      setEvidenceText('');
      const fresh = await c2Api.governanceMe().catch(() => null);
      if (fresh) setPassport(fresh);
    } catch (e) {
      onGuardAlert(extractGuardAlert(e));
    } finally {
      setSubmitting(false);
    }
  }

  if (!signedIn) {
    return (
      <div className="rounded-3xl border border-border bg-card p-6 text-center text-sm text-muted">
        سجّل دخولك علشان تشوف باسبور صفقة الموحّد (SFQ-ID)، درجة الثقة، وتقدم شكاوى موثقة بختم SHA-256.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Unified Safqa Governance Passport Card */}
      <div className="rounded-3xl border border-primary/30 bg-gradient-to-l from-primary/10 via-card to-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Shield className="h-5 w-5 text-primary" />
              <h2 className="text-base font-extrabold">باسبور صفقة الموحّد</h2>
              <SafqaIdPill safqaId={passport?.safqaId} />
            </div>
            <p className="text-xs text-muted">
              هويتك الدائمة في صفقة تربط التوثيق، المستويات، سجل القوانين، والشكاوى في نظام واحد محمي.
            </p>
          </div>
          {passport ? (
            <div className="flex items-center gap-3 rounded-2xl border border-border bg-card/80 px-4 py-2.5">
              <div className="text-center">
                <p className="text-[10px] text-muted">درجة الثقة</p>
                <p className="num text-xl font-black text-emerald-400">{passport.trustScore}/100</p>
              </div>
              <div className="h-8 w-px bg-border" />
              <div className="text-xs">
                <VerifiedName
                  name={userName || 'حسابك'}
                  verification={passport.verification.primary}
                  size="sm"
                  showRolePill
                />
                <p className="text-[11px] text-muted">
                  المستوى {passport.tier.level}: {passport.tier.nameAr}
                </p>
              </div>
            </div>
          ) : loading ? (
            <div className="skeleton h-14 w-44 rounded-2xl" />
          ) : null}
        </div>

        {passport ? (
          <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4 text-xs">
            <div className="rounded-2xl border border-border bg-card/70 p-3">
              <p className="text-[11px] text-muted">حالة القوانين</p>
              <p className="mt-1 font-bold flex items-center gap-1">
                {passport.standing === 'good' ? (
                  <>
                    <ShieldCheck className="h-4 w-4 text-emerald-400" /> سجل نظيف ✅
                  </>
                ) : (
                  <>
                    <ShieldAlert className="h-4 w-4 text-amber-400" /> {passport.standing === 'restricted' ? 'تقييد نشط' : 'تنبيه نشط'}
                  </>
                )}
              </p>
            </div>
            <div className="rounded-2xl border border-border bg-card/70 p-3">
              <p className="text-[11px] text-muted">المخالفات النشطة</p>
              <p className="num mt-1 font-extrabold">{passport.strikes}</p>
            </div>
            <div className="rounded-2xl border border-border bg-card/70 p-3">
              <p className="text-[11px] text-muted">إجمالي البلاغات</p>
              <p className="num mt-1 font-extrabold">{passport.complaintsSummary.total}</p>
            </div>
            <div className="rounded-2xl border border-border bg-card/70 p-3">
              <p className="text-[11px] text-muted">إجراءات فورية نُفّذت</p>
              <p className="num mt-1 font-extrabold text-emerald-400">{passport.complaintsSummary.actionTaken}</p>
            </div>
          </div>
        ) : null}
      </div>

      {/* File a Sealed Complaint Form */}
      <div className="rounded-3xl border border-border bg-card p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Flag className="h-4 w-4 text-amber-400" />
          <h3 className="text-sm font-extrabold">منظومة الشكاوى والبلاغات (بختم أدلة SHA-256)</h3>
        </div>
        <p className="text-xs text-muted">
          أي بلاغ يُختم فوراً ببصمة تشفير SHA-256 لحفظ الدليل حتى لو حذف المخالف رسالته، ويتم فحصه لحظياً لتطبيق العقوبة الفورية عند ثبوت المخالفة.
        </p>

        {justFiled ? (
          <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs space-y-1">
            <p className="font-bold text-emerald-300">
              ✅ تم تسجيل التذكرة <span className="font-mono">{justFiled.id}</span> — {STATUS_AR[justFiled.status].label}
            </p>
            <p className="font-mono text-[10px] text-muted truncate">SHA-256 Seal: {justFiled.evidenceHash}</p>
            {justFiled.enforcementSummaryAr ? <p className="text-foreground">{justFiled.enforcementSummaryAr}</p> : null}
          </div>
        ) : null}

        <div className="grid gap-2.5 sm:grid-cols-2">
          <input
            value={targetSafqaId}
            onChange={(e) => setTargetSafqaId(e.target.value)}
            placeholder="معرّف الشخص المُبلّغ عنه (مثال: SFQ-8K2M9P)"
            className="h-10 rounded-xl border border-border bg-accent/50 px-3 font-mono text-xs outline-none focus:border-primary"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as ComplaintCategory)}
            className="h-10 rounded-xl border border-border bg-accent/50 px-3 text-xs outline-none"
          >
            {CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>{c.label}</option>
            ))}
          </select>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="ملخص الشكوى أو سبب البلاغ…"
            className="sm:col-span-2 h-10 rounded-xl border border-border bg-accent/50 px-3 text-xs outline-none focus:border-primary"
          />
          <textarea
            rows={2}
            value={evidenceText}
            onChange={(e) => setEvidenceText(e.target.value)}
            placeholder="نص الرسالة أو الدليل (يُختم تلقائياً بـ SHA-256 ويفحصه حارس القوانين فوراً)…"
            className="sm:col-span-2 rounded-xl border border-border bg-accent/50 p-3 text-xs outline-none focus:border-primary"
          />
        </div>
        <div className="flex justify-end">
          <Button size="sm" onClick={submitComplaint} disabled={!targetSafqaId.trim() || !reason.trim() || submitting}>
            <FileCheck2 className="h-4 w-4" />
            <span>{submitting ? 'جاري الختم والفحص…' : 'إرسال بلاغ مختوم فوراً'}</span>
          </Button>
        </div>
      </div>

      {/* User's Complaints Tracker */}
      {passport?.recentComplaints?.length ? (
        <div className="rounded-3xl border border-border bg-card p-5 space-y-2.5">
          <h3 className="text-sm font-extrabold">متابعة شكاواك وبلاغاتك</h3>
          {passport.recentComplaints.map((t) => (
            <div key={t.id} className="rounded-2xl border border-border bg-accent/30 p-3 text-xs space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-extrabold text-primary">{t.id}</span>
                  <span className="font-mono text-[11px] text-muted">ضد {t.targetSafqaId}</span>
                </div>
                <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${STATUS_AR[t.status].cls}`}>
                  {STATUS_AR[t.status].label}
                </span>
              </div>
              <p className="font-semibold">{t.reason}</p>
              {t.enforcementSummaryAr ? <p className="text-emerald-300">{t.enforcementSummaryAr}</p> : null}
              {t.resolutionNoteAr ? <p className="text-sky-300">رد الإدارة: {t.resolutionNoteAr}</p> : null}
              <p className="font-mono text-[10px] text-muted truncate">SHA-256: {t.evidenceHash}</p>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** 1-tap Complaint Modal pre-filled from any Feed Post, Story, Channel Message, or Chat Message */
export function QuickComplaintModal({
  draft,
  onClose,
  onGuardAlert,
}: {
  draft: ComplaintDraft | null;
  onClose: () => void;
  onGuardAlert: (alert: GuardAlertPayload) => void;
}) {
  const [category, setCategory] = useState<ComplaintCategory>('scam');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState<ComplaintTicket | null>(null);

  if (!draft) return null;

  async function submit() {
    if (!draft || !reason.trim() || submitting) return;
    setSubmitting(true);
    try {
      const res = await c2Api.fileComplaint({
        targetSafqaId: draft.targetSafqaId,
        targetUserId: draft.targetUserId,
        targetType: draft.targetType,
        targetId: draft.targetId,
        category,
        reason: reason.trim(),
        evidenceText: draft.evidenceText || reason.trim(),
      });
      setDone(res.ticket);
    } catch (e) {
      onGuardAlert(extractGuardAlert(e));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-3xl border border-border bg-card p-5 shadow-2xl space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Flag className="h-4 w-4 text-amber-400" />
            <h3 className="text-sm font-extrabold">إبلاغ فوري (مختوم بـ SHA-256)</h3>
          </div>
          <button type="button" onClick={onClose}><X className="h-4 w-4" /></button>
        </div>

        {done ? (
          <div className="space-y-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs">
            <p className="font-bold text-emerald-300">
              ✅ تم تسجيل التذكرة <span className="font-mono">{done.id}</span> — {STATUS_AR[done.status].label}
            </p>
            {done.enforcementSummaryAr ? <p>{done.enforcementSummaryAr}</p> : null}
            <p className="font-mono text-[10px] text-muted truncate">SHA-256: {done.evidenceHash}</p>
            <div className="flex justify-end pt-1">
              <Button size="sm" onClick={onClose}>تم</Button>
            </div>
          </div>
        ) : (
          <>
            <div className="rounded-xl bg-accent/50 p-2.5 text-xs space-y-1">
              <p className="text-muted">المُبلّغ عنه: <span className="font-mono font-bold text-foreground">{draft.targetSafqaId}</span></p>
              {draft.evidenceText ? <p className="line-clamp-2 text-[11px] opacity-80">«{draft.evidenceText}»</p> : null}
            </div>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as ComplaintCategory)}
              className="h-10 w-full rounded-xl border border-border bg-accent/50 px-3 text-xs outline-none"
            >
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>{c.label}</option>
              ))}
            </select>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="اكتب سبب البلاغ باختصار…"
              className="h-10 w-full rounded-xl border border-border bg-accent/50 px-3 text-xs outline-none focus:border-primary"
            />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={onClose}>إلغاء</Button>
              <Button size="sm" onClick={submit} disabled={!reason.trim() || submitting}>
                {submitting ? 'جاري الفحص…' : 'إرسال البلاغ 🛡️'}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
