// «قائمة الانتظار» on the gate: honest position, email kept only if the visitor asks to be notified.
import { useEffect, useState } from 'react';
import { getFingerprint } from './games/fingerprint';
import { joinWaitlist, leaveWaitlist, waitlistStatus, wlTicket, type WlView } from './v3';
import './gate-v3.css';

export function WaitlistBox({ onInvite }: { onInvite: (code: string) => void }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [optIn, setOptIn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [view, setView] = useState<WlView | null>(null);

  useEffect(() => {
    const t = wlTicket.get();
    if (!t) return;
    waitlistStatus(t).then((v) => { setView(v); setOpen(true); }).catch(() => wlTicket.clear());
  }, []);

  const join = async () => {
    setBusy(true); setErr('');
    try { setView(await joinWaitlist(email.trim(), optIn, getFingerprint())); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const leave = async () => {
    const t = wlTicket.get();
    if (!t) return;
    setBusy(true);
    try { await leaveWaitlist(t); wlTicket.clear(); setView(null); setEmail(''); setOptIn(false); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const code = view?.inviteLink ? new URL(view.inviteLink).searchParams.get('invite') : null;

  if (!open) {
    return <button type="button" className="gt-link wl-open" onClick={() => setOpen(true)}>📝 مش معاك دعوة؟ سجّل في قائمة الانتظار</button>;
  }
  return (
    <section className="wl" aria-label="قائمة الانتظار">
      <h2>📝 قائمة الانتظار</h2>
      {view?.status === 'invited' && code ? (<>
        <p>دورك جه 🎉 عندك دعوة شخصية بتشتغل مرة واحدة.</p>
        <button type="button" className="gt-btn gold" onClick={() => onInvite(code)}>افتح البوابة بدعوتي</button>
      </>) : view?.status === 'waiting' && typeof view.position === 'number' ? (<>
        <p className="wl-pos">مكانك في الطابور: <b>#{view.position}</b>{view.ahead ? ` — قدامك ${view.ahead}` : ' — انت الأول'}</p>
        <p className="wl-small">{view.already ? 'انت مسجّل قبل كده. ' : ''}الرقم ده حقيقي ومن غير تجميل: عمر بيفتح دعوات بالترتيب وعلى دفعات.{view.optIn ? ' هنبعتلك إيميل واحد لما دورك ييجي.' : ' ارجع للصفحة دي تشوف دورك.'}</p>
        {view.ticket || wlTicket.get() ? <button type="button" className="gt-link" disabled={busy} onClick={() => void leave()}>اخرج من القائمة وامسح إيميلي</button> : null}
      </>) : view?.already ? (
        <p className="wl-small">الإيميل ده مسجّل قبل كده{typeof view.position === 'number' ? ` (مكانه #${view.position})` : ''}. لو ده انت، ارجع من نفس الجهاز اللي سجّلت منه.</p>
      ) : (<>
        <p className="wl-small">سيب إيميلك وخد رقمك الحقيقي في الطابور. الدخول لما ييجي دورك بيكون مؤقت زي أي دعوة.</p>
        <input className="gt-in" dir="ltr" type="email" inputMode="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        <label className="wl-check"><input type="checkbox" checked={optIn} onChange={(e) => setOptIn(e.target.checked)} /> ابعتولي إيميل واحد لما دوري ييجي (اختياري)</label>
        <p className="wl-small">بنحفظ بصمة مشفّرة للإيميل عشان مايتكررش. الإيميل نفسه بنحفظه مشفّر <b>بس لو</b> علّمت على الإيميل، ونمسحه لو خرجت من القائمة. <a href="/privacy#gate-protection" target="_blank" rel="noopener noreferrer">الخصوصية</a></p>
        <div className="gt-err" role="alert">{err}</div>
        <button type="button" className="gt-btn gold" disabled={busy || !/^\S+@\S+\.\S{2,}$/.test(email.trim())} onClick={() => void join()}>{busy ? '…' : 'سجّلني'}</button>
      </>)}
      {err && view ? <div className="gt-err" role="alert">{err}</div> : null}
    </section>
  );
}
