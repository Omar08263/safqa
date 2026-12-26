// #26 referral perks: after the invited visitor signs in, claim the invite once (server checks: new account,
// one claim per account, per-IP and monthly caps). Perks are XP (rank + badges), never cash.
import { useEffect } from 'react';
import { edge, signedInToBackend } from '../lib/edge';
import { useSession } from '../lib/session';
import { useToast } from '../fx/fx';
import { sget, sset } from '../lib/safe-storage';

const KEY = 'safqa.referral.v1';
export function ReferralClaimer() {
  const { user } = useSession(); const toast = useToast();
  useEffect(() => {
    if (!user || !signedInToBackend()) return;
    let r: { referredBy?: string; claimed?: boolean } = {};
    try { r = JSON.parse(sget(KEY) ?? '{}'); } catch { return; }
    if (!r.referredBy || r.claimed || !/^u_[a-z0-9]{8,40}$/.test(r.referredBy)) return;
    edge<{ ok: boolean; inviteeXp?: number }>('/api/v6/referral/claim', { body: { ref: r.referredBy } })
      .then((x) => { sset(KEY, JSON.stringify({ ...r, claimed: true })); if (x.ok) toast(`🎁 أهلًا بيك! خدت ${x.inviteeXp} نقطة هدية الدعوة`, 'success'); })
      .catch(() => null);
  }, [user, toast]);
  return null;
}
