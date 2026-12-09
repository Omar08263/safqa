// One automatic popup per page load. Several features may want to greet the
// visitor on open (welcome tour, «الجديد في صفقة» player, the news story). They
// ask here first; only the first caller gets the slot, the rest simply wait for
// the next visit (they do NOT mark themselves as seen), so nothing stacks.
let claimed = false;

const modalOpen = () =>
  typeof document !== 'undefined' && !!document.querySelector('.wn-root, .cm-root, .welcome-orb, [role="dialog"][aria-modal="true"]');

/** True exactly once per page load, and only while no other modal is on screen. */
export function claimAutoPopup(): boolean {
  if (claimed || modalOpen()) return false;
  claimed = true;
  return true;
}

/** A modal that opened by itself (e.g. the first-visit tour) takes the slot. */
export function holdAutoPopup(): void {
  claimed = true;
}

/** Test hook. */
export function _resetAutoPopup(): void {
  claimed = false;
}
