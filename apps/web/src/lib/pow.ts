// Edge-verified Proof-of-Work client solver (zero UI jank: yields between small chunks).
import { EDGE_URL } from './auth-tokens';

export interface PowChallenge {
  id: string;
  nonce: string;
  ts: number;
  exp: number;
  diff: number;
  sig: string;
}

export interface PowSolution extends PowChallenge {
  counter: number;
  solveMs: number;
}

const rawFetch: typeof fetch = window.fetch.bind(window);

function leadingZeroBits(bytes: Uint8Array): number {
  let bits = 0;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]!;
    if (b === 0) { bits += 8; continue; }
    bits += Math.clz32(b) - 24;
    break;
  }
  return bits;
}

export async function solveChallenge(ch: PowChallenge, maxMs = 4500): Promise<PowSolution | null> {
  if (!crypto?.subtle) return null;
  const enc = new TextEncoder();
  const t0 = performance.now();
  let counter = 0;
  while (performance.now() - t0 < maxMs) {
    // Process a small batch in parallel, then yield to keep 60fps smooth on mobile
    const batch = 32;
    const digests = await Promise.all(
      Array.from({ length: batch }, (_, k) => crypto.subtle.digest('SHA-256', enc.encode(`${ch.nonce}:${counter + k}`))),
    );
    for (let k = 0; k < batch; k++) {
      if (leadingZeroBits(new Uint8Array(digests[k]!)) >= ch.diff) {
        return { ...ch, counter: counter + k, solveMs: Math.max(1, Math.round(performance.now() - t0)) };
      }
    }
    counter += batch;
    if (counter % 256 === 0) await new Promise((r) => setTimeout(r, 0));
  }
  return null;
}

export async function solveEdgePow(timeoutMs = 6000): Promise<PowSolution | null> {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), Math.min(timeoutMs, 5000));
    let ch: PowChallenge | null = null;
    try {
      const r = await rawFetch(`${EDGE_URL}/api/v6/access/challenge`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', signal: ctl.signal });
      if (!r.ok) return null;
      const j = (await r.json().catch(() => null)) as { ok?: boolean; challenge?: PowChallenge } | null;
      if (j?.ok && j.challenge?.sig) ch = j.challenge;
    } finally { clearTimeout(t); }
    if (!ch) return null;
    return await solveChallenge(ch, Math.max(1500, timeoutMs - 500));
  } catch {
    return null;
  }
}
