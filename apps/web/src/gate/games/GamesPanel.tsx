// Games panel inside the gate card: the guard hosts all three games, and the
// public «caught exploiters this week» counter deters without naming anyone.
import { useEffect, useState } from 'react';
import type { ExpelMode } from '../expel';
import type { DemonLine } from './Demon';
import { getFingerprint } from './fingerprint';
import { PriceChallenge } from './PriceChallenge';
import { Riddle } from './Riddle';
import { Wheel } from './Wheel';
import { getGame } from './shared';
import { SoundToggle } from './SoundToggle';

type Tab = 'wheel' | 'riddle' | 'price';

export function GamesPanel({ onWin, onDemon, onExpel }: {
  onWin: (token: string, ttlMin: number, expiresAt: number) => void;
  onDemon: (d: DemonLine) => void;
  onExpel: (mode: ExpelMode) => void;
}) {
  const [tab, setTab] = useState<Tab>('wheel');
  const [caught, setCaught] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    getGame<{ caughtThisWeek: number }>(`/api/v6/access/abuse-stats?fp=${encodeURIComponent(getFingerprint())}`)
      .then((r) => { if (live) setCaught(r.caughtThisWeek); })
      .catch(() => { /* counter is decorative — never block the games */ });
    return () => { live = false; };
  }, []);
  return (
    <div className="gm-panel">
      <div className="gm-panel-head-row"><p className="gm-panel-head">🎮 ألعاب الحارس — اكسب دخولك بذكائك</p><SoundToggle /></div>
      <p className="gm-panel-sub">الحارس هو المضيف هنا: يعلّق على كل حركة — فوز، خسارة، محاولة غش.</p>
      <div className="gm-tabs" role="tablist" aria-label="ألعاب الحارس">
        <button type="button" role="tab" aria-selected={tab === 'wheel'} className={tab === 'wheel' ? 'on' : ''} onClick={() => setTab('wheel')}>🎡 عجلة الحارس</button>
        <button type="button" role="tab" aria-selected={tab === 'riddle'} className={tab === 'riddle' ? 'on' : ''} onClick={() => setTab('riddle')}>🧩 لغز الحارس</button>
        <button type="button" role="tab" aria-selected={tab === 'price'} className={tab === 'price' ? 'on' : ''} onClick={() => setTab('price')}>💰 تحدّي الحارس</button>
      </div>
      {tab === 'wheel' && <Wheel onWin={onWin} onDemon={onDemon} onExpel={onExpel} />}
      {tab === 'riddle' && <Riddle onWin={onWin} onDemon={onDemon} onExpel={onExpel} />}
      {tab === 'price' && <PriceChallenge onWin={onWin} onDemon={onDemon} onExpel={onExpel} />}
      {caught != null && caught > 0 && (
        <p className="gm-counter">🛡️ أمسكنا بـ {caught} مستغل هذا الأسبوع — والحارس مش بينسى.</p>
      )}
      <p className="gm-motto">«أنا مش حارس بوابة، أنا كابوس المستغلين.»</p>
    </div>
  );
}
