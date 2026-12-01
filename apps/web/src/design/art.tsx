// Safqa design v2 — original artwork drawn in code (no stock, no brand logos, no text inside art).
// Motif: the Egyptian eight-point star (khatam) + mashrabiya lattice + a price line that lands on the fair price.
// All motion lives on SVG shapes (never on Arabic text) and stops under prefers-reduced-motion / html.calm (see ds.css).
import { useId, type ReactNode } from 'react';

const STAR = 'M50 4 61 27 86 18 77 43 100 50 77 57 86 82 61 73 50 96 39 73 14 82 23 57 0 50 23 43 14 18 39 27Z';

/** Small eight-point star used next to section titles and as a bullet. */
export function Ornament({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 100" className={`ds-orn ${className}`} aria-hidden="true">
      <path d={STAR} fill="currentColor" opacity=".9" />
      <circle cx="50" cy="50" r="14" fill="var(--elev)" />
      <circle cx="50" cy="50" r="7" fill="currentColor" />
    </svg>
  );
}

/** Hero illustration: a mashrabiya arch, a falling price line, coins and a lens on the fair price. */
export function HeroArt({ className = '' }: { className?: string }) {
  const u = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 400 400" className={`ds-hero-art ${className}`} role="presentation" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${u}a`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="var(--cta)" /><stop offset="1" stopColor="var(--cta-2)" /></linearGradient>
        <linearGradient id={`${u}b`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--palm)" stopOpacity=".95" /><stop offset="1" stopColor="var(--palm)" stopOpacity=".55" /></linearGradient>
        <radialGradient id={`${u}g`}><stop offset="0" stopColor="var(--cta)" stopOpacity=".55" /><stop offset="1" stopColor="var(--cta)" stopOpacity="0" /></radialGradient>
        <pattern id={`${u}p`} width="40" height="40" patternUnits="userSpaceOnUse">
          <path d="M20 2 25 13 37 9 33 20 37 31 25 27 20 38 15 27 3 31 7 20 3 9 15 13Z" fill="none" stroke="#fff" strokeOpacity=".22" strokeWidth="1.4" />
        </pattern>
        <clipPath id={`${u}c`}><path d="M70 380V170a130 130 0 0 1 260 0v210Z" /></clipPath>
      </defs>
      <circle cx="210" cy="190" r="190" fill={`url(#${u}g)`} className="da-glow" />
      {/* arch */}
      <path d="M70 380V170a130 130 0 0 1 260 0v210Z" fill={`url(#${u}b)`} />
      <g clipPath={`url(#${u}c)`}>
        <rect x="60" y="30" width="280" height="360" fill={`url(#${u}p)`} />
        {/* price line falling to the fair price */}
        <path d="M70 150 120 132 160 176 200 160 240 228 282 214 330 262" fill="none" stroke="#fff" strokeOpacity=".28" strokeWidth="18" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M70 150 120 132 160 176 200 160 240 228 282 214 330 262" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" className="da-draw" pathLength={1} />
        <path d="M70 330h260" stroke="#fff" strokeOpacity=".25" strokeWidth="2" strokeDasharray="6 8" />
      </g>
      <path d="M70 380V170a130 130 0 0 1 260 0v210" fill="none" stroke={`url(#${u}a)`} strokeWidth="8" />
      <path d="M92 380V172a108 108 0 0 1 216 0v208" fill="none" stroke="#fff" strokeOpacity=".35" strokeWidth="2" />
      {/* lens on the fair price */}
      <g className="da-bob" style={{ animationDelay: '-1s' }}>
        <circle cx="282" cy="214" r="34" fill="#fff" fillOpacity=".16" stroke="#fff" strokeWidth="6" />
        <path d="m306 238 30 30" stroke="#fff" strokeWidth="11" strokeLinecap="round" />
        <path d="m268 214 10 10 20-22" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      </g>
      {/* price tag with the khatam */}
      <g className="da-bob">
        <g transform="rotate(-14 128 250)">
          <path d="M70 214h86l34 36-34 36H70a14 14 0 0 1-14-14v-44a14 14 0 0 1 14-14Z" fill={`url(#${u}a)`} />
          <circle cx="166" cy="250" r="7" fill="var(--elev)" />
          <g transform="translate(86 226) scale(.48)"><path d={STAR} fill="#fff" fillOpacity=".95" /><circle cx="50" cy="50" r="15" fill="var(--cta-2)" /></g>
        </g>
      </g>
      {/* coins */}
      {[[52, 112, 22, 0], [348, 118, 16, -2], [340, 330, 20, -3.4]].map(([x, y, r, d]) => (
        <g key={`${x}`} className="da-bob" style={{ animationDelay: `${d}s` }}>
          <circle cx={x} cy={y} r={r} fill="var(--cta)" />
          <circle cx={x} cy={y} r={(r as number) * 0.68} fill="none" stroke="#fff" strokeOpacity=".6" strokeWidth="2.5" />
          <path d={`M${(x as number) - (r as number) * 0.25} ${(y as number) - (r as number) * 0.32}h${(r as number) * 0.5}M${(x as number) - (r as number) * 0.25} ${y}h${(r as number) * 0.5}`} stroke="#fff" strokeWidth="2.5" strokeLinecap="round" />
        </g>
      ))}
      {/* sparkles */}
      {[[118, 70, 1], [300, 56, 0.8], [36, 260, 0.7], [372, 220, 0.9]].map(([x, y, s], i) => (
        <path key={i} d={`M${x} ${(y as number) - 12 * (s as number)}q${2 * (s as number)} ${10 * (s as number)} ${12 * (s as number)} ${12 * (s as number)}q${-10 * (s as number)} ${2 * (s as number)} ${-12 * (s as number)} ${12 * (s as number)}q${-2 * (s as number)} ${-10 * (s as number)} ${-12 * (s as number)} ${-12 * (s as number)}q${10 * (s as number)} ${-2 * (s as number)} ${12 * (s as number)} ${-12 * (s as number)}Z`} fill="var(--cta)" className="da-twinkle" style={{ animationDelay: `${i * 0.7}s` }} />
      ))}
    </svg>
  );
}

/** Decorative lattice band (CSS mask so it follows the theme colour). */
export function Lattice({ className = '' }: { className?: string }) {
  return <span className={`ds-lattice ${className}`} aria-hidden="true" />;
}

type Cat = { from: string; to: string; draw: (u: string) => ReactNode };
const W = '#fff';
const shade = 'rgb(0 0 0 / .14)';
const CATS: Record<string, Cat> = {
  phones: { from: '#1f6fb2', to: '#3dbe9a', draw: (u) => (<><rect x="33" y="14" width="34" height="68" rx="8" fill={W} /><rect x="37" y="20" width="26" height="54" rx="4" fill={`url(#${u})`} /><rect x="44" y="16.5" width="12" height="3" rx="1.5" fill={shade} /><path d="M40 60l8-10 6 6 7-12" fill="none" stroke={W} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></>) },
  tablets: { from: '#2856c9', to: '#7cc6fe', draw: (u) => (<><rect x="18" y="20" width="64" height="56" rx="8" fill={W} /><rect x="23" y="25" width="54" height="46" rx="4" fill={`url(#${u})`} /><circle cx="50" cy="48" r="10" fill={W} fillOpacity=".5" /></>) },
  laptops: { from: '#0e6b52', to: '#5fb0f5', draw: (u) => (<><rect x="22" y="22" width="56" height="38" rx="5" fill={W} /><rect x="26" y="26" width="48" height="30" rx="2" fill={`url(#${u})`} /><path d="M12 64h76l-6 10H18Z" fill={W} /><rect x="42" y="64" width="16" height="3" rx="1.5" fill={shade} /></>) },
  computing: { from: '#334155', to: '#22d3ee', draw: (u) => (<><rect x="16" y="20" width="50" height="38" rx="5" fill={W} /><rect x="20" y="24" width="42" height="30" rx="2" fill={`url(#${u})`} /><path d="M34 58h14l3 10H31Z" fill={W} /><rect x="70" y="22" width="16" height="50" rx="4" fill={W} /><circle cx="78" cy="32" r="3" fill={`url(#${u})`} /><rect x="73" y="42" width="10" height="2.5" rx="1" fill={shade} /></>) },
  tvs: { from: '#4338ca', to: '#f472b6', draw: (u) => (<><rect x="12" y="18" width="76" height="48" rx="6" fill={W} /><rect x="16" y="22" width="68" height="40" rx="3" fill={`url(#${u})`} /><path d="M40 66h20l6 10H34Z" fill={W} /><path d="M26 54c10-18 20-18 30-6s16 6 22-6" fill="none" stroke={W} strokeOpacity=".8" strokeWidth="3" strokeLinecap="round" /></>) },
  audio: { from: '#6d4ad8', to: '#f472b6', draw: () => (<><path d="M22 60V50a28 28 0 0 1 56 0v10" fill="none" stroke={W} strokeWidth="7" strokeLinecap="round" /><rect x="16" y="52" width="18" height="28" rx="8" fill={W} /><rect x="66" y="52" width="18" height="28" rx="8" fill={W} /><path d="M44 60v10M50 54v22M56 62v6" stroke={W} strokeOpacity=".75" strokeWidth="3.5" strokeLinecap="round" /></>) },
  lifestyle: { from: '#c2346b', to: '#f0b429', draw: (u) => (<><rect x="38" y="8" width="24" height="84" rx="9" fill={W} fillOpacity=".55" /><rect x="28" y="28" width="44" height="44" rx="13" fill={W} /><rect x="33" y="33" width="34" height="34" rx="10" fill={`url(#${u})`} /><path d="M50 40v10l7 5" fill="none" stroke={W} strokeWidth="3.5" strokeLinecap="round" /></>) },
  gaming: { from: '#b8432f', to: '#f0b429', draw: (u) => (<><path d="M30 32h40a18 18 0 0 1 17 13l6 20a9 9 0 0 1-15 8l-10-9H32l-10 9a9 9 0 0 1-15-8l6-20a18 18 0 0 1 17-13Z" fill={W} /><path d="M28 44v12M22 50h12" stroke={`url(#${u})`} strokeWidth="4.5" strokeLinecap="round" /><circle cx="68" cy="45" r="4" fill={`url(#${u})`} /><circle cx="76" cy="53" r="4" fill={`url(#${u})`} /></>) },
  cameras: { from: '#0f766e', to: '#a3e635', draw: (u) => (<><path d="M14 34a6 6 0 0 1 6-6h12l6-8h24l6 8h12a6 6 0 0 1 6 6v36a6 6 0 0 1-6 6H20a6 6 0 0 1-6-6Z" fill={W} /><circle cx="50" cy="52" r="17" fill={`url(#${u})`} /><circle cx="50" cy="52" r="9" fill={W} fillOpacity=".55" /><circle cx="74" cy="36" r="3" fill={`url(#${u})`} /></>) },
  networking: { from: '#0369a1', to: '#34d399', draw: (u) => (<><path d="M30 58V30M70 58V30" stroke={W} strokeWidth="4" strokeLinecap="round" /><rect x="16" y="56" width="68" height="22" rx="7" fill={W} /><circle cx="30" cy="67" r="3" fill={`url(#${u})`} /><circle cx="40" cy="67" r="3" fill={`url(#${u})`} /><path d="M38 34a17 17 0 0 1 24 0M43 40a9 9 0 0 1 14 0" fill="none" stroke={W} strokeWidth="4" strokeLinecap="round" /></>) },
  appliances: { from: '#3d5a80', to: '#98c1d9', draw: (u) => (<><rect x="22" y="12" width="56" height="76" rx="8" fill={W} /><rect x="22" y="12" width="56" height="14" rx="7" fill={shade} /><circle cx="64" cy="19" r="3" fill={W} /><circle cx="50" cy="56" r="20" fill={`url(#${u})`} /><path d="M36 58c6 6 12-4 20 2s10 0 10 0" fill="none" stroke={W} strokeOpacity=".8" strokeWidth="3" strokeLinecap="round" /></>) },
  kitchen: { from: '#b45309', to: '#fb7185', draw: (u) => (<><path d="M24 44h52v22a16 16 0 0 1-16 16H40a16 16 0 0 1-16-16Z" fill={W} /><rect x="18" y="38" width="64" height="8" rx="4" fill={W} /><rect x="44" y="30" width="12" height="8" rx="3" fill={W} /><path d="M38 24c-3-5 3-7 0-12M50 24c-3-5 3-7 0-12M62 24c-3-5 3-7 0-12" fill="none" stroke={W} strokeOpacity=".75" strokeWidth="3" strokeLinecap="round" /><rect x="34" y="56" width="32" height="6" rx="3" fill={`url(#${u})`} /></>) },
  'personal-care': { from: '#9d174d', to: '#c4b5fd', draw: (u) => (<><circle cx="40" cy="40" r="22" fill={W} /><circle cx="40" cy="40" r="11" fill={`url(#${u})`} /><path d="M58 50h18a6 6 0 0 1 0 12H56Z" fill={W} /><rect x="34" y="58" width="12" height="30" rx="6" fill={W} /></>) },
  'smart-home': { from: '#047857', to: '#fde047', draw: (u) => (<><path d="M50 16 84 44v38a6 6 0 0 1-6 6H22a6 6 0 0 1-6-6V44Z" fill={W} /><path d="M38 62a17 17 0 0 1 24 0M43 69a9 9 0 0 1 14 0" fill="none" stroke={`url(#${u})`} strokeWidth="4.5" strokeLinecap="round" /><circle cx="50" cy="76" r="3.5" fill={`url(#${u})`} /></>) },
  accessories: { from: '#7c2d12', to: '#fbbf24', draw: (u) => (<><rect x="38" y="14" width="24" height="30" rx="6" fill={W} /><path d="M44 14V6M56 14V6" stroke={W} strokeWidth="5" strokeLinecap="round" /><path d="M50 44v12c0 14 22 12 22 26" fill="none" stroke={W} strokeWidth="6" strokeLinecap="round" /><rect x="44" y="24" width="12" height="4" rx="2" fill={`url(#${u})`} /></>) },
};
const DEFAULT_CAT: Cat = { from: '#c9840a', to: '#0e6b52', draw: (u) => (<><path d="M24 34h52l-4 48a6 6 0 0 1-6 6H34a6 6 0 0 1-6-6Z" fill={W} /><path d="M38 40V30a12 12 0 0 1 24 0v10" fill="none" stroke={W} strokeWidth="5" strokeLinecap="round" /><g transform="translate(38 50) scale(.24)"><path d={STAR} fill={`url(#${u})`} /></g></>) };

export function catPalette(slug?: string | null) {
  const c = CATS[slug ?? ''] ?? DEFAULT_CAT;
  return { from: c.from, to: c.to };
}

/** Category illustration on its own gradient tile (fills its box; size it with width classes). */
export function CategoryArt({ slug, className = '', tile = true }: { slug?: string | null; className?: string; tile?: boolean }) {
  const c = CATS[slug ?? ''] ?? DEFAULT_CAT;
  const u = `cat-${(slug ?? 'x').replace(/[^a-z]/g, '')}-${tile ? 't' : 'n'}`;
  return (
    <svg viewBox="0 0 100 100" className={`ds-cat ${className}`} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={u} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={c.from} /><stop offset="1" stopColor={c.to} /></linearGradient>
        <pattern id={`${u}-p`} width="25" height="25" patternUnits="userSpaceOnUse"><path d="M12.5 2 15 9 22 7 20 12.5 22 18 15 16 12.5 23 10 16 3 18 5 12.5 3 7 10 9Z" fill="none" stroke="#fff" strokeOpacity=".16" strokeWidth="1" /></pattern>
      </defs>
      {tile ? (<><rect width="100" height="100" fill={`url(#${u})`} /><rect width="100" height="100" fill={`url(#${u}-p)`} /><circle cx="18" cy="12" r="26" fill="#fff" fillOpacity=".14" /><ellipse cx="50" cy="90" rx="30" ry="5" fill="rgb(0 0 0 / .16)" /></>) : null}
      <g className="da-float">{c.draw(u)}</g>
    </svg>
  );
}

const STORE_HUES = ['#C9840A', '#0E6B52', '#B8432F', '#1D6FD8', '#7C3AED', '#0E7C70', '#C0267A', '#3D5A80', '#B45309', '#047857'];
function hash(s: string) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }

/** Original monogram for a store (first letter on a hashed colour) — never the store's trademarked logo. */
export function StoreMark({ name, slug, size = 20 }: { name: string; slug?: string; size?: number }) {
  const c = STORE_HUES[hash(slug || name) % STORE_HUES.length]!;
  const ch = (name.trim()[0] ?? '•').toUpperCase();
  return (
    <span className="ds-store-mark" style={{ width: size, height: size, fontSize: Math.round(size * 0.55), ['--sm' as string]: c }} aria-hidden="true">{ch}</span>
  );
}
