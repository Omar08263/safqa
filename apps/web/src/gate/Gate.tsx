// «بوابة صفقة» — premium gate: two tabs (code / convince the guard).
// Server decides via /api/gate/status; only the owner/admin login, the Hub and the kill switch skip it. Access is temporary only.
// switch (KV gate_enabled) always let you through. If the API is unreachable we fail OPEN so the site never breaks.
// New paths: POST /api/v6/access/verify (temporary codes) + POST /api/v6/access/gatekeeper (AI guard, 30-min session).
// Legacy /api/gate/redeem + /api/gate/chat stay as fallbacks only (old codes / old guard).
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { EDGE_URL } from '../lib/auth-tokens';
import './gate.css';
import './games/games.css';
import { clearTempSession, formatHMS, isExpiringSoon, readTempSession, writeTempSession } from './session';
import { appealUrl, onRestriction, type ExpelMode, type Restriction } from './expel';
import { turnstileToken } from '../lib/turnstile';
import { DemonOverlay, type DemonLine } from './games/Demon';
import { RestrictedPage } from './games/Expel';
import { GamesPanel } from './games/GamesPanel';
import { getFingerprint, detectPrivateMode } from './games/fingerprint';
import { playClick, playCountdownTick, playGrant } from './games/sounds';
import { SoundToggle } from './games/SoundToggle';
import { inviteFromUrl, tryFastPass } from './v3';
import { WaitlistBox } from './Waitlist';

// Captured before installEdgeBridge() wraps window.fetch, so gate calls always go straight to the Worker.
const rawFetch: typeof fetch = window.fetch.bind(window);
const TOKEN = 'safqa.gate.v1';
const SID_KEY = 'safqa.gk.sid';
const EXEMPT_PATH = /^\/(auth\/|admin|privacy|terms)/;
const BOT = /bot|crawl|spider|slurp|facebookexternalhit|whatsapp|telegram|preview|lighthouse/i;
type Step = 'check' | 'locked' | 'welcome' | 'open' | 'expired';
type Tab = 'code' | 'guard' | 'games';
const PATH_AR: Record<Tab, string> = { code: 'الكود', guard: 'إقناع الحارس', games: 'ألعاب الحارس' };
type Msg = { role: 'user' | 'assistant'; content: string };
type Welcome = { via: 'code' | 'guard' | 'game' | 'fast' | 'invite'; ttlMin: number | null; expiresAt: number | null };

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
/** «الساعة 4:30 م» today, or «بكرة …» / a date for multi-day passes (Cairo time). */
const endsLabel = (ms: number) => {
  const day = (t: number) => new Date(t + 2 * 3600_000).toISOString().slice(0, 10);
  const d = day(ms), today = day(Date.now()), tomorrow = day(Date.now() + 86400_000);
  const clock = cairoClock(ms);
  if (d === today) return `الساعة ${clock} النهارده`;
  if (d === tomorrow) return `بكرة الساعة ${clock}`;
  const [, m, dd] = d.split('-');
  return `${Number(dd)}/${Number(m)} الساعة ${clock}`;
};
const cairoClock = (ms: number) => {
  try {
    const d = new Date(ms + 2 * 3600_000);
    const h = d.getUTCHours();
    const hh = h % 12 === 0 ? 12 : h % 12;
    return `${hh}:${String(d.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'ص' : 'م'}`;
  } catch { return ''; }
};

function Shell({ children, cls = '', overlay }: { children: ReactNode; cls?: string; overlay?: ReactNode }) {
  return (
    <div className={`gt ${cls}`} role="dialog" aria-modal="true" aria-label="بوابة صفقة">
      <div className="gt-glow" />
      <div className="gt-aurora" aria-hidden="true" />
      {PARTS.map((p, i) => <span key={i} className="gt-p" style={{ '--x': p.x, '--s': p.s, '--d': p.d, '--w': p.w, '--dx': p.dx } as React.CSSProperties} />)}
      {children}
      {overlay}
    </div>
  );
}

const TIMER_HIDDEN_KEY = 'safqa.timer.hidden';

function SessionTimer({ exp, now }: { exp: number; now: number }) {
  const [hidden, setHidden] = useState(() => {
    try { return sessionStorage.getItem(TIMER_HIDDEN_KEY) === '1'; } catch { return false; }
  });
  const left = exp - now;
  const leftSec = Math.ceil(left / 1000);
  const lastTickRef = useRef(0);
  // Countdown ticking in the last 10 seconds (one tick per second).
  useEffect(() => {
    if (leftSec <= 10 && leftSec > 0 && lastTickRef.current !== leftSec) {
      lastTickRef.current = leftSec;
      playCountdownTick();
    }
  }, [leftSec]);
  if (left <= 0) return null;
  if (hidden) {
    // Hidden for this tab session only: a small clock stays to bring it back.
    return (
      <button type="button" className="gt-timer-mini" aria-label="إظهار الوقت المتبقي من الدعوة" title="إظهار الوقت المتبقي" onClick={() => { try { sessionStorage.removeItem(TIMER_HIDDEN_KEY); } catch { /* ignore */ } setHidden(false); }}>⏳</button>
    );
  }
  return (
    <div className={`gt-timer${isExpiringSoon(left) ? ' soon' : ''}`} role="timer" aria-label="الوقت المتبقي من الدعوة">
      <span className="gt-timer-dot" aria-hidden="true" />⏳ باقي من دعوتك <bdi className="gt-timer-num" dir="ltr">{formatHMS(left)}</bdi>
      <button type="button" className="gt-timer-x" aria-label="إخفاء العدّاد" title="إخفاء العدّاد" onClick={() => { try { sessionStorage.setItem(TIMER_HIDDEN_KEY, '1'); } catch { /* ignore */ } setHidden(true); }}>✕</button>
    </div>
  );
}

const CHK_LINE = {
  session: 'بنراجع جلستك على السيرفر…',
  turnstile: 'تحقق Cloudflare Turnstile شغّال…',
  server: 'السيرفر بيتأكد من التحقق والحدود وبصمة الجهاز…',
  error: 'مقدرناش نكمّل التحقق من الزيارة دلوقتي — مش هندخلك من غير تحقق.',
} as const;
const FAIL_WHY: Record<string, string> = {
  ts_invalid: 'تحقق Cloudflare ما نجحش، فالدخول السريع اتقفل. ادخل بكود دعوة أو جرّب تاني بعد شوية.',
  ts_missing: 'تحقق Cloudflare ما اكتملش على جهازك (ممكن مانع إعلانات)، فالدخول السريع اتقفل.',
  ts_error: 'خدمة تحقق Cloudflare مش متاحة دلوقتي، فالدخول السريع اتقفل مؤقتًا.',
  rate: 'محاولات كتير النهارده من نفس الشبكة — الدخول السريع اتقفل لحد بكرة.',
  integrity: 'الطلب ما عدّاش فحص السلامة، فالدخول السريع اتقفل.',
  challenge: 'الزيارة محتاجة تحقق إضافي — ادخل بكود دعوة أو كمّل مع الحارس.',
  network: 'مقدرناش نوصل لسيرفر التحقق — جرّب تاني.',
};
export function Gate({ children }: { children: ReactNode }) {
  const skip = BOT.test(navigator.userAgent) || EXEMPT_PATH.test(location.pathname);
  const cached = !!localStorage.getItem(TOKEN) || !!localStorage.getItem('safqa.access');
  const [step, setStep] = useState<Step>(skip || cached ? 'open' : 'check');
  const [tab, setTab] = useState<Tab>('code');
  // Guard v2: one chosen path per identity (server-enforced), 0–20 points.
  const [path, setPath] = useState<Tab | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [pathNote, setPathNote] = useState('');
  const [lastGain, setLastGain] = useState('');
  const [privateMode, setPrivateMode] = useState(false);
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
  const [nowTick, setNowTick] = useState(Date.now());
  // Temporary session countdown (invite code / guard only — never owner or
  // legacy tokens, which carry no expiresAt). Restored from storage on boot.
  const [tempExp, setTempExp] = useState<number | null>(() => readTempSession()?.exp ?? null);
  // Entry games + demon + full expulsion (branch feat/entry-games).
  const [demon, setDemon] = useState<DemonLine | null>(null);
  const [possessed, setPossessed] = useState(false);
  // Honest restriction (level 2+): one clear page with reason + end + appeal.
  const [restricted, setRestricted] = useState<Restriction | null | false>(false);
  const [flagged, setFlagged] = useState(false);
  const demonOverlay = demon ? <DemonOverlay demon={demon} onClose={() => setDemon(null)} /> : undefined;
  const handleExpelMode = (mode: ExpelMode, r?: Restriction | null) => {
    if (mode === 'restricted') setRestricted(r ?? null);
    // 'limited' (level 1): games + guard reply with a plain «paused» line.
  };
  useEffect(() => onRestriction((r) => setRestricted(r)), []);
  const gameWin = (token: string, ttlMin: number, expiresAt: number) => {
    playGrant();
    localStorage.setItem(TOKEN, token);
    writeTempSession({ exp: expiresAt, via: 'guard' });
    setTempExp(expiresAt);
    setProg(0); // the grant spent the 20-point balance
    openWith({ via: 'game', ttlMin, expiresAt });
  };
  // Guard v2: pick exactly one of the 3 paths. The server enforces the lock;
  // a refused choice means an earlier path is still locked — honor its answer.
  const choosePath = async (p: Tab) => {
    try {
      const r = await call<{ ok: boolean; path?: Tab; code?: string; switched?: boolean; switchUsed?: boolean; switchAt?: number }>('/api/v6/access/path', { fp: getFingerprint(), path: p });
      if (r.ok && r.path) {
        setPath(r.path); setTab(r.path); setChoosing(false); setLastGain('');
        setPathNote(r.switched ? 'غيّرت طريقك ✅ — نقاطك محفوظة. التغيير الجاي متاح بكرة.' : '');
        return;
      }
      if (r.code === 'path_locked' && r.path) {
        setPath(r.path); setTab(r.path); setChoosing(false);
        if (r.switchUsed) setPathNote('استخدمت تغيير الطريق النهارده — تقدر تغيّره تاني بعد نص الليل (بتوقيت القاهرة). ولو معاك كود دعوة، تبويب الكود مفتوح دايمًا.');
      }
    } catch { /* network blip — the choose screen stays */ }
  };
  const expireSession = () => {
    try { localStorage.removeItem(TOKEN); } catch { /* ignore */ }
    clearTempSession();
    setTempExp(null);
    setStep('expired');
  };
  // Legacy guard fallback (only if the new gatekeeper endpoint is unreachable)
  const [left, setLeft] = useState<number | null>(null);
  const [prog, setProg] = useState(0);
  const [got, setGot] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const sidRef = useRef<string>('');
  // Real visit check: the line only advances when the previous server step actually finished.
  const [chk, setChk] = useState<{ s: 'session' | 'turnstile' | 'server' | 'error'; why?: string }>({ s: 'session' });
  const chkT0 = useRef(typeof performance !== 'undefined' ? performance.now() : 0);
  const chkDone = (result: string) => { try { const ms = Math.round(performance.now() - chkT0.current); (window as unknown as { __safqaGateCheck?: unknown }).__safqaGateCheck = { ms, result }; console.info(`[gate] visit check ${result} in ${ms} ms`); } catch { /* noop */ } };

  useEffect(() => {
    if (skip) return;
    let live = true;
    const token = localStorage.getItem(TOKEN) ?? '';
    call<{ enabled: boolean; unlocked: boolean; endsAt?: number; expel?: ExpelMode; restriction?: Restriction; identity?: { points: number; path: Tab | null; msgsLeft: number } }>('/api/gate/status', { token, fp: getFingerprint() }, true)
      .then((r) => {
        if (!live) return;
        if (r.expel) handleExpelMode(r.expel, r.restriction);
        if (r.unlocked) {
          const meta = readTempSession();
          if (meta && meta.exp <= Date.now()) { expireSession(); return; }
          // Temporary only: the server's end time wins (owner session length / «اقفل كل الجلسات»).
          const ends = r.endsAt && (!meta || r.endsAt < meta.exp) ? r.endsAt : meta?.exp;
          if (ends) { writeTempSession({ exp: ends, via: meta?.via ?? 'code' }); setTempExp(ends); }
          setStep('open');
        } else {
          localStorage.removeItem(TOKEN);
          clearTempSession();
          setTempExp(null);
          const lock = () => {
          if (!live) return;
          setStep('locked');
          // Guard v2: seed the 0–20 bar + the chosen path from the server-side
          // union identity (the same device/IP keeps its points everywhere).
          if (r.identity) {
            setProg(r.identity.points);
            setLeft(r.identity.msgsLeft);
            if (r.identity.path) { setPath(r.identity.path); setTab(r.identity.path); }
            else setChoosing(true);
          }
          // «دفتر الحارس»: a returning exploiter is greeted by number (demon for
          // the heavily punished, guard line otherwise) — never for innocents.
          void call<{ flagged: boolean; line?: string; demon?: DemonLine; expel?: ExpelMode; restriction?: Restriction; points?: number; path?: Tab }>('/api/v6/access/notebook', { fp: getFingerprint() })
            .then((n) => {
              if (!live) return;
              if (n.expel) handleExpelMode(n.expel, n.restriction);
              if (typeof n.points === 'number') setProg(n.points);
              if (n.path) { setPath(n.path); setTab(n.path); }
              if (n.flagged) {
                setFlagged(true);
                if (n.line) setMsgs([{ role: 'assistant', content: n.line }]);
                if (n.demon) setDemon(n.demon);
              }
            })
            .catch(() => { /* notebook down — the gate still works */ });
          };
          void v3Boot(lock, r.expel === 'restricted');
        }
      })
      .catch(() => { if (live) { setChk({ s: 'error' }); chkDone('error'); } }); // API down → no silent pass: clear message + retry
    // Private mode is a taunt only — the guard never enforces on it.
    void detectPrivateMode().then((p) => { if (live) setPrivateMode(p); }).catch(() => undefined);
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs]);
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
        const r = await call<{ unlocked: boolean; expel?: ExpelMode; restriction?: Restriction }>('/api/gate/status', { token, fp: getFingerprint() }, true);
        if (r.expel) handleExpelMode(r.expel, r.restriction);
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
    setTimeout(() => setStep('open'), w.via === 'fast' ? 3200 : 5200);
  };
  // Gate v3: an invite link opens straight away; otherwise a low-risk visitor gets a quick temporary pass,
  // and only risky traffic sees the code / guard / games challenge. Any failure → the normal gate.
  const v3Boot = async (lock: () => void, restrictedNow: boolean) => {
    const inv = inviteFromUrl();
    // Invite link: verify behind the calm check screen; only a bad/expired link falls back to the code tab with the error.
    if (inv) { setCode(inv); if (!(await verify(inv, true))) { lock(); setChoosing(false); setTab('code'); } return; }
    if (restrictedNow) { lock(); return; }
    const f = await tryFastPass(getFingerprint(), (s) => setChk({ s }));
    chkDone(f.ok ? 'pass' : `fail:${f.reason ?? '?'}`);
    if (!f.ok && f.reason) setChk({ s: 'session', why: f.reason });
    if (f.ok && f.token && f.expiresAt) {
      localStorage.setItem(TOKEN, f.token);
      writeTempSession({ exp: f.expiresAt, via: 'code' });
      setTempExp(f.expiresAt);
      openWith({ via: 'fast', ttlMin: f.ttlMin ?? null, expiresAt: f.expiresAt });
      return;
    }
    lock();
  };
  const redeem = async (c: string): Promise<boolean> => {
    setCodeBusy(true); setCodeErr('');
    try {
      const r = await call<{ token: string }>('/api/gate/redeem', { code: c });
      localStorage.setItem(TOKEN, r.token);
      openWith({ via: 'code', ttlMin: null, expiresAt: null });
      return true;
    } catch (e) { setCodeErr((e as Error).message); return false; } finally { setCodeBusy(false); }
  };
  const verify = async (c: string, viaInvite = false): Promise<boolean> => {
    setCodeBusy(true); setCodeErr('');
    try {
      const r = await call<{ token: string; expiresAt?: number; ttlMin?: number; expel?: ExpelMode; restriction?: Restriction }>('/api/v6/access/verify', { code: c, fp: getFingerprint() });
      if (r.expel === 'restricted') { handleExpelMode(r.expel, r.restriction); return false; }
      playGrant();
      localStorage.setItem(TOKEN, r.token);
      if (r.expiresAt) { writeTempSession({ exp: r.expiresAt, via: 'code' }); setTempExp(r.expiresAt); }
      openWith({ via: viaInvite ? 'invite' : 'code', ttlMin: r.ttlMin ?? null, expiresAt: r.expiresAt ?? null });
      return true;
    } catch (e) {
      // Locked to another path: a VALID code always works, so this one is wrong.
      if ((e as Error).message.includes('مقفول')) { setCodeErr('الكود ده مش صحيح أو انتهى — اتأكد منه وجرّب تاني.'); return false; }
      // Legacy fallback: codes minted by the old gate (D1/KV) are not in Turso.
      try { return await redeem(c); } catch { setCodeErr((e as Error).message); return false; }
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
      const r = await call<{ reply: string; left?: number; progress?: number; need?: number; capped?: boolean; busy?: boolean; granted?: boolean; token?: string; ttlMin?: number; disabled?: boolean; expel?: ExpelMode; restriction?: Restriction; possessed?: boolean; demon?: DemonLine; code?: string; points?: number }>('/api/v6/access/gatekeeper', { messages: next.slice(-8), sid: sidRef.current, fp: getFingerprint(), cf: await turnstileToken('gate') }, false, 120_000);
      if (r.expel === 'restricted') { handleExpelMode(r.expel, r.restriction); return; }
      if (r.disabled) { setStep('open'); return; }
      // Guard v2: the server refused the path (never chosen / locked to another
      // one) — back to the choose screen, never a dead chat.
      if (r.code === 'path_required' || r.code === 'path_locked') { setPath(null); setChoosing(true); return; }
      setMsgs([...next, { role: 'assistant', content: r.reply }]);
      if (r.possessed) setPossessed(true);
      if (r.demon) setDemon(r.demon);
      if (typeof r.left === 'number') setLeft(r.left);
      if (typeof r.progress === 'number') setProg(r.progress);
      if (typeof r.points === 'number' && r.points > 0) setLastGain(`+${r.points} نقاط — رصيدك ${r.progress ?? prog}/20`);
      if (r.granted && r.token) {
        playGrant();
        localStorage.setItem(TOKEN, r.token);
        const exp = Date.now() + (r.ttlMin ?? 30) * 60_000;
        writeTempSession({ exp, via: 'guard' });
        setTempExp(exp);
        setProg(0); // the grant spent the 20-point balance
        setTimeout(() => openWith({ via: 'guard', ttlMin: r.ttlMin ?? 30, expiresAt: exp }), 900);
      }
    } catch (e) {
      // Fallback: old gate chat (same messages, old daily cap + 2-win code mint).
      try {
        const r2 = await call<{ reply: string; left?: number; progress?: number; code?: string; capped?: boolean; disabled?: boolean }>('/api/gate/chat', { messages: next.slice(-8) }, false, 120_000);
        if (r2.disabled) { setStep('open'); return; }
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

  // Honest restriction: a clear Arabic page replaces the site for a level-2+
  // flagged visitor — general reason, end time, appeal. Nothing fake.
  if (restricted !== false && !skip) {
    return <RestrictedPage fp={getFingerprint()} restriction={restricted} />;
  }
  if (step === 'open') {
    return (
      <>
        {tempExp != null && <SessionTimer exp={tempExp} now={nowTick} />}
        {children}
        {demonOverlay}
      </>
    );
  }
  if (step === 'check') return <div className="gt" aria-busy="true"><div className="gt-glow" style={{ top: '50%' }} /><div className="sf-brand"><img src="/brand/safqa-mark-512.webp" alt="" width={104} height={104} /><p className="n">صفقة</p><p className="t">ذكاء الأسعار في مصر</p><p className="s" role="status">{CHK_LINE[chk.s]}</p>{chk.s === 'error' && <button type="button" className="gt-btn gold" style={{ marginTop: 12 }} onClick={() => location.reload()}>جرّب تاني</button>}</div></div>;
  const logo = <img className="gt-logo" src="/brand/safqa-mark-512.webp" alt="صفقة" width={104} height={104} />;
  if (step === 'expired') {
    return (
      <Shell cls="gt-wel" overlay={demonOverlay}><div className="gt-card">
        <img className="gt-logo big" src="/brand/safqa-mark-512.webp" alt="" />
        <span className="gt-badge">انتهت الدعوة ✦</span>
        <h1>انتهت مدة الدعوة</h1>
        <p>خلص وقت دعوتك المؤقتة — الموقع اتقفل تاني لحد ما تدخل بدعوة جديدة.</p>
        <button className="gt-btn gold" onClick={() => { setTab(path ?? 'code'); setStep('locked'); }}>🔑 ارجع للبوابة</button>
      </div></Shell>
    );
  }
  if (step === 'welcome') {
    return (
      <Shell cls="gt-wel" overlay={demonOverlay}><div className="gt-card">
        <img className="gt-logo big" src="/brand/safqa-mark-512.webp" alt="" />
        <span className="gt-badge">أهلاً بيك ✦</span>
        <h1>اتفتحت لك البوابة</h1>
        <p>دخلت نادي صفقة. أحسن عروض الإلكترونيات في مصر مستنياك.</p>
        {welcome?.via === 'guard' && <p className="gt-note">🛡️ دخولك شغال {welcome.ttlMin ?? 30} دقيقة — استمتع بصفقة.</p>}
        {welcome?.via === 'game' && <p className="gt-note">🎮 دخولك شغال {welcome.ttlMin ?? 30} دقيقة — كسبتها من لعبة الحارس.</p>}
        {welcome?.via === 'code' && welcome.expiresAt && <p className="gt-note">🔑 دخولك شغال لحد الساعة {cairoClock(welcome.expiresAt)}.</p>}
        {welcome?.via === 'invite' && welcome.expiresAt && <p className="gt-note">💌 دخلت بدعوة — دخولك شغال لحد {endsLabel(welcome.expiresAt)}.</p>}
        {welcome?.via === 'fast' && welcome.expiresAt && <p className="gt-note">⚡ اتأكدنا إنك زائر حقيقي ودخلت على طول — دخولك شغال لحد {endsLabel(welcome.expiresAt)}.</p>}
        <p className="gt-privacy">الدخول مؤقت للجميع: لما الوقت يخلص هتعدّي البوابة تاني.</p>
        <button type="button" className="gt-btn gold" onClick={() => setStep('open')}>ادخل دلوقتي</button>
      </div></Shell>
    );
  }
  return (
    <Shell cls={possessed ? 'gt-possessed' : ''} overlay={demonOverlay}>
      <div className="gt-card">
        {logo}
        <span className="gt-badge">دعوة مؤقتة · INVITE ONLY</span>
        <h1>صفقة بالدعوة بس</h1>
        <div className="gm-sound-row"><SoundToggle /></div>
        <p>الموقع مقفول مؤقتًا. ادخل بكود دعوة، أو أقنع حارس البوابة إنك تستاهل.</p>
        {chk.why && FAIL_WHY[chk.why] && <p className="gt-note" role="alert">🛡️ {FAIL_WHY[chk.why]}</p>}
        {privateMode && <p className="gt-note">👀 تصفح مخفي؟ الحارس شايفك برضه — نقاطك محفوظة ومش هتتصفّر.</p>}
        {choosing ? (
          <div className="gt-choose" role="group" aria-label="اختر طريقك">
            <p className="gt-hint">اختار طريقك للدخول — تقدر تغيّره مرة في اليوم، ونقاطك بتفضل محفوظة.</p>
            {(['code', 'guard', 'games'] as Tab[]).map((p) => (
              <button key={p} type="button" className="gt-choose-card" onClick={() => void choosePath(p)}>
                <b>{p === 'code' ? '🔑 معايا كود' : p === 'guard' ? '🛡️ أقنع الحارس' : '🎮 ألعاب الحارس'}</b>
                <span>{p === 'code' ? 'كود دعوة من عمر — دخول فوري' : p === 'guard' ? 'اقنع الحارس بكلامك — كل رسالة مقنعة بتكسب نقاط' : 'العجلة واللغز وتحدي السعر — كل فوز بنقاط'}</span>
              </button>
            ))}
            <p className="gm-note">ممكن تغيّر رأيك بحرية خلال أول 5 دقايق، وبعدها مرة واحدة في اليوم. ولو معاك كود دعوة من عمر، الكود بيشتغل في أي وقت.</p>
          </div>
        ) : (<>
        <div className="gt-tabs" role="tablist" aria-label="طريقة الدخول">
          <button type="button" role="tab" aria-selected={tab === 'code'} aria-controls="gt-panel-code" id="gt-tab-code" className={tab === 'code' ? 'on' : ''} onClick={() => { playClick(); setTab('code'); }}>🔑 معايا كود</button>
          <button type="button" role="tab" aria-selected={tab === 'guard'} aria-controls="gt-panel-guard" id="gt-tab-guard" className={tab === 'guard' ? 'on' : ''} disabled={path !== null && path !== 'guard'} onClick={() => { playClick(); setTab('guard'); }}>🛡️ أقنع الحارس{path !== null && path !== 'guard' ? ' 🔒' : ''}</button>
          <button type="button" role="tab" aria-selected={tab === 'games'} aria-controls="gt-panel-games" id="gt-tab-games" className={tab === 'games' ? 'on' : ''} disabled={path !== null && path !== 'games'} onClick={() => { playClick(); setTab('games'); }}>🎮 ألعاب الحارس{path !== null && path !== 'games' ? ' 🔒' : ''}</button>
        </div>
        {path && (
          <p className="gt-note">
            اخترت طريق {PATH_AR[path]}.{' '}
            <button type="button" className="gt-link" onClick={() => { playClick(); setPathNote(''); setChoosing(true); }}>غيّر طريقك</button>
          </p>
        )}
        {pathNote && <p className="gt-note" role="status">{pathNote}</p>}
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
            <p className="gt-hint">احكِ للحارس ليه عايز تدخل — كل رسالة مقنعة بتكسب نقاط (7→نقطة … 10→4)، و20 نقطة بتفتح البوابة.</p>
            <div className="gt-bar">
              <div className="gt-progress" role="progressbar" aria-valuenow={prog} aria-valuemin={0} aria-valuemax={20} aria-label="نقاط الحارس"><div className="gt-progress-fill" style={{ width: `${Math.min(100, (prog / 20) * 100)}%` }} /></div>
              <span>{prog} / 20 نقطة</span>
              <span>{left == null ? '8 رسايل في اليوم' : `باقي ${left} رسايل النهارده`}</span>
            </div>
            {lastGain && <p className="gt-gain" role="status">{lastGain}</p>}
            <div className="gt-chat">{msgs.map((m, i) => <div key={i} className={`gt-m ${m.role === 'user' ? 'me' : 'bot'}`}>{m.content}</div>)}<div ref={end} /></div>
            {got ? (<>
              <div className="gt-code" dir="ltr">{got}</div>
              <button className="gt-btn gold" disabled={guardBusy} onClick={() => void redeem(got)}>✨ افتح البوابة</button>
            </>) : left === 0 ? (
              <div className="gt-err">خلّصت محاولات النهارده. جرّب بكرة 🌙</div>
            ) : (
              <div className="gt-row">
                <input className="gt-in" maxLength={400} placeholder="اكتب للحارس..." value={text} disabled={guardBusy} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void sendGuard()} />
                <button className="gt-btn gold" disabled={guardBusy || !text.trim()} onClick={() => void sendGuard()}>{guardBusy ? '…' : 'ابعت'}</button>
              </div>
            )}
            <div className="gt-err" role="alert">{guardErr}</div>
          </div>
        )}
        {tab === 'games' && (
          <div className="gt-panel" role="tabpanel" id="gt-panel-games" aria-labelledby="gt-tab-games">
            <GamesPanel onWin={gameWin} onDemon={setDemon} onExpel={handleExpelMode} points={prog} onPoints={(p, b) => setProg(b)} />
          </div>
        )}
        </>)}
        <WaitlistBox onInvite={(c) => { setChoosing(false); setTab('code'); setCode(c); void verify(c, true); }} />
        <p className="gt-privacy">لحماية الموقع من البوتات بنستخدم تحقق Cloudflare Turnstile وبصمة جهاز مجهولة وعنوان IP مشفّر — مش بنبيعهم ولا بنستخدمهم لإعلانات. الدخول مؤقت للجميع. <a href="/privacy#gate-protection" target="_blank" rel="noreferrer">التفاصيل</a></p>
        {flagged && (
          <p className="gm-note" style={{ textAlign: 'center' }}>
            شايف إن ده غلط؟ <a href={appealUrl(getFingerprint())} target="_blank" rel="noreferrer">أنا مش روبوت — قدّم تظلم</a>
          </p>
        )}
      </div>
    </Shell>
  );
}
