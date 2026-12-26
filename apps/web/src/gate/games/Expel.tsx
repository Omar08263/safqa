// Honest restriction page (2026-12-09): replaces the fake Chrome crash /
// NXDOMAIN pages. Clear Arabic: access is restricted, the general reason,
// when it ends (Cairo time), and the appeal button. Nothing fake.
import { useState } from 'react';
import { appealUrl, fmtUntil, type Restriction } from '../expel';
import { EDGE_URL } from '../../lib/edge';
import { getAccess } from '../../lib/auth-tokens';
import './appeal.css';

type Out = { outcome: 'clear' | 'innocent' | 'guilty'; reason: string; reward?: string | null; credited?: boolean; until?: number | null; evidence?: { hard: number; last24h: number; total30d: number } };
/** «اتظلمت؟» chat: the visitor explains (optional), then one button runs the deterministic server re-check of their own evidence. */
export function AppealChat({ fp, onClose }: { fp: string; onClose: () => void }) {
  const [msg, setMsg] = useState('');
  const [log, setLog] = useState<{ who: 'bot' | 'me'; t: string }[]>([{ who: 'bot', t: 'أهلاً 👋 لو شايف إن التقييد غلط، اكتب لنا اللي حصل (اختياري)، وبعدين دوس «إعادة الفحص». السيرفر هيراجع الأدلة المسجّلة على جهازك وشبكتك بس — من غير ما حد يحكم بمزاجه.' }]);
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<Out | null>(null);
  const run = async () => {
    setBusy(true);
    if (msg.trim()) setLog((l) => [...l, { who: 'me', t: msg.trim() }]);
    setLog((l) => [...l, { who: 'bot', t: '🔍 بنراجع الأدلة على السيرفر…' }]);
    try {
      const r = await fetch(`${EDGE_URL}/api/v6/shield/recheck`, { method: 'POST', headers: { 'content-type': 'application/json', ...(getAccess() ? { authorization: `Bearer ${getAccess()}` } : {}) }, body: JSON.stringify({ fp, message: msg.slice(0, 300) }) });
      const j = (await r.json()) as Out & { ok?: boolean; message?: string };
      if (!r.ok || !j.outcome) throw new Error(j.message || 'error');
      setLog((l) => [...l, { who: 'bot', t: `النتيجة: ${j.reason}${j.evidence ? ` (محاولات اختراق: ${j.evidence.hard} · نشاط آخر 24 ساعة: ${j.evidence.last24h})` : ''}` }]);
      setOut(j);
    } catch { setLog((l) => [...l, { who: 'bot', t: '⚠️ الفحص مااكتملش — جرّب تاني بعد دقيقة.' }]); }
    setBusy(false);
  };
  if (out && out.outcome !== 'guilty') return <WinScreen credited={out.credited ?? false} reward={out.reward ?? null} clear={out.outcome === 'clear'} />;
  if (out) return <BadScreen until={out.until ?? null} reason={out.reason} />;
  return (
    <div className="ap-win" role="dialog" aria-modal="true" aria-label="تظلم">
      <div className="ap-box">
        <div className="ap-hd"><span aria-hidden="true">🛡️</span><b>اتظلمت؟</b><button type="button" aria-label="اقفل" onClick={onClose}>✕</button></div>
        <div className="ap-msgs" aria-live="polite">{log.map((m, i) => <div key={i} className={`ap-m ${m.who}`}>{m.t}</div>)}</div>
        <div className="ap-ft">
          <textarea value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={300} placeholder="احكي لنا باختصار (اختياري)" aria-label="رسالتك" />
          <button type="button" className="ap-go" disabled={busy} onClick={run}>{busy ? 'بنفحص…' : '🔍 إعادة الفحص التلقائي'}</button>
        </div>
      </div>
    </div>
  );
}
function WinScreen({ reward, clear, credited }: { reward: string | null; clear: boolean; credited: boolean }) {
  const conf = Array.from({ length: 36 }, (_, i) => ({ left: `${(i * 97) % 100}%`, bg: ['#f6d77d', '#fff3c8', '#d6a23a', '#ffe9a8'][i % 4], dur: `${2.4 + (i % 7) * 0.4}s`, delay: `${(i % 9) * 0.15}s` }));
  return (
    <div className="ap-out ap-win-ok" role="alertdialog" aria-label="براءة">
      <div className="ap-rays" aria-hidden="true" />
      {conf.map((c, i) => <i key={i} className="ap-conf" aria-hidden="true" style={{ left: c.left, background: c.bg, animationDuration: c.dur, animationDelay: c.delay }} />)}
      <div className="rel">
        <div className="ap-coin" aria-hidden="true" />
        <h2>{clear ? 'مفيش أي تقييد عليك ✅' : 'طلعت بريء — الدخول رجع فورًا ✨'}</h2>
        <p>{clear ? 'جهازك مش متقيّد دلوقتي.' : 'الفحص الآلي ما لقاش أي دليل ضدك، واتشال التقييد حالًا. آسفين على الإزعاج.'}</p>
        {reward && <div className="ap-rw">🎁 هديتك: {reward}</div>}
        {reward && <p style={{ fontSize: 13, opacity: .8 }}>{credited ? 'اتضافت لحسابك ✅' : 'سجّل دخول بحسابك وأعد الفحص عشان تتضاف لحسابك.'}</p>}
        <div><a className="ap-go" href="/">ادخل صفقة</a></div>
      </div>
    </div>
  );
}
function BadScreen({ until, reason }: { until: number | null; reason: string }) {
  return (
    <div className="ap-out ap-win-bad" role="alertdialog" aria-label="التقييد اتأكد">
      <div className="rel">
        <div className="ap-x" aria-hidden="true">⛔</div>
        <h2>الفحص أكّد المخالفة</h2>
        <p>{reason}.</p>
        <p>الجلسة اتقفلت، ومدة التقييد زادت{until ? <> لحد <b>{fmtUntil(until)}</b> (بتوقيت القاهرة)</> : ''}، وحدود الاستخدام على جهازك وشبكتك بقت أقل.</p>
        <p style={{ opacity: .7, fontSize: 13 }}>أي حظر دائم مش بيتعمل غير بموافقة صاحب الموقع بنفسه.</p>
      </div>
    </div>
  );
}


export function RestrictedPage({ fp, restriction }: { fp: string; restriction: Restriction | null }) {
  const [chat, setChat] = useState(false);
  const until = restriction?.until ?? null;
  return (
    <main className="gm-ban" dir="rtl" lang="ar" role="main" aria-labelledby="gm-ban-h">
      <div className="gm-ban-card">
        <div className="gm-ban-icon" aria-hidden="true">⛔</div>
        <h1 id="gm-ban-h" className="gm-ban-h">الدخول لصفقة مقيّد مؤقتًا</h1>
        <p className="gm-ban-p">نظام الحماية لاحظ نشاط من الجهاز أو الشبكة دي مخالف لقواعد البوابة، فاتقيّد الدخول مؤقتًا. ده مش عطل في الموقع.</p>
        {restriction?.reason && <p className="gm-ban-p"><b>السبب العام:</b> {restriction.reason}</p>}
        <p className="gm-ban-p">
          {until
            ? <>ينتهي التقييد تلقائيًا: <b>{fmtUntil(until)}</b> (بتوقيت القاهرة)</>
            : 'التقييد ده مستمر لحد ما فريق صفقة يراجع حالتك — قدّم تظلم تحت.'}
        </p>
        <p className="gm-ban-muted">لو إنت مش السبب (مثلاً بتستخدم نفس شبكة موبايل مع ناس تانية)، ابعت تظلم وهنراجعه بنفسنا.</p>
        <button type="button" className="gm-ban-btn ap-open-main" onClick={() => setChat(true)}>اتظلمت؟ 💬</button>
        {chat && <AppealChat fp={fp} onClose={() => setChat(false)} />}
        <a className="gm-ban-link" href={appealUrl(fp)} target="_blank" rel="noopener noreferrer">أو قدّم تظلم مكتوب للمراجعة اليدوية</a>
        <a className="gm-ban-link" href="/privacy">إزاي بنحمي بياناتك؟</a>
      </div>
    </main>
  );
}
