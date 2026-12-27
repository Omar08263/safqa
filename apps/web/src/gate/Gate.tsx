// Lightweight boot wrapper for «بوابة صفقة».
// Bots, exempt routes, and permanent open sessions never download GateFull (gate.css,
// games.css, appeal.css, gate-v3.css — ~23.5 KB raw CSS — plus games, turnstile, PoW).
import { lazy, Suspense, type ReactNode, useEffect, useState } from 'react';
import { isInvitePath } from '../features/invite-3d/redeem';
import { sget } from '../lib/safe-storage';
import { readTempSession } from './session';
import { auditLocalGateState } from '../lib/integrity';

const GateFull = lazy(() => import('./GateFull'));
const Invite3DExperience = lazy(() =>
  import('../features/invite-3d/Invite3DExperience').then((m) => ({ default: m.Invite3DExperience })),
);

const TOKEN = 'safqa.gate.v1';
const EXEMPT_PATH = /^\/(auth\/|admin|privacy|terms)/;
const BOT = /bot|crawl|spider|slurp|facebookexternalhit|whatsapp|telegram|preview|lighthouse/i;

const CHECK_FALLBACK = (
  <div
    aria-busy="true"
    style={{
      minHeight: '100svh',
      display: 'grid',
      placeItems: 'center',
      background: '#0a0908',
      color: '#f4ead2',
      fontFamily: 'system-ui, sans-serif',
    }}
  >
    <p role="status" style={{ fontSize: 14, opacity: 0.85 }}>جاري التحقق…</p>
  </div>
);

export function Gate({ children }: { children: ReactNode }) {
  const [inviteActive, setInviteActive] = useState(() => isInvitePath(location.pathname));
  const skip = BOT.test(navigator.userAgent) || EXEMPT_PATH.test(location.pathname);

  const [needFull, setNeedFull] = useState(() => {
    if (skip || inviteActive) return false;
    auditLocalGateState();
    const hasToken = !!sget(TOKEN) || !!sget('safqa.access');
    const hasTemp = readTempSession() !== null;
    // Load GateFull immediately when locked, or when a temporary session needs its live countdown / re-check.
    return !hasToken || hasTemp;
  });

  // For permanent/cached tokens, verify once on idle without blocking first paint or loading Gate CSS.
  useEffect(() => {
    if (skip || inviteActive || needFull) return;
    let alive = true;
    const check = () => {
      import('../lib/auth-tokens').then(({ EDGE_URL }) => {
        const at = sget('safqa.access');
        const tok = sget(TOKEN) ?? '';
        const headers: Record<string, string> = { 'content-type': 'application/json' };
        if (at) headers.authorization = `Bearer ${at}`;
        return fetch(`${EDGE_URL}/api/gate/status`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ token: tok, fp: '' }),
          signal: AbortSignal.timeout?.(10_000),
        });
      })
        .then((r) => (r.ok ? (r.json() as Promise<{ unlocked?: boolean; expel?: string }>) : null))
        .then((j) => {
          if (!alive || !j) return;
          if (!j.unlocked || j.expel === 'restricted') setNeedFull(true);
        })
        .catch(() => { /* fail open on background blip */ });
    };
    const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void }).requestIdleCallback;
    if (ric) ric(check, { timeout: 3000 });
    else {
      const t = window.setTimeout(check, 1500);
      return () => { alive = false; clearTimeout(t); };
    }
    return () => { alive = false; };
  }, [skip, inviteActive, needFull]);

  if (inviteActive) {
    return (
      <Suspense fallback={CHECK_FALLBACK}>
        <Invite3DExperience
          onUnlocked={({ expiresAt }) => {
            try { history.replaceState(null, '', '/'); } catch { /* ignore */ }
            setInviteActive(false);
            if (expiresAt) setNeedFull(true);
            try { window.dispatchEvent(new PopStateEvent('popstate')); } catch { /* ignore */ }
          }}
        />
      </Suspense>
    );
  }
  if (skip || !needFull) return <>{children}</>;
  return <Suspense fallback={CHECK_FALLBACK}><GateFull>{children}</GateFull></Suspense>;
}
