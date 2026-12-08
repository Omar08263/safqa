// «بوابة صفقة» — premium gate: two tabs (code / convince the guard).
// Server decides via /api/gate/status; logged-in users, the Hub and the kill
// switch (KV gate_enabled) always let you through. If the API is unreachable we fail OPEN so the site never breaks.
// New paths: POST /api/v6/access/verify (temporary codes) + POST /api/v6/access/gatekeeper (AI guard, 30-min session).
// Legacy /api/gate/redeem + /api/gate/chat stay as fallbacks only (old codes / old guard).
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { EDGE_URL } from '../lib/auth-tokens';
import './gate.css';
import { clearTempSession, formatHMS, isExpiringSoon, readTempSession, writeTempSession } from './session';

// Captured before installEdgeBridge() wraps window.fetch, so gate calls always go straight to the Worker.
const rawFetch: typeof fetch = window.fetch.bind(window);
const TOKEN = 'safqa.gate.v1';
const SID_KEY = 'safqa.gk.sid';
const EXEMPT_PATH = /^\/(auth\/|admin|privacy|terms)/;
const BOT = /bot|crawl|spider|slurp|facebookexternalhit|whatsapp|telegram|preview|lighthouse/i;
type Step = 'check' | 'locked' | 'welcome' | 'open' | 'expired';
type Tab = 'code' | 'guard';
type Msg = { role: 'user' | 'assistant'; content: string };
type Welcome = { via: 'code' | 'guard'; ttlMin: number | null; expiresAt: number | null };

async function call<T>(path: string, body: unknown, auth = false, timeoutMs = 25_000): Promise<T> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  const at = auth ? localStorage.getItem('safqa.access') : null;
  if (at) headers.authorization = `Bearer ${at}`;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await rawFetch(`${EDGE_URL}${path}`, { method: 'POST', headers, body: JSON.stringify(body), signal: ctl.signal });
    const j = (await r.json().catch(() => ({}))) as T & { error?: { message?: string }; message?: string };
    if (!r.ok) throw new Error(j?.error?.message || j?.message || 'جرّب تاني');
    return j;
  } finally { clearTimeout(t); }
}
const PARTS = Array.from({ length: 16 }, (_, i) => ({ x: `${(i * 37 + 8) % 100}%`, s: `${2 + (i % 3)}px`, d: `${7 + (i % 5) * 1.6}s`, w: `${(i * 0.9) % 7}s`, dx: `${(i % 2 ? 1 : -1) * (10 + (i % 4) * 8)}px` }));

function getSid(): string {
  try {
    let s = localStorage.getItem(SID_KEY);
    if (!s) { s = (crypto.randomUUID ? crypto.randomUUID() : `gk-${Date.now()}-${Math.random().toString(36).slice(2)}`); localStorage.setItem(SID_KEY, s); }
    return s;
  } catch { return 'anon'; }
}
const cairoClock = (ms: number) => {
  try {
    const d = new Date(ms + 2 * 3600_000);
    const h = d.getUTCHours();
    const hh = h % 12 === 0 ? 12 : h % 12;
    return `${hh}:${String(d.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'ص' : 'م'}`;
  } catch { return ''; }
};

function Shell({ children, cls = '' }: { children: ReactNode; cls?: string }) {
  return (
    <div className={`gt ${cls}`} role="dialog" aria-modal="true" aria-label="بوابة صفقة">
      <div className="gt-glow" />
      <div className="gt-aurora" aria-hidden="true" />
      {PARTS.map((p, i) => <span key={i} className="gt-p" style={{ '--x': p.x, '--s': p.s, '--d': p.d, '--w': p.w, '--dx': p.dx } as React.CSSProperties} />)}
      {children}
    </div>
  );
}

function SessionTimer({ exp, now }: { exp: number; now: number }) {
  const left = exp - now;
  if (left <= 0) return null;
  return (
    <div className={`gt-timer${isExpiringSoon(left) ? ' soon' : ''}`} role="timer" aria-label="الوقت المتبقي من الدعوة">
      <span className="gt-timer-dot" aria-hidden="true" />⏳ باقي من دعوتك <bdi className="gt-timer-num" dir="ltr">{formatHMS(left)}</bdi>
    </div>
  );
}

export function Gate({ children }: { children: ReactNode }) {
  const skip = BOT.test(navigator.userAgent) || EXEMPT_PATH.test(location.pathname);
  const cached = !!localStorage.getItem(TOKEN) || !!localStorage.getItem('safqa.access');
  const [step, setStep] = useState<Step>(skip || cached ? 'open' : 'check');
  const [tab, setTab] = useState<Tab>('code');
  const [welcome, setWelcome] = useState<Welcome | null>(null);
  // Code tab
  const [code, setCode] = useState('');
  const [codeErr, setCodeErr] = useState('');
  const [codeBusy, setCodeBusy] = useState(false);
  // Guard tab
  const [msgs, setMsgs] = useState<Msg[]>([{ role: 'assistant', content: 'أنا حارس البوابة 🛡️ مش بفتح لأي حد. احكِ لي ليه عايز تدخل — لو اقتنعت، أفتح لك البوابة.' }]);
  const [text, setText] = useState('');
  const [guardBusy, setGuardBusy] = useState(false);
  const [guardErr, setGuardErr] = useState('');
  const [attemptsLeft, setAttemptsLeft] = useState(3);
  const [cooldownUntil, setCooldownUntil] = useState<number | null>(null);
  const [nowTick, setNowTick] = useState(Date.now());
  // Temporary session countdown (invite code / guard only — never owner or
  // legacy tokens, which carry no expiresAt). Restored from storage on boot.
  const [tempExp, setTempExp] = useState<number | null>(() => readTempSession()?.exp ?? null);

  const expireSession = () => {
    try { localStorage.removeItem(TOKEN); } catch { /* ignore */ }
    clearTempSession();
    setTempExp(null);
    setStep('expired');
  };
  // Legacy guard fallback (only if the new gatekeeper endpoint is unreachable)
  const [gkLegacy, setGkLegacy] = useState(false);
  const [left, setLeft] = useState<number | null>(null);
  const [prog, setProg] = useState(0);
  const [got, setGot] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const sidRef = useRef<string>('');

  useEffect(() => {
    if (skip) return;
    let live = true;
    const token = localStorage.getItem(TOKEN) ?? '';
    call<{ enabled: boolean; unlocked: boolean }>('/api/gate/status', { token }, true)
      .then((r) => {
        if (!live) return;
        if (r.unlocked) {
          const meta = readTempSession();
          if (meta && meta.exp <= Date.now()) { expireSession(); return; }
          if (meta) setTempExp(meta.exp);
          setStep('open');
        } else {
          localStorage.removeItem(TOKEN);
          clearTempSession();
          setTempExp(null);
          setStep('locked');
        }
      })
      .catch(() => { if (live && step === 'check') setStep('open'); }); // API down → fail open
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs]);
  useEffect(() => {
    if (!cooldownUntil) return;
    const t = setInterval(() => setNowTick(Date.now()), 20_000);
    return () => clearInterval(t);
  }, [cooldownUntil]);
  // Temporary session: 1s countdown ticker + 60s server re-validation.
  // At zero the session clears and the expiry panel shows on its own; an admin
  // revoke kicks the session at the next status check, before local expiry.
  useEffect(() => {
    if (step !== 'open' || tempExp == null) return;
    setNowTick(Date.now()); // first paint must use a fresh clock, not mount time
    const check = async () => {
      if (Date.now() >= tempExp) { expireSession(); return; }
      try {
        const token = localStorage.getItem(TOKEN) ?? '';
        const r = await call<{ unlocked: boolean }>('/api/gate/status', { token }, true);
        if (!r.unlocked) expireSession();
      } catch { /* network blip: the local countdown still governs */ }
    };
    void check();
    const tick = setInterval(() => {
      setNowTick(Date.now());
      if (Date.now() >= tempExp) expireSession();
    }, 1000);
    const recheck = setInterval(() => { void check(); }, 60_000);
    const onVis = () => { if (!document.hidden) void check(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(tick); clearInterval(recheck); document.removeEventListener('visibilitychange', onVis); };
  }, [step, tempExp]); // eslint-disable-line react-hooks/exhaustive-deps

  const openWith = (w: Welcome) => {
    setWelcome(w);
    setStep('welcome');
    setTimeout(() => setStep('open'), 4200);
  };
  const redeem = async (c: string) => {
    setCodeBusy(true); setCodeErr('');
    try {
      const r = await call<{ token: string }>('/api/gate/redeem', { code: c });
      localStorage.setItem(TOKEN, r.token);
      openWith({ via: 'code', ttlMin: null, expiresAt: null });
    } catch (e) { setCodeErr((e as Error).message); } finally { setCodeBusy(false); }
  };
  const verify = async (c: string) => {
    setCodeBusy(true); setCodeErr('');
    try {
      const r = await call<{ token: string; expiresAt?: number; ttlMin?: number }>('/api/v6/access/verify', { code: c });
      localStorage.setItem(TOKEN, r.token);
      if (r.expiresAt) { writeTempSession({ exp: r.expiresAt, via: 'code' }); setTempExp(r.expiresAt); }
      openWith({ via: 'code', ttlMin: r.ttlMin ?? null, expiresAt: r.expiresAt ?? null });
    } catch (e) {
      // Legacy fallback: codes minted by the old gate (D1/KV) are not in Turso.
      try { await redeem(c); } catch { setCodeErr((e as Error).message); }
    } finally { setCodeBusy(false); }
  };
  const sendGuard = async () => {
    const t = text.trim();
    if (!t || guardBusy) return;
    if (!sidRef.current) sidRef.current = getSid();
    const next: Msg[] = [...msgs, { role: 'user', content: t }];
    setMsgs(next); setText(''); setGuardBusy(true); setGuardErr('');
    try {
      // Guard round trip = judge + spoken reply, two sequential LLM calls;
      // production latency measures 30–65s+, so the 25s default would abort
      // most non-grant replies before the server answers (2026-12-08).
      const r = await call<{ reply: string; attemptsLeft?: number; cooldown?: boolean; retryAt?: number; capped?: boolean; busy?: boolean; granted?: boolean; token?: string; ttlMin?: number; disabled?: boolean }>('/api/v6/access/gatekeeper', { messages: next.slice(-8), sid: sidRef.current }, false, 120_000);
      if (r.disabled) { setStep('open'); return; }
      setMsgs([...next, { role: 'assistant', content: r.reply }]);
      if (typeof r.attemptsLeft === 'number') setAttemptsLeft(r.attemptsLeft);
      if (r.cooldown && r.retryAt) setCooldownUntil(r.retryAt);
      if (r.granted && r.token) {
        localStorage.setItem(TOKEN, r.token);
        const exp = Date.now() + (r.ttlMin ?? 30) * 60_000;
        writeTempSession({ exp, via: 'guard' });
        setTempExp(exp);
        setTimeout(() => openWith({ via: 'guard', ttlMin: r.ttlMin ?? 30, expiresAt: exp }), 900);
      }
    } catch (e) {
      // Fallback: old gate chat (same messages, old daily cap + 2-win code mint).
      try {
        const r2 = await call<{ reply: string; left?: number; progress?: number; code?: string; capped?: boolean; disabled?: boolean }>('/api/gate/chat', { messages: next.slice(-8) }, false, 120_000);
        if (r2.disabled) { setStep('open'); return; }
        setGkLegacy(true);
        setMsgs([...next, { role: 'assistant', content: r2.reply }]);
        if (typeof r2.left === 'number') setLeft(r2.left);
        if (typeof r2.progress === 'number') setProg(r2.progress);
        if (r2.code) setGot(r2.code);
      } catch (e2) {
        // An abort must never surface as a raw English DOMException.
        const aborted = (e as Error)?.name === 'AbortError' || (e2 as Error)?.name === 'AbortError';
        setGuardErr(aborted ? 'الحارس اتأخر — جرّب تاني' : (e as Error).message);
      }
    } finally { setGuardBusy(false); }
  };

  if (step === 'open') {
    return (
      <>
        {tempExp != null && <SessionTimer exp={tempExp} now={nowTick} />}
        {children}
      </>
    );
  }
  if (step === 'check') return <div className="gt" aria-busy="true"><div className="gt-glow" /></div>;
  const logo = <img className="gt-logo" src="/brand/safqa-mark-512.webp" alt="صفقة" width={104} height={104} />;
  if (step === 'expired') {
    return (
      <Shell cls="gt-wel"><div className="gt-card">
        <img className="gt-logo big" src="/brand/safqa-mark-512.webp" alt="" />
        <span className="gt-badge">انتهت الدعوة ✦</span>
        <h1>انتهت مدة الدعوة</h1>
        <p>خلص وقت دعوتك المؤقتة — الموقع اتقفل تاني لحد ما تدخل بدعوة جديدة.</p>
        <button className="gt-btn gold" onClick={() => { setTab('code'); setStep('locked'); }}>🔑 ادخل بكود جديد</button>
        <button className="gt-btn" onClick={() => { setTab('guard'); setStep('locked'); }}>🛡️ أقنع الحارس</button>
      </div></Shell>
    );
  }
  if (step === 'welcome') {
    return (
      <Shell cls="gt-wel"><div className="gt-card">
        <img className="gt-logo big" src="/brand/safqa-mark-512.webp" alt="" />
        <span className="gt-badge">أهلاً بيك ✦</span>
        <h1>اتفتحت لك البوابة</h1>
        <p>دخلت نادي صفقة. أحسن عروض الإلكترونيات في مصر مستنياك.</p>
        {welcome?.via === 'guard' && <p className="gt-note">🛡️ دخولك شغال {welcome.ttlMin ?? 30} دقيقة — استمتع بصفقة.</p>}
        {welcome?.via === 'code' && welcome.expiresAt && <p className="gt-note">🔑 دخولك شغال لحد الساعة {cairoClock(welcome.expiresAt)}.</p>}
      </div></Shell>
    );
  }
  const coolingDown = cooldownUntil != null && nowTick < cooldownUntil;
  return (
    <Shell>
      <div className="gt-card">
        {logo}
        <span className="gt-badge">دعوة مؤقتة · INVITE ONLY</span>
        <h1>صفقة بالدعوة بس</h1>
        <p>الموقع مقفول مؤقتًا. ادخل بكود دعوة، أو أقنع حارس البوابة إنك تستاهل.</p>
        <div className="gt-tabs" role="tablist" aria-label="طريقة الدخول">
          <button type="button" role="tab" aria-selected={tab === 'code'} aria-controls="gt-panel-code" id="gt-tab-code" className={tab === 'code' ? 'on' : ''} onClick={() => setTab('code')}>🔑 معايا كود</button>
          <button type="button" role="tab" aria-selected={tab === 'guard'} aria-controls="gt-panel-guard" id="gt-tab-guard" className={tab === 'guard' ? 'on' : ''} onClick={() => setTab('guard')}>🛡️ أقنع الحارس</button>
        </div>
        {tab === 'code' && (
          <div className="gt-panel" role="tabpanel" id="gt-panel-code" aria-labelledby="gt-tab-code">
            <p className="gt-hint">اكتب الكود اللي معاك — بيشتغل لحد ما ينتهي أو يتلغي.</p>
            <input className="gt-in code" dir="ltr" placeholder="SAFQA-XXXX-XXXX-XXXX" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void verify(code)} />
            <div className="gt-err" role="alert">{codeErr}</div>
            <button className="gt-btn gold" disabled={codeBusy || code.trim().length < 8} onClick={() => void verify(code)}>{codeBusy ? '...' : 'افتح البوابة'}</button>
          </div>
        )}
        {tab === 'guard' && (
          <div className="gt-panel" role="tabpanel" id="gt-panel-guard" aria-labelledby="gt-tab-guard">
            <p className="gt-hint">احكِ للحارس ليه عايز تدخل — لو اقتنع، يفتح لك البوابة.</p>
            <div className="gt-bar">
              {gkLegacy ? (
                <><span className="gt-dots" aria-label="اقتناع الحارس">{[0, 1].map((i) => <i key={i} className={i < prog ? 'on' : ''} />)}</span><span>{left == null ? '8 رسايل في اليوم' : `باقي ${left} رسايل النهارده`}</span></>
              ) : (
                <><span className="gt-dots" aria-label="المحاولات">{[0, 1, 2].map((i) => <i key={i} className={i < 3 - attemptsLeft ? 'on' : ''} />)}</span><span aria-live="polite">{coolingDown ? `تقدر تحاول تاني الساعة ${cairoClock(cooldownUntil!)}` : `عندك ${attemptsLeft} من 3 محاولات في النوبة دي`}</span></>
              )}
            </div>
            <div className="gt-chat">{msgs.map((m, i) => <div key={i} className={`gt-m ${m.role === 'user' ? 'me' : 'bot'}`}>{m.content}</div>)}<div ref={end} /></div>
            {got ? (<>
              <div className="gt-code" dir="ltr">{got}</div>
              <button className="gt-btn gold" disabled={guardBusy} onClick={() => void redeem(got)}>✨ افتح البوابة</button>
            </>) : coolingDown ? (
              <div className="gt-err" role="alert">خلّصت محاولاتك — تقدر تحاول تاني الساعة {cairoClock(cooldownUntil!)}، أو ادخل بالكود 🔑</div>
            ) : left === 0 ? (
              <div className="gt-err">خلّصت محاولات النهارده. جرّب بكرة 🌙</div>
            ) : (
              <div className="gt-row">
                <input className="gt-in" maxLength={400} placeholder="اكتب للحارس..." value={text} disabled={guardBusy} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void sendGuard()} />
                <button className="gt-btn gold" disabled={guardBusy || !text.trim()} onClick={() => void sendGuard()}>{guardBusy ? '…' : 'ابعت'}</button>
              </div>
            )}
            <div className="gt-err" role="alert">{guardErr}</div>
            {coolingDown && <button className="gt-link" onClick={() => setTab('code')}>🔑 ادخل بالكود بدل ما تستنى</button>}
          </div>
        )}
      </div>
    </Shell>
  );
}
