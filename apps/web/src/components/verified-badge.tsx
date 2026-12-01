// Safqa's own verified mark: a faceted octagonal gem with the Safqa price-tag inside.
// Deliberately NOT a scalloped rosette with a checkmark (that shape is X's trademarked badge).
import { useEffect, useState } from 'react';
import { EDGE_URL } from '../lib/edge';
import { useTr } from '../lib/tr';

export type BadgeTier = 'user' | 'store' | 'official';
const PAL: Record<BadgeTier, { a: string; b: string; rim: string; ar: string; en: string }> = {
  user: { a: '#38bdf8', b: '#1d4ed8', rim: '#bfdbfe', ar: 'عضو موثّق', en: 'Verified member' },
  store: { a: '#fcd34d', b: '#b45309', rim: '#fef3c7', ar: 'متجر موثّق', en: 'Verified store' },
  official: { a: '#cbd5e1', b: '#475569', rim: '#f1f5f9', ar: 'فريق صفقة الرسمي', en: 'Safqa official' },
};

export function SafqaSeal({ tier, size = 18, title }: { tier: BadgeTier; size?: number; title?: string }) {
  const p = PAL[tier];
  const id = `sq-${tier}`;
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" role="img" aria-label={title ?? p.ar} className="safqa-seal inline-block flex-none align-[-0.2em]">
      <title>{title ?? p.ar}</title>
      <defs>
        <linearGradient id={`${id}-g`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={p.a} /><stop offset="1" stopColor={p.b} /></linearGradient>
        <linearGradient id={`${id}-s`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".55" /><stop offset=".5" stopColor="#fff" stopOpacity="0" /></linearGradient>
      </defs>
      {/* octagonal gem */}
      <path d="M10.2 1.5h11.6l8.7 8.7v11.6l-8.7 8.7H10.2l-8.7-8.7V10.2z" fill={`url(#${id}-g)`} stroke={p.rim} strokeWidth="1.2" />
      {/* facets */}
      <path d="M10.2 1.5 16 7.4l5.8-5.9M30.5 10.2 24.6 16l5.9 5.8M21.8 30.5 16 24.6l-5.8 5.9M1.5 21.8 7.4 16 1.5 10.2" fill="none" stroke="#fff" strokeOpacity=".28" strokeWidth=".9" />
      <path d="M10.2 1.5h11.6l8.7 8.7v3H1.5v-3z" fill={`url(#${id}-s)`} />
      {/* Safqa price tag */}
      <path d="M9.3 15.2V10.6c0-.7.6-1.3 1.3-1.3h4.6c.35 0 .68.14.93.39l6.9 6.9c.5.5.5 1.33 0 1.84l-4.6 4.6c-.5.5-1.33.5-1.84 0l-6.9-6.9a1.3 1.3 0 0 1-.39-.93z" fill="#fff" />
      <circle cx="12.9" cy="12.9" r="1.45" fill={p.b} />
      <path d="M15.6 17.6l3.3-3.3" stroke={p.b} strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

let cache: { at: number; map: Record<string, { t: BadgeTier; th?: string | null }> } | null = null;
let inflight: Promise<void> | null = null;
const subs = new Set<() => void>();
function load() {
  if (inflight || (cache && Date.now() - cache.at < 120_000)) return;
  inflight = fetch(`${EDGE_URL}/api/v2/trust/map`).then((r) => (r.ok ? r.json() : { badges: {} })).then((j) => { cache = { at: Date.now(), map: j.badges ?? {} }; }).catch(() => { cache = { at: Date.now(), map: {} }; }).finally(() => { inflight = null; subs.forEach((f) => f()); });
}
export function invalidateBadges() { cache = null; load(); }
export function useBadge(userId: string | undefined) {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force((x) => x + 1); subs.add(f); load(); return () => { subs.delete(f); }; }, []);
  return userId ? cache?.map[userId] ?? null : null;
}

/** Inline badge next to a member name (renders nothing for unverified members). */
export function VerifiedMark({ userId, size = 16 }: { userId: string | undefined; size?: number }) {
  const tr = useTr();
  const b = useBadge(userId);
  if (!b) return null;
  const p = PAL[b.t];
  return <span className="inline-flex items-center" title={tr(p.ar, p.en)}><SafqaSeal tier={b.t} size={size} title={tr(p.ar, p.en)} /></span>;
}
export const badgeLabel = (t: BadgeTier) => PAL[t];
