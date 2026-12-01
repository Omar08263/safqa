import { confetti } from './fx';
import { sparkle } from './premium';
import { type Cue, feedback } from '../lib/sound';

/** One call for a real win (saved alert, great deal): confetti or sparkle + a matching sound + haptic. Respects calm / sound / haptic settings. */
export function celebrate(kind: 'alert' | 'deal' | 'fav', at?: { x: number; y: number }) {
  const cue: Cue = kind === 'alert' ? 'alert-set' : kind === 'deal' ? 'deal' : 'fav';
  feedback(cue, 'success');
  if (kind === 'fav' && at) sparkle(at.x, at.y, 10);
  else confetti({ x: at?.x, y: at?.y, count: kind === 'deal' ? 110 : 60 });
}
