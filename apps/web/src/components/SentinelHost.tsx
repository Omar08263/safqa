// Global Sentinel Host — mounts once at app root & inside Gate so AI Specialist Verification
// and Instant Violation Enforcement Screens appear immediately anywhere in the site/app.
import { useEffect, useState } from 'react';
import { checkSentinelStatus, onSentinelDecision, type SentinelDecision } from '../lib/sentinel';
import { SentinelModal } from './SentinelModal';
import { ViolationScreen } from './ViolationScreen';

export function SentinelHost() {
  const [decision, setDecision] = useState<SentinelDecision | null>(null);

  useEffect(() => {
    const off = onSentinelDecision(setDecision);
    void checkSentinelStatus();
    return off;
  }, []);

  if (!decision || decision.action === 'allow') return null;
  if (decision.action === 'ai_verify') return <SentinelModal decision={decision} />;
  return <ViolationScreen decision={decision} />;
}
