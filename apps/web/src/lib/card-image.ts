// Card image source with a two-step fallback (2026-12-17):
//   smaller copy (imgSmall, e.g. WordPress -300x300) → normal card URL (imgSrc) → placeholder.
// URLs that failed are remembered for the session, so a re-mounted card shows the placeholder
// immediately instead of requesting the broken image again.
import { useState } from 'react';
import { imgFailed, imgSmall, imgSrc, markImgFailed } from './early';

export function useCardImage(src?: string | null, w = 400) {
  const full = imgSrc(src, w);
  const small = imgSmall(src, w);
  const [, bump] = useState(0);
  const pick = (): string | null => {
    if (small && small !== full && !imgFailed(small)) return small;
    if (full && !imgFailed(full)) return full;
    return null;
  };
  const url = pick();
  const onError = () => { markImgFailed(url); bump((n) => n + 1); };
  return { url, onError };
}
