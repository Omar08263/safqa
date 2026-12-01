// Sound + haptics + celebration in one call per kind of action. Every function respects the sound / haptics / animations settings.
import * as Haptics from 'expo-haptics';
import { burst } from './fx-bus';
import { motionOK } from './motion';
import { type Cue, play } from './sfx';
import { getState } from './store';

const h = () => getState().settings.haptics;
const safe = (p: Promise<unknown>) => void p.catch(() => undefined);

export function tap() {
  play('tap', 0.4);
  if (h()) safe(Haptics.selectionAsync());
}
/** Tab / screen navigation. */
export function nav() {
  play('nav', 0.4);
  if (h()) safe(Haptics.selectionAsync());
}
/** Switches and checkboxes. */
export function toggle() {
  play('toggle', 0.45);
  if (h()) safe(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
}
export function success() {
  play('ok');
  if (h()) safe(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
}
export function warn() {
  play('alert');
  if (h()) safe(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning));
}
/** Something failed. */
export function fail() {
  play('no');
  if (h()) safe(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));
}
/** Added to favourites / watchlist. */
export function fav() {
  play('fav');
  if (h()) safe(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium));
  if (motionOK()) burst('hearts');
}
/** Price alert saved: little bell + confetti. */
export function alertSet() {
  play('bell');
  if (h()) safe(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
  if (motionOK()) burst('confetti');
}
/** Great deal moment (coin sound + confetti). */
export function dealWin() {
  play('coin');
  if (h()) safe(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
  if (motionOK()) burst('confetti');
}
export function remove() {
  play('del');
  if (h()) safe(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
}
export type { Cue };
