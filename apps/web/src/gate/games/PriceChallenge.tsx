// «تحدّي الحارس» — a real live product from the Turso catalog (image + name +
// store). Guess the cheapest price within ±10%, or which store is cheaper —
// the server checks against the live price at guess time. 1 challenge/day;
// a win is 30 minutes.
import { useEffect, useState } from 'react';
import type { ExpelMode, Restriction } from '../expel';
import type { DemonLine } from './Demon';
import { getFingerprint } from './fingerprint';
import { Confetti, getGame, postGame } from './shared';
import { playClick, playWinFanfare } from './sounds';
import { SoundToggle } from './SoundToggle';

type Challenge = {
  challengeId: string; mode: 'price' | 'store';
  product: { id: string; title: string; image: string | null; stores: string[] };
  done?: boolean; line?: string;
};
type GuessRes = {
  correct: boolean; exact?: boolean; lowest?: number; cheapest?: string;
  line: string; token?: string; ttlMin?: number;
  demon?: DemonLine; expel?: ExpelMode; restriction?: Restriction; done?: boolean; blocked?: boolean;
  points?: number; balance?: number; target?: number;
};

const egp = (n: number) => `${Math.round(n).toLocaleString('en-US')} جنيه`;
const STORE_AR: Record<string, string> = { 'amazon-eg': 'أمازون', noon: 'نون' };

export function PriceChallenge({ onWin, onDemon, onExpel, onPoints }: {
  onWin: (token: string, ttlMin: number, expiresAt: number) => void;
  onDemon: (d: DemonLine) => void;
  onExpel: (mode: ExpelMode, r?: Restriction) => void;
  onPoints: (points: number, balance: number) => void;
}) {
  const [ch, setCh] = useState<Challenge | null>(null);
  const [guess, setGuess] = useState('');
  const [res, setRes] = useState<GuessRes | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [loadErr, setLoadErr] = useState('');

  useEffect(() => {
    let live = true;
    getGame<Challenge>(`/api/v6/access/price-challenge?fp=${encodeURIComponent(getFingerprint())}`)
      .then((r) => { if (live) setCh(r); })
      .catch((e) => { if (live) setLoadErr((e as Error).message); });
    return () => { live = false; };
  }, []);

  const submit = async (value: string | number) => {
    if (busy || !ch) return;
    playClick();
    setBusy(true); setErr('');
    try {
      // Server contract: guessPrice (price mode) / guessStore (store mode).
      const body = ch.mode === 'store'
        ? { fp: getFingerprint(), challengeId: ch.challengeId, guessStore: String(value) }
        : { fp: getFingerprint(), challengeId: ch.challengeId, guessPrice: Number(value) };
      const r = await postGame<GuessRes>('/api/v6/access/price-challenge', body);
      if (r.expel === 'restricted') { onExpel(r.expel, r.restriction); return; }
      if (r.demon) onDemon(r.demon);
      if (typeof r.points === 'number' && typeof r.balance === 'number') onPoints(r.points, r.balance);
      setRes(r);
      if (r.correct) playWinFanfare();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  if (loadErr) return <div className="gm-game"><p className="gt-err" role="alert">{loadErr}</p></div>;
  if (!ch) return <div className="gm-game"><p className="gm-game-sub">الحارس بيجيب منتج حي من الكتالوج…</p></div>;

  return (
    <div className="gm-game">
      <div className="gm-game-title-row"><p className="gm-game-title">💰 تحدّي الحارس</p><SoundToggle /></div>
      <p className="gm-game-sub">منتج حقيقي من الكتالوج — خمّن صح تكسب 6 نقاط. تحدٍّ واحد في اليوم.</p>
      <div className="gm-price-card">
        {ch.product.image && <img decoding="async" className="gm-price-img" src={ch.product.image} alt={ch.product.title} loading="lazy" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} />}
        <p className="gm-price-title">{ch.product.title}</p>
        <p className="gm-price-store">{(ch.product.stores ?? []).map((s) => STORE_AR[s] ?? s).join(' · ')}</p>
      </div>
      {ch.done && <p className="gm-note">{ch.line ?? 'خلصت تحدي السعر النهارده… جرّب بكرة 🌙'}</p>}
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
          {typeof res.lowest === 'number' && <p className="gm-note">أرخص سعر: {egp(res.lowest)}</p>}
          {res.cheapest && <p className="gm-note">الأرخص: {STORE_AR[res.cheapest] ?? res.cheapest}</p>}
        </div>
      ) : (
        <>
          {res && (
            <div className="gm-result">
              <p className="gm-result-line">{res.line}</p>
              {typeof res.lowest === 'number' && <p className="gm-note">أرخص سعر: {egp(res.lowest)}</p>}
              {res.cheapest && <p className="gm-note">الأرخص: {STORE_AR[res.cheapest] ?? res.cheapest}</p>}
              <p className="gm-note">جرّب تاني بكرة 🌙</p>
            </div>
          )}
          {!res && !ch.done && ch.mode === 'price' && (
            <div className="gt-row">
              <input className="gt-in" dir="ltr" inputMode="decimal" type="number" min={1} placeholder="أرخص سعر بالجنيه…" value={guess} disabled={busy} onChange={(e) => setGuess(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && guess.trim() && void submit(Number(guess))} />
              <button type="button" className="gt-btn gold" disabled={busy || !guess.trim()} onClick={() => void submit(Number(guess))}>{busy ? '…' : 'خمّن'}</button>
            </div>
          )}
          {!res && !ch.done && ch.mode === 'store' && (
            <div className="gm-store-row">
              {(ch.product.stores ?? ['amazon-eg', 'noon']).map((slug) => (
                <button key={slug} type="button" className="gt-btn gold" disabled={busy} onClick={() => void submit(slug)}>{STORE_AR[slug] ?? slug} الأرخص</button>
              ))}
            </div>
          )}
        </>
      )}
      {err && <div className="gt-err" role="alert">{err}</div>}
    </div>
  );
}
