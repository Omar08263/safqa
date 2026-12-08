// Shared bits for the entry games: the game API caller + confetti.
// The server decides every outcome — the client only renders what it returns.
import { useEffect, useState } from 'react';
import { EDGE_URL } from '../../lib/edge';

export async function postGame<T>(path: string, body: Record<string, unknown>, timeoutMs = 45_000): Promise<T> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(`${EDGE_URL}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal });
    const j = (await r.json().catch(() => ({}))) as T & { error?: { message?: string }; message?: string };
    if (!r.ok) throw new Error(j?.error?.message || j?.message || 'جرّب تاني');
    return j;
  } finally { clearTimeout(t); }
}

export async function getGame<T>(path: string, timeoutMs = 15_000): Promise<T> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(`${EDGE_URL}${path}`, { headers: { accept: 'application/json' }, signal: ctl.signal });
    const j = (await r.json().catch(() => ({}))) as T & { error?: { message?: string }; message?: string };
    if (!r.ok) throw new Error(j?.error?.message || j?.message || 'جرّب تاني');
    return j;
  } finally { clearTimeout(t); }
}

const CONFETTI_COLORS = ['#d4af37', '#f59e0b', '#ef4444', '#22c55e', '#3b82f6', '#e879f9', '#fff'];
export function Confetti({ n = 48 }: { n?: number }) {
  const [pieces] = useState(() =>
    Array.from({ length: n }, (_, i) => ({
      left: `${(i * 37 + 5) % 100}%`,
      delay: `${((i * 13) % 12) / 10}s`,
      dur: `${2.2 + ((i * 7) % 10) / 10}s`,
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
      size: 6 + (i % 3) * 3,
      round: i % 3 === 0,
    })),
  );
  useEffect(() => { /* pieces are stable for the life of the celebration */ }, [pieces]);
  return (
    <div className="gm-confetti" aria-hidden="true">
      {pieces.map((p, i) => (
        <i key={i} style={{ left: p.left, animationDelay: p.delay, animationDuration: p.dur, background: p.color, width: p.size, height: p.size * (p.round ? 1 : 0.5), borderRadius: p.round ? '50%' : 2 }} />
      ))}
    </div>
  );
}
