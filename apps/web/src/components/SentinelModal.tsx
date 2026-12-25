// Live AI Specialist Verification Modal («خبير الأمان الذكي — تحقق فوري»)
// Opens instantaneously on any 428 / X-Safqa-Sentinel: challenge response.
import { ShieldAlert, Send, Ban, CheckCircle2 } from 'lucide-react';
import { useState } from 'react';
import { emitSentinelDecision, verifyWithAiSpecialist, type SentinelDecision } from '../lib/sentinel';

type ChatMsg = { role: 'assistant' | 'user'; content: string };

export function SentinelModal({ decision }: { decision: SentinelDecision }) {
  const opening =
    decision.challenge?.openingMessage ||
    'مرحبًا، أنا خبير الأمان الذكي في صفقة 🛡️ رصدنا نشاطًا يحتاج للتحقق الفوري. وضّحلي في جملة بسيطة إيه اللي كنت بتعمله دلوقتي عشان أتأكد إنك مستخدم حقيقي.';
  const [msgs, setMsgs] = useState<ChatMsg[]>([{ role: 'assistant', content: opening }]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [turnsLeft, setTurnsLeft] = useState(
    Math.max(1, (decision.challenge?.maxTurns ?? 3) - (decision.challenge?.turns ?? 0)),
  );
  const [verified, setVerified] = useState(false);

  async function sendReply() {
    const text = input.trim();
    if (!text || busy) return;
    setMsgs((prev) => [...prev, { role: 'user', content: text }]);
    setInput('');
    setBusy(true);
    try {
      const res = await verifyWithAiSpecialist({ action: 'reply', message: text, ruleId: decision.ruleId });
      setMsgs((prev) => [...prev, { role: 'assistant', content: res.message }]);
      if (typeof res.turnsLeft === 'number') setTurnsLeft(res.turnsLeft);
      if (res.verdict === 'verified') {
        setVerified(true);
        setTimeout(() => emitSentinelDecision(null), 900);
      }
      // On failed/refused, verifyWithAiSpecialist emits the escalated ViolationScreen decision immediately!
    } finally {
      setBusy(false);
    }
  }

  async function refuseCheck() {
    if (busy) return;
    setBusy(true);
    try {
      await verifyWithAiSpecialist({ action: 'refuse', ruleId: decision.ruleId });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/85 p-3 sm:p-5"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label="خبير الأمان الذكي — تحقق فوري"
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-[#e6ba56]/40 bg-[#0d0c09] text-[#f5efe2] shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-[#e6ba56]/20 bg-[#17130b] px-4 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#e6ba56]/15 text-[#e6ba56]">
              {verified ? <CheckCircle2 className="h-5 w-5 text-emerald-400" /> : <ShieldAlert className="h-5 w-5" />}
            </span>
            <div className="min-w-0">
              <p className="text-sm font-bold text-[#f4d078]">خبير الأمان الذكي — تحقق فوري</p>
              <p className="truncate text-[11px] text-[#b8ab93]">
                القاعدة {decision.ruleId} · {decision.ruleTitleAr}
              </p>
            </div>
          </div>
          <span className="shrink-0 rounded-full border border-[#e6ba56]/30 bg-[#e6ba56]/10 px-2.5 py-1 text-[11px] font-bold text-[#f4d078]">
            {turnsLeft} محاولات
          </span>
        </div>

        <div className="max-h-[46vh] space-y-2.5 overflow-y-auto px-4 py-3.5">
          {msgs.map((m, idx) => (
            <div
              key={idx}
              className={
                m.role === 'user'
                  ? 'me-auto max-w-[85%] rounded-2xl rounded-ee-sm bg-[#e6ba56]/15 px-3.5 py-2.5 text-sm leading-6 text-[#f8f3e8] border border-[#e6ba56]/30'
                  : 'ms-auto max-w-[90%] rounded-2xl rounded-es-sm bg-[#1a1813] px-3.5 py-2.5 text-sm leading-6 text-[#e8dfc9] border border-white/10'
              }
            >
              {m.content}
            </div>
          ))}
        </div>

        {!verified && (
          <div className="space-y-2.5 border-t border-white/10 bg-[#12100c] p-3.5">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={input}
                disabled={busy}
                maxLength={400}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void sendReply()}
                placeholder="اكتب توضيحك لخبير الأمان..."
                className="min-h-[44px] flex-1 rounded-xl border border-[#e6ba56]/25 bg-[#0a0907] px-3.5 text-sm text-[#f5efe2] placeholder:text-[#8f8473] focus:border-[#e6ba56] focus:outline-none"
              />
              <button
                type="button"
                disabled={busy || !input.trim()}
                onClick={() => void sendReply()}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl bg-gradient-to-b from-[#f0c766] to-[#c9962b] px-4 text-sm font-bold text-[#140f05] disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
                <span>إرسال</span>
              </button>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void refuseCheck()}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-red-500/35 bg-red-500/10 px-3 text-xs font-bold text-red-300 hover:bg-red-500/20 disabled:opacity-50"
            >
              <Ban className="h-4 w-4" />
              <span>رفض التحقق (تُطبَّق العقوبة فورًا وفق القاعدة ENF-02)</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
