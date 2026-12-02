// «بوابة صفقة» (MVP): a web-level gate. Server decides via /api/gate/status; logged-in users, the Hub and the kill
// switch (KV gate_enabled) always let you through. If the API is unreachable we fail OPEN so the site never breaks.
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { EDGE_URL } from '../lib/auth-tokens';
import './gate.css';

// Captured before installEdgeBridge() wraps window.fetch, so gate calls always go straight to the Worker.
const rawFetch: typeof fetch = window.fetch.bind(window);
const TOKEN = 'safqa.gate.v1';
const EXEMPT_PATH = /^\/(auth\/|admin|privacy|terms)/;
const BOT = /bot|crawl|spider|slurp|facebookexternalhit|whatsapp|telegram|preview|lighthouse/i;
type Step = 'check' | 'locked' | 'menu' | 'code' | 'chat' | 'welcome' | 'open';
type Msg = { role: 'user' | 'assistant'; content: string };

async function call<T>(path: string, body: unknown, auth = false): Promise<T> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  const at = auth ? localStorage.getItem('safqa.access') : null;
  if (at) headers.authorization = `Bearer ${at}`;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 25_000);
  try {
    const r = await rawFetch(`${EDGE_URL}${path}`, { method: 'POST', headers, body: JSON.stringify(body), signal: ctl.signal });
    const j = (await r.json().catch(() => ({}))) as T & { error?: { message?: string }; message?: string };
    if (!r.ok) throw new Error(j?.error?.message || j?.message || 'حصلت مشكلة، جرّب تاني');
    return j;
  } finally { clearTimeout(t); }
}
const PARTS = Array.from({ length: 16 }, (_, i) => ({ x: `${(i * 37 + 8) % 100}%`, s: `${2 + (i % 3)}px`, d: `${7 + (i % 5) * 1.6}s`, w: `${(i * 0.9) % 7}s`, dx: `${(i % 2 ? 1 : -1) * (10 + (i % 4) * 8)}px` }));

function Shell({ children, cls = '' }: { children: ReactNode; cls?: string }) {
  return (
    <div className={`gt ${cls}`} role="dialog" aria-modal="true" aria-label="بوابة صفقة">
      <div className="gt-glow" />
      {PARTS.map((p, i) => <span key={i} className="gt-p" style={{ '--x': p.x, '--s': p.s, '--d': p.d, '--w': p.w, '--dx': p.dx } as React.CSSProperties} />)}
      {children}
    </div>
  );
}

export function Gate({ children }: { children: ReactNode }) {
  const skip = BOT.test(navigator.userAgent) || EXEMPT_PATH.test(location.pathname);
  const cached = !!localStorage.getItem(TOKEN) || !!localStorage.getItem('safqa.access');
  const [step, setStep] = useState<Step>(skip || cached ? 'open' : 'check');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [msgs, setMsgs] = useState<Msg[]>([{ role: 'assistant', content: 'أنا حارس البوابة 🛡️ مش بفتح لأي حد. قولي: بتدوّر على إيه؟ وليه عايز تدخل صفقة؟' }]);
  const [text, setText] = useState('');
  const [left, setLeft] = useState<number | null>(null);
  const [prog, setProg] = useState(0);
  const [got, setGot] = useState('');
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (skip) return;
    let live = true;
    const token = localStorage.getItem(TOKEN) ?? '';
    call<{ enabled: boolean; unlocked: boolean }>('/api/gate/status', { token }, true)
      .then((r) => { if (!live) return; if (r.unlocked) setStep('open'); else { localStorage.removeItem(TOKEN); setStep('locked'); } })
      .catch(() => { if (live && step === 'check') setStep('open'); }); // API down → fail open
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs]);

  const redeem = async (c: string) => {
    setBusy(true); setErr('');
    try {
      const r = await call<{ token: string }>('/api/gate/redeem', { code: c });
      localStorage.setItem(TOKEN, r.token);
      setStep('welcome');
      setTimeout(() => setStep('open'), 3800);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const send = async () => {
    const t = text.trim();
    if (!t || busy) return;
    const next: Msg[] = [...msgs, { role: 'user', content: t }];
    setMsgs(next); setText(''); setBusy(true); setErr('');
    try {
      const r = await call<{ reply: string; left?: number; progress?: number; code?: string; capped?: boolean; disabled?: boolean }>('/api/gate/chat', { messages: next.slice(-8) });
      if (r.disabled) { setStep('open'); return; }
      setMsgs([...next, { role: 'assistant', content: r.reply }]);
      if (typeof r.left === 'number') setLeft(r.left);
      if (typeof r.progress === 'number') setProg(r.progress);
      if (r.code) setGot(r.code);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  if (step === 'open') return <>{children}</>;
  if (step === 'check') return <div className="gt" aria-busy="true"><div className="gt-glow" /></div>;
  const logo = <img className="gt-logo" src="/brand/safqa-mark-512.webp" alt="صفقة" width={104} height={104} />;
  if (step === 'welcome') {
    return (
      <Shell cls="gt-wel"><div className="gt-card"><img className="gt-logo big" src="/brand/safqa-mark-512.webp" alt="" /><span className="gt-badge">أهلاً بيك ✦</span><h1>اتفتحت لك البوابة</h1><p>دخلت نادي صفقة. أحسن عروض الإلكترونيات في مصر مستنياك.</p></div></Shell>
    );
  }
  return (
    <Shell>
      <div className="gt-card">
        {logo}
        {step === 'locked' && (<>
          <span className="gt-badge">دعوة مؤقتة · INVITE ONLY</span>
          <h1>صفقة بالدعوة بس</h1>
          <p>الموقع مقفول مؤقتًا. ادخل بكود دعوة، أو أقنع حارس البوابة إنك تستاهل.</p>
          <button className="gt-btn gold" onClick={() => setStep('code')}>🔑 معايا كود دعوة</button>
          <button className="gt-btn" onClick={() => setStep('chat')}>🛡️ أقنع حارس البوابة</button>
        </>)}
        {step === 'code' && (<>
          <h1>أدخل كود الدعوة</h1>
          <input className="gt-in code" dir="ltr" autoFocus placeholder="SAFQA-XXXX-XXXX-XXXX" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void redeem(code)} />
          <div className="gt-err" role="alert">{err}</div>
          <button className="gt-btn gold" disabled={busy || code.trim().length < 8} onClick={() => void redeem(code)}>{busy ? '...' : 'افتح البوابة'}</button>
          <button className="gt-link" onClick={() => { setErr(''); setStep('locked'); }}>رجوع</button>
        </>)}
        {step === 'chat' && (<>
          <div className="gt-bar"><span className="gt-dots" aria-label="اقتناع الحارس">{[0, 1].map((i) => <i key={i} className={i < prog ? 'on' : ''} />)}</span><span>{left == null ? '8 رسايل في اليوم' : `باقي ${left} رسايل النهارده`}</span></div>
          <div className="gt-chat">{msgs.map((m, i) => <div key={i} className={`gt-m ${m.role === 'user' ? 'me' : 'bot'}`}>{m.content}</div>)}<div ref={end} /></div>
          {got ? (<>
            <div className="gt-code" dir="ltr">{got}</div>
            <button className="gt-btn gold" disabled={busy} onClick={() => void redeem(got)}>✨ افتح البوابة</button>
          </>) : left === 0 ? (<div className="gt-err">خلّصت محاولات النهارده. جرّب بكرة 🌙</div>) : (<div className="gt-row">
            <input className="gt-in" maxLength={400} placeholder="اكتب للحارس..." value={text} disabled={busy} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void send()} />
            <button className="gt-btn gold" disabled={busy || !text.trim()} onClick={() => void send()}>{busy ? '…' : 'ابعت'}</button>
          </div>)}
          <div className="gt-err" role="alert">{err}</div>
          <button className="gt-link" onClick={() => setStep('locked')}>رجوع</button>
        </>)}
      </div>
    </Shell>
  );
}
