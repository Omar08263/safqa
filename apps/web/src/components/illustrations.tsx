/**
 * Safqa illustration set — original vector art drawn for this project (CC0-1.0), themed through the
 * site's CSS variables so it follows every theme. No text lives inside the SVGs, so the Arabic text
 * rules never apply; the little idle animations only move shapes inside the picture and stop under
 * «calm» / prefers-reduced-motion (see styles-fx.css).
 */
import type { ReactNode } from 'react';

type Kind = 'basket' | 'bell' | 'search' | 'offline' | 'tools' | 'lost' | 'saved';

const base = { viewBox: '0 0 160 120', focusable: false };

function Frame({ title, children, size }: { title: string; children: ReactNode; size: number }) {
  return (
    <svg {...base} width={size} height={size * 0.75} className="il" aria-hidden={title ? undefined : true} aria-label={title || undefined}>
      {title ? <title>{title}</title> : null}
      <ellipse cx="80" cy="108" rx="52" ry="7" fill="var(--ink)" opacity=".08" />
      {children}
    </svg>
  );
}

const Tag = ({ x = 0, y = 0, s = 1, rot = 0, c = 'var(--saffron)' }: { x?: number; y?: number; s?: number; rot?: number; c?: string }) => (
  <g transform={`translate(${x} ${y}) rotate(${rot}) scale(${s})`}>
    <path d="M0 -14h22a6 6 0 0 1 4.2 1.7l13 13a6 6 0 0 1 0 8.5l-13 13A6 6 0 0 1 22 24H0a6 6 0 0 1-6-6V-8a6 6 0 0 1 6-6z" fill={c} />
    <circle cx="4" cy="5" r="3.2" fill="var(--bg)" />
  </g>
);

const Spark = ({ x, y, r = 5, d = 0 }: { x: number; y: number; r?: number; d?: number }) => (
  <path className="il-spark" style={{ animationDelay: `${d}s` }} d={`M${x} ${y - r}l${r * 0.28} ${r * 0.72} ${r * 0.72} ${r * 0.28}-${r * 0.72} ${r * 0.28}-${r * 0.28} ${r * 0.72}-${r * 0.28}-${r * 0.72}-${r * 0.72}-${r * 0.28} ${r * 0.72}-${r * 0.28}z`} fill="var(--saffron)" />
);

export function Illustration({ kind, title, size = 160 }: { kind: Kind; title: string; size?: number }) {
  switch (kind) {
    case 'basket':
      return (
        <Frame title={title} size={size}>
          <g className="il-bob">
            <path d="M44 52h72l-8 46a8 8 0 0 1-8 6H60a8 8 0 0 1-8-6z" fill="var(--palm)" opacity=".92" />
            <path d="M38 50h84a4 4 0 0 1 0 8H38a4 4 0 0 1 0-8z" fill="var(--palm)" />
            <path d="M62 52 72 30M98 52 88 30" stroke="var(--palm)" strokeWidth="5" strokeLinecap="round" fill="none" />
            <path d="M64 66v28M80 66v28M96 66v28" stroke="var(--bg)" strokeWidth="3" strokeLinecap="round" opacity=".55" />
            <Tag x={104} y={26} s={0.8} rot={18} />
          </g>
          <Spark x={34} y={30} d={0.2} />
          <Spark x={128} y={64} r={4} d={0.9} />
        </Frame>
      );
    case 'bell':
      return (
        <Frame title={title} size={size}>
          <g className="il-ring">
            <path d="M80 24a26 26 0 0 0-26 26v18l-8 12h68l-8-12V50a26 26 0 0 0-26-26z" fill="var(--saffron)" />
            <path d="M70 90a10 10 0 0 0 20 0z" fill="var(--clay)" />
            <circle cx="80" cy="20" r="4.5" fill="var(--saffron)" />
            <path d="M64 46a16 16 0 0 1 10-10" stroke="var(--bg)" strokeWidth="4" strokeLinecap="round" fill="none" opacity=".6" />
          </g>
          <path className="il-wave" d="M40 44a42 42 0 0 0-8 22M120 44a42 42 0 0 1 8 22" stroke="var(--saffron)" strokeWidth="3.5" strokeLinecap="round" fill="none" opacity=".6" />
          <Spark x={124} y={30} d={0.4} />
        </Frame>
      );
    case 'search':
      return (
        <Frame title={title} size={size}>
          <g className="il-bob">
            <circle cx="72" cy="52" r="26" fill="var(--elev)" stroke="var(--palm)" strokeWidth="7" />
            <path d="M92 72l20 20" stroke="var(--palm)" strokeWidth="9" strokeLinecap="round" />
            <path d="M60 48a14 14 0 0 1 12-10" stroke="var(--saffron)" strokeWidth="4" strokeLinecap="round" fill="none" />
            <path d="M62 58h20" stroke="var(--line)" strokeWidth="4" strokeLinecap="round" />
          </g>
          <Tag x={112} y={24} s={0.6} rot={-14} c="var(--clay)" />
          <Spark x={36} y={78} r={4} d={0.5} />
        </Frame>
      );
    case 'offline':
      return (
        <Frame title={title} size={size}>
          <g className="il-bob">
            <path d="M32 58a68 68 0 0 1 96 0M46 72a48 48 0 0 1 68 0M60 86a28 28 0 0 1 40 0" stroke="var(--line)" strokeWidth="7" strokeLinecap="round" fill="none" />
            <path d="M60 86a28 28 0 0 1 40 0" stroke="var(--clay)" strokeWidth="7" strokeLinecap="round" fill="none" className="il-blink" />
            <circle cx="80" cy="98" r="6" fill="var(--clay)" />
            <path d="M34 28l92 70" stroke="var(--clay)" strokeWidth="6" strokeLinecap="round" />
          </g>
        </Frame>
      );
    case 'tools':
      return (
        <Frame title={title} size={size}>
          <g className="il-bob">
            <circle cx="80" cy="56" r="26" fill="var(--saffron)" />
            <circle cx="80" cy="56" r="11" fill="var(--bg)" />
            <g fill="var(--saffron)">
              <rect x="74" y="20" width="12" height="14" rx="3" />
              <rect x="74" y="78" width="12" height="14" rx="3" />
              <rect x="44" y="50" width="14" height="12" rx="3" />
              <rect x="102" y="50" width="14" height="12" rx="3" />
            </g>
            <path d="M100 86l22 14" stroke="var(--palm)" strokeWidth="8" strokeLinecap="round" />
          </g>
          <Spark x={34} y={34} d={0.3} />
        </Frame>
      );
    case 'lost':
      return (
        <Frame title={title} size={size}>
          <g className="il-bob">
            <circle cx="80" cy="54" r="34" fill="var(--elev)" stroke="var(--line)" strokeWidth="5" />
            <path d="M80 54 94 34" stroke="var(--clay)" strokeWidth="5" strokeLinecap="round" className="il-needle" />
            <path d="M80 54 68 74" stroke="var(--palm)" strokeWidth="5" strokeLinecap="round" />
            <circle cx="80" cy="54" r="5" fill="var(--saffron)" />
            <path d="M80 24v6M80 78v6M50 54h6M104 54h6" stroke="var(--muted)" strokeWidth="3" strokeLinecap="round" />
          </g>
          <Tag x={112} y={86} s={0.55} rot={-24} c="var(--clay)" />
          <Spark x={30} y={40} r={4} d={0.6} />
        </Frame>
      );
    case 'saved':
      return (
        <Frame title={title} size={size}>
          <g className="il-pop">
            <circle cx="80" cy="56" r="34" fill="var(--palm)" />
            <path d="m64 57 11 11 22-24" stroke="var(--bg)" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          </g>
          <Spark x={34} y={30} d={0.1} />
          <Spark x={128} y={36} r={6} d={0.5} />
          <Spark x={120} y={92} r={4} d={0.9} />
        </Frame>
      );
  }
}
