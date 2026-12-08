// «عجلة الحارس» — golden wheel of fortune. The SERVER decides the prize
// (weighted random, 1 spin/day); the client only renders the angle the server
// returns and never decides a win. A tampered request gets `reverse: true` —
// the wheel spins backwards and the «win» melts before his eyes.
import { useState } from 'react';
import type { ExpelMode } from '../expel';
import type { DemonLine } from './Demon';
import { getFingerprint } from './fingerprint';
import { Confetti, postGame } from './shared';
import { playClick, playWheelSpin, playWinFanfare } from './sounds';
import { SoundToggle } from './SoundToggle';

export const WHEEL_LABELS = ['30 دقيقة', 'جرّب تاني', '30 دقيقة', 'هدية 🎁', 'جرّب تاني', 'يوم كامل', 'جرّب تاني', '30 دقيقة'];
const WHEEL_GRADIENT = 'conic-gradient(from -22.5deg, #d4af37 0deg 45deg, #1c1917 45deg 90deg, #b45309 90deg 135deg, #1c1917 135deg 180deg, #d4af37 180deg 225deg, #1c1917 225deg 270deg, #b45309 270deg 315deg, #1c1917 315deg 360deg)';

/** Target rotation (deg) that lands the pointer on segment i: 5 full spins + center.
 * Mirrors the server's angleForSegment — the server returns the segment index,
 * the client only renders the angle for it (never decides the prize). */
export function angleForSegment(i: number): number {
  return 5 * 360 + (360 - (i * 45 + 22.5)) % 360;
}

type WheelRes = {
  segment: number; prize: '30min' | '1day' | 'gift' | 'lose';
  line: string; token?: string; ttlMin?: number; code?: string;
  demon?: DemonLine; expel?: ExpelMode; reverse?: boolean; claimed?: string; granted?: boolean;
  // Guard v2: a win earns points; only 20 spends for a session (token).
  points?: number; balance?: number; target?: number;
};

export function Wheel({ onWin, onDemon, onExpel, onPoints }: {
  onWin: (token: string, ttlMin: number, expiresAt: number) => void;
  onDemon: (d: DemonLine) => void;
  onExpel: (mode: ExpelMode) => void;
  onPoints: (points: number, balance: number) => void;
}) {
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [res, setRes] = useState<WheelRes | null>(null);
  const [err, setErr] = useState('');

  const spin = async () => {
    if (spinning || res) return;
    playClick();
    setSpinning(true); setErr('');
    try {
      const r = await postGame<WheelRes>('/api/v6/access/wheel', { fp: getFingerprint() });
      if (r.expel === 'redirect' || r.expel === 'crash' || r.expel === 'nxdomain') { onExpel(r.expel); return; }
      playWheelSpin();
      // The server's segment lands the pointer; a tampered request spins
      // backwards (`reverse`) so the fake win melts in front of him — and the
      // demon is held until the result appears (celebration, then the reveal).
      const angle = angleForSegment(r.segment);
      setRotation(r.reverse ? -angle : angle);
      setTimeout(() => {
        setRes(r);
        if (typeof r.points === 'number' && typeof r.balance === 'number') onPoints(r.points, r.balance);
        if (r.demon) onDemon(r.demon);
        if (r.prize !== 'lose') playWinFanfare();
      }, 4300);
    } catch (e) {
      setErr((e as Error).message);
      setSpinning(false);
    }
  };

  return (
    <div className="gm-game">
      <div className="gm-game-title-row"><p className="gm-game-title">🎡 عجلة الحارس</p><SoundToggle /></div>
      <p className="gm-game-sub">لفّة واحدة في اليوم — الفوز بـ7 نقاط، والحارس هو اللي بيقرر.</p>
      <div className="gm-wheel-wrap">
        <div className="gm-wheel-pointer" aria-hidden="true">▼</div>
        <div className="gm-wheel" style={{ background: WHEEL_GRADIENT, transform: `rotate(${rotation}deg)` }} aria-hidden="true">
          {WHEEL_LABELS.map((l, i) => (
            <span key={i} className="gm-wheel-label" style={{ transform: `rotate(${i * 45 + 22.5}deg) translateY(-88px)` }}>{l}</span>
          ))}
        </div>
        <div className="gm-wheel-hub">🛡️</div>
      </div>
      {!res && (
        <button type="button" className="gt-btn gold gm-spin" disabled={spinning} onClick={() => void spin()}>
          {spinning ? 'العجلة بتدور…' : '🎡 دوّر العجلة'}
        </button>
      )}
      {err && <div className="gt-err" role="alert">{err}</div>}
      {res && (
        <div className="gm-result">
          {res.prize !== 'lose' && <Confetti />}
          <p className="gm-result-line">{res.line}</p>
          {res.prize === '30min' && res.token && (
            <><p className="gm-result-prize">🎉 كسبت دخول 30 دقيقة!</p>
            <button type="button" className="gt-btn gold" onClick={() => onWin(res.token!, res.ttlMin ?? 30, Date.now() + (res.ttlMin ?? 30) * 60_000)}>✨ افتح البوابة</button></>
          )}
          {res.prize === '30min' && !res.token && typeof res.points === 'number' && (
            <p className="gm-result-prize">🎉 +{res.points} نقاط — رصيدك {res.balance ?? 0}/20</p>
          )}
          {res.prize === '1day' && res.token && (
            <><p className="gm-result-prize">🎉🎉 كسبت دخول يوم كامل!</p>
            <button type="button" className="gt-btn gold" onClick={() => onWin(res.token!, res.ttlMin ?? 1440, Date.now() + (res.ttlMin ?? 1440) * 60_000)}>✨ افتح البوابة</button></>
          )}
          {res.prize === '1day' && !res.token && typeof res.points === 'number' && (
            <p className="gm-result-prize">🎉🎉 +{res.points} نقاط — رصيدك {res.balance ?? 0}/20</p>
          )}
          {res.prize === 'gift' && res.code && (
            <><p className="gm-result-prize">🎁 كسبت كود هدية لصاحبك!</p>
            <div className="gt-code" dir="ltr">{res.code}</div>
            <p className="gm-note">الكود ده يشتغل مرة واحدة ليوم واحد — ابعته لصاحبك.</p>
            <button type="button" className="gt-btn" onClick={() => { try { void navigator.clipboard.writeText(res.code!); } catch { /* ignore */ } }}>📋 انسخ الكود</button></>
          )}
          {res.prize === 'lose' && <p className="gm-note">جرّب تاني بكرة 🌙</p>}
        </div>
      )}
    </div>
  );
}
