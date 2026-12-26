// «لغز الحارس» — daily riddle (Cairo date). The riddle appears letter by
// letter; the answer is checked server-side (Arabic normalization + accepted
// alternatives), 3 attempts/day. A correct answer wins 30 minutes.
import { useEffect, useRef, useState } from 'react';
import type { ExpelMode, Restriction } from '../expel';
import type { DemonLine } from './Demon';
import { getFingerprint } from './fingerprint';
import { Confetti, getGame, postGame } from './shared';
import { playClick, playWinFanfare } from './sounds';
import { SoundToggle } from './SoundToggle';

type RiddleIssue = { id: string; q: string; day: string; attemptsLeft: number; done?: boolean; points?: number; target?: number };
type RiddleRes = { correct: boolean; attemptsLeft: number; line: string; token?: string; ttlMin?: number; demon?: DemonLine; expel?: ExpelMode; restriction?: Restriction; done?: boolean; blocked?: boolean; points?: number; balance?: number; target?: number; alreadyWon?: boolean };

export function Riddle({ onWin, onDemon, onExpel, onPoints }: {
  onWin: (token: string, ttlMin: number, expiresAt: number) => void;
  onDemon: (d: DemonLine) => void;
  onExpel: (mode: ExpelMode, r?: Restriction) => void;
  onPoints: (points: number, balance: number) => void;
}) {
  const [issue, setIssue] = useState<RiddleIssue | null>(null);
  const [shown, setShown] = useState('');
  const [answer, setAnswer] = useState('');
  const [res, setRes] = useState<RiddleRes | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [loadErr, setLoadErr] = useState('');
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    let live = true;
    getGame<RiddleIssue>(`/api/v6/access/riddle?fp=${encodeURIComponent(getFingerprint())}`)
      .then((r) => { if (live) setIssue(r); })
      .catch((e) => { if (live) setLoadErr((e as Error).message); });
    return () => { live = false; };
  }, []);

  // Typewriter reveal: the riddle appears letter by letter.
  useEffect(() => {
    if (!issue) return;
    setShown('');
    let i = 0;
    timer.current = window.setInterval(() => {
      i += 1;
      setShown(issue.q.slice(0, i));
      if (i >= issue.q.length) window.clearInterval(timer.current);
    }, 28);
    return () => window.clearInterval(timer.current);
  }, [issue]);

  const submit = async () => {
    const a = answer.trim();
    if (!a || busy || !issue) return;
    playClick();
    setBusy(true); setErr('');
    try {
      const r = await postGame<RiddleRes>('/api/v6/access/riddle', { fp: getFingerprint(), id: issue.id, answer: a });
      if (r.expel === 'restricted') { onExpel(r.expel, r.restriction); return; }
      if (r.demon) onDemon(r.demon);
      if (typeof r.points === 'number' && typeof r.balance === 'number') onPoints(r.points, r.balance);
      setRes(r);
      if (r.correct) playWinFanfare();
      if (!r.correct) setAnswer('');
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  if (loadErr) return <div className="gm-game"><p className="gt-err" role="alert">{loadErr}</p></div>;
  if (!issue) return <div className="gm-game"><p className="gm-game-sub">الحارس بيجهّز لغز النهارده…</p></div>;

  return (
    <div className="gm-game">
      <div className="gm-game-title-row"><p className="gm-game-title">🧩 لغز الحارس</p><SoundToggle /></div>
      <p className="gm-game-sub">لغز جديد كل يوم — 3 محاولات، والحل الصح يكسبك 7 نقاط.</p>
      <p className="gm-riddle" aria-live="polite">{shown}<span className="gm-caret" aria-hidden="true">▌</span></p>
      {res?.correct && res.token ? (
        <div className="gm-result">
          <Confetti />
          <p className="gm-result-line">{res.line}</p>
          <p className="gm-result-prize">🎉 صح! كسبت دخول 30 دقيقة!</p>
          <button type="button" className="gt-btn gold" onClick={() => onWin(res.token!, res.ttlMin ?? 30, Date.now() + (res.ttlMin ?? 30) * 60_000)}>✨ افتح البوابة</button>
        </div>
      ) : res?.correct && typeof res.points === 'number' ? (
        <div className="gm-result">
          <Confetti />
          <p className="gm-result-line">{res.line}</p>
          <p className="gm-result-prize">🎉 صح! +{res.points} نقاط — رصيدك {res.balance ?? 0}/20</p>
        </div>
      ) : (
        <>
          {res && <p className="gm-result-line">{res.line}</p>}
          {(res?.attemptsLeft ?? issue.attemptsLeft) > 0 ? (
            <div className="gt-row">
              <input className="gt-in" maxLength={80} placeholder="إجابتك…" value={answer} disabled={busy} onChange={(e) => setAnswer(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void submit()} />
              <button type="button" className="gt-btn gold" disabled={busy || !answer.trim()} onClick={() => void submit()}>{busy ? '…' : 'حلّها'}</button>
            </div>
          ) : (
            <p className="gm-note">خلّصت محاولاتك النهارده — جرّب بكرة 🌙</p>
          )}
          <p className="gm-note">باقي {(res?.attemptsLeft ?? issue.attemptsLeft)} محاولات النهارده</p>
        </>
      )}
      {err && <div className="gt-err" role="alert">{err}</div>}
    </div>
  );
}
