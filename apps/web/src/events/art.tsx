// Original Safqa occasion art (hand-built SVG, no stock assets). Decorative only: aria-hidden, no text inside.
import type { ReactElement } from 'react';

type P = { a: string; b: string; size?: number };
export const ART: Record<string, (p: P) => ReactElement> = {
  lantern: ({ a, b, size = 96 }) => (
    <svg viewBox="0 0 64 96" width={size * 0.66} height={size} aria-hidden="true">
      <defs>
        <radialGradient id="lg" cx="50%" cy="55%" r="50%"><stop offset="0" stopColor="#fff6c8" /><stop offset=".55" stopColor={a} /><stop offset="1" stopColor={b} /></radialGradient>
      </defs>
      <line x1="32" y1="0" x2="32" y2="12" stroke={a} strokeWidth="1.5" />
      <circle cx="32" cy="14" r="3.2" fill="none" stroke={a} strokeWidth="1.6" />
      <path d="M20 22 L44 22 L40 17 L24 17 Z" fill={a} />
      <path d="M18 24 Q32 18 46 24 L50 60 Q32 70 14 60 Z" fill="url(#lg)" stroke={a} strokeWidth="1.6" />
      <path d="M32 21 V66 M24 23 L21 62 M40 23 L43 62" stroke={b} strokeOpacity=".55" strokeWidth="1.2" fill="none" />
      <path d="M22 40 Q32 34 42 40 M20 52 Q32 46 44 52" stroke="#fff" strokeOpacity=".5" strokeWidth="1" fill="none" />
      <path d="M16 62 L48 62 L42 70 L22 70 Z" fill={a} />
      <path d="M28 70 L36 70 L34 80 L30 80 Z" fill={a} />
      <circle cx="32" cy="84" r="2.6" fill={a} />
    </svg>
  ),
  crescent: ({ a, b, size = 96 }) => (
    <svg viewBox="0 0 96 96" width={size} height={size} aria-hidden="true">
      <defs><linearGradient id="cg" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stopColor="#fff3c4" /><stop offset="1" stopColor={a} /></linearGradient></defs>
      <path d="M58 12 A36 36 0 1 0 84 66 A28 28 0 1 1 58 12 Z" fill="url(#cg)" />
      <path d="M70 26 l3.2 7 7.6.8-5.7 5.1 1.6 7.5-6.7-3.9-6.7 3.9 1.6-7.5-5.7-5.1 7.6-.8z" fill={b === '#111111' ? a : '#fff8d6'} />
    </svg>
  ),
  gift: ({ a, b, size = 96 }) => (
    <svg viewBox="0 0 96 96" width={size} height={size} aria-hidden="true">
      <rect x="16" y="40" width="64" height="44" rx="6" fill={b} />
      <rect x="12" y="28" width="72" height="16" rx="5" fill={a} />
      <rect x="43" y="28" width="10" height="56" fill="#fff" fillOpacity=".85" />
      <path d="M48 28 C36 10 20 18 30 28 Z M48 28 C60 10 76 18 66 28 Z" fill="none" stroke={a} strokeWidth="5" strokeLinejoin="round" />
    </svg>
  ),
  tag: ({ a, b, size = 96 }) => (
    <svg viewBox="0 0 96 96" width={size} height={size} aria-hidden="true">
      <path d="M14 46 L46 14 L82 14 L82 50 L50 82 Z" fill={a} stroke={b} strokeWidth="3" strokeLinejoin="round" />
      <circle cx="68" cy="28" r="6" fill={b} />
      <path d="M38 62 L58 42 M40 46 a3 3 0 1 0 .1 0 M56 58 a3 3 0 1 0 .1 0" stroke={b} strokeWidth="4" strokeLinecap="round" fill="none" />
    </svg>
  ),
  bolt: ({ a, b, size = 96 }) => (
    <svg viewBox="0 0 96 96" width={size} height={size} aria-hidden="true">
      <circle cx="48" cy="48" r="42" fill={b} stroke={a} strokeWidth="3" />
      <path d="M54 14 L28 54 L46 54 L40 82 L68 40 L50 40 Z" fill={a} />
    </svg>
  ),
  flag: ({ size = 96 }) => (
    <svg viewBox="0 0 96 72" width={size} height={size * 0.75} aria-hidden="true">
      <rect x="4" y="4" width="88" height="21.3" fill="#ce1126" />
      <rect x="4" y="25.3" width="88" height="21.3" fill="#fff" />
      <rect x="4" y="46.6" width="88" height="21.3" fill="#111" />
      <path d="M48 28 l5 4 -1.6 9 h-6.8 L43 32 z" fill="#c09300" />
      <rect x="4" y="4" width="88" height="64" fill="none" stroke="#0002" />
    </svg>
  ),
  books: ({ a, b, size = 96 }) => (
    <svg viewBox="0 0 96 96" width={size} height={size} aria-hidden="true">
      <rect x="14" y="58" width="68" height="14" rx="3" fill={a} />
      <rect x="18" y="44" width="60" height="14" rx="3" fill={b} />
      <rect x="22" y="30" width="54" height="14" rx="3" fill={a} fillOpacity=".75" />
      <path d="M62 10 L78 26 L52 52 L42 54 L44 44 Z" fill="#ffd166" stroke={b} strokeWidth="2" />
    </svg>
  ),
  sheep: ({ a, b, size = 96 }) => (
    <svg viewBox="0 0 96 96" width={size} height={size} aria-hidden="true">
      <g fill="#fff" stroke={b} strokeWidth="2">
        <circle cx="34" cy="48" r="13" /><circle cx="50" cy="40" r="14" /><circle cx="64" cy="50" r="12" /><circle cx="46" cy="58" r="13" />
      </g>
      <ellipse cx="74" cy="40" rx="9" ry="11" fill={b} />
      <path d="M36 66 v14 M58 66 v14" stroke={b} strokeWidth="4" strokeLinecap="round" />
      <circle cx="77" cy="38" r="1.8" fill="#fff" />
      <path d="M70 30 q-6 -6 -10 0" stroke={a} strokeWidth="3" fill="none" />
    </svg>
  ),
  tree: ({ a, b, size = 96 }) => (
    <svg viewBox="0 0 96 96" width={size} height={size} aria-hidden="true">
      <path d="M48 8 L72 44 H60 L78 70 H18 L36 44 H24 Z" fill={b} />
      <rect x="42" y="70" width="12" height="14" fill="#8d5524" />
      <path d="M48 2 l2.4 5 5.4.6-4 3.7 1.2 5.3-5-2.8-5 2.8 1.2-5.3-4-3.7 5.4-.6z" fill={a} />
      <circle cx="40" cy="40" r="3" fill={a} /><circle cx="56" cy="52" r="3" fill={a} /><circle cx="36" cy="62" r="3" fill="#fff" /><circle cx="62" cy="64" r="3" fill={a} />
    </svg>
  ),
};

/** Small pieces used by the falling / floating effect layer. */
export function Piece({ kind, a, b, i }: { kind: string; a: string; b: string; i: number }) {
  const c = i % 2 ? a : b;
  switch (kind) {
    case 'lanterns': return ART.lantern!({ a, b: i % 3 ? b : a, size: 46 + (i % 3) * 10 });
    case 'crescent': return i % 3 === 0 ? ART.crescent!({ a, b, size: 26 }) : <svg viewBox="0 0 10 10" width={8 + (i % 4) * 3} aria-hidden="true"><path d="M5 0 L6.2 3.8 10 5 6.2 6.2 5 10 3.8 6.2 0 5 3.8 3.8Z" fill={a} /></svg>;
    case 'stars':
    case 'sparkles': return <svg viewBox="0 0 10 10" width={6 + (i % 5) * 3} aria-hidden="true"><path d="M5 0 L6.2 3.8 10 5 6.2 6.2 5 10 3.8 6.2 0 5 3.8 3.8Z" fill={i % 3 ? a : '#fff'} /></svg>;
    case 'confetti': return <svg viewBox="0 0 10 6" width={10 + (i % 3) * 3} aria-hidden="true"><rect width="10" height="6" rx="1" fill={['#ff4d6d', '#ffd166', '#06d6a0', '#4cc9f0', a, b][i % 6]} /></svg>;
    case 'balloons': return <svg viewBox="0 0 20 34" width={20 + (i % 3) * 6} aria-hidden="true"><ellipse cx="10" cy="10" rx="9" ry="10.5" fill={['#ff6b6b', '#ffd166', '#4cc9f0', '#06d6a0', a][i % 5]} /><path d="M10 21 l-2 3 h4z" fill="#0003" /><path d="M10 24 q-3 5 0 10" stroke="#0004" fill="none" /></svg>;
    case 'flags': return ART.flag!({ a, b, size: 26 });
    case 'books': return <svg viewBox="0 0 24 8" width={26} aria-hidden="true"><rect width="20" height="8" rx="2" fill={['#ffd166', '#4cc9f0', '#f77f00'][i % 3]} /><path d="M20 0 L24 4 L20 8Z" fill="#f4a261" /></svg>;
    case 'tags': return <svg viewBox="0 0 20 20" width={18 + (i % 3) * 6} aria-hidden="true"><path d="M2 10 L10 2 H18 V10 L10 18Z" fill={i % 2 ? '#fff' : '#111'} stroke={a} /><circle cx="14.5" cy="5.5" r="1.6" fill={a} /></svg>;
    case 'snow': return <svg viewBox="0 0 10 10" width={6 + (i % 4) * 3} aria-hidden="true"><circle cx="5" cy="5" r="4" fill="#fff" fillOpacity=".9" /></svg>;
    default: return <svg viewBox="0 0 10 10" width="8" aria-hidden="true"><circle cx="5" cy="5" r="4" fill={c} /></svg>;
  }
}
