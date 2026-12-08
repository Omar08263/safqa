// «شيطان البوابة» — sudden full-screen overlay. Dark red demon, glowing eyes,
// two horns: jumps in (zoom + red flash + slight shake + dimming), stares with
// the sarcastic line, disappears on its own after a few seconds. Only ever
// shown to a flagged exploiter — never to an innocent visitor.
import { useEffect } from 'react';
import { playDemon } from './sounds';

export type DemonLine = { line: string; live: boolean };

export function DemonFace({ size = 180 }: { size?: number }) {
  return (
    <svg className="gm-demon-face" width={size} height={size} viewBox="0 0 200 200" role="img" aria-label="شيطان البوابة">
      <defs>
        <radialGradient id="gm-df" cx="50%" cy="42%" r="65%">
          <stop offset="0%" stopColor="#dc2626" />
          <stop offset="70%" stopColor="#991b1b" />
          <stop offset="100%" stopColor="#450a0a" />
        </radialGradient>
        <filter id="gm-glow" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="3" result="b" />
          <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
      </defs>
      <path d="M42 78 Q12 22 58 34 Q44 58 62 70 Z" fill="#7f1d1d" />
      <path d="M158 78 Q188 22 142 34 Q156 58 138 70 Z" fill="#7f1d1d" />
      <ellipse cx="100" cy="112" rx="72" ry="62" fill="url(#gm-df)" />
      <path d="M52 96 Q72 84 88 96" stroke="#450a0a" strokeWidth="5" fill="none" strokeLinecap="round" />
      <path d="M112 96 Q128 84 148 96" stroke="#450a0a" strokeWidth="5" fill="none" strokeLinecap="round" />
      <ellipse cx="70" cy="104" rx="15" ry="9" fill="#fde047" filter="url(#gm-glow)" />
      <ellipse cx="130" cy="104" rx="15" ry="9" fill="#fde047" filter="url(#gm-glow)" />
      <circle cx="70" cy="104" r="4" fill="#7f1d1d" />
      <circle cx="130" cy="104" r="4" fill="#7f1d1d" />
      <path d="M58 138 Q100 168 142 138 L132 146 L120 140 L108 150 L96 142 L84 150 L72 142 L66 148 Z" fill="#1f2937" />
    </svg>
  );
}

export function DemonOverlay({ demon, onClose, autoMs = 6000 }: { demon: DemonLine; onClose: () => void; autoMs?: number }) {
  useEffect(() => {
    playDemon(); // low roar + whisper, on appearance only (after user interaction)
    const t = setTimeout(onClose, autoMs);
    return () => clearTimeout(t);
  }, [onClose, autoMs]);
  return (
    <div className="gm-demon" role="alert" aria-live="assertive" onClick={onClose}>
      <div className="gm-demon-flash" aria-hidden="true" />
      <div className="gm-demon-box" onClick={(e) => e.stopPropagation()}>
        <DemonFace />
        <p className="gm-demon-line">{demon.line}</p>
        <p className="gm-demon-tag">😈 شيطان البوابة {demon.live ? '· سخرية مولّدة لحظيًا' : '· من دفتر الشيطان'}</p>
        <button type="button" className="gm-demon-x" onClick={onClose} aria-label="إغلاق">✕</button>
      </div>
    </div>
  );
}
