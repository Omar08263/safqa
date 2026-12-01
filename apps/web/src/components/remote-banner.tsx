import { X } from 'lucide-react';
import { useState } from 'react';
import { flagOn, flagValue } from '../lib/remote';

/** Banner pushed from Safqa Hub (flag «banner»), dismissible per message.
 *  Rendered only from the boot-time cache so a late config fetch cannot shift the page (CLS).
 *  A newly published banner appears on the next load, once it is in localStorage. */
export function RemoteBanner() {
  const [slot] = useState(() => {
    if (!flagOn('banner', false)) return null;
    const v = flagValue<{ ar?: string; level?: string }>('banner', {});
    if (!v.ar) return null;
    try { if ((localStorage.getItem('safqa.banner.dismissed') ?? '') === v.ar) return null; } catch { /* private mode */ }
    return v;
  });
  const [gone, setGone] = useState(false);
  if (!slot || gone) return null;
  const tone = slot.level === 'warn' ? 'from-amber-500 to-red-500' : slot.level === 'deal' ? 'from-emerald-500 to-amber-400' : 'from-violet-600 to-sky-500';
  return (
    <div className={`relative z-30 bg-gradient-to-l ${tone} px-10 py-2 text-center text-sm font-bold text-white`} role="status">
      {slot.ar}
      <button type="button" aria-label="اقفل" className="absolute end-2 top-1/2 -translate-y-1/2 rounded-full p-1 hover:bg-white/20" onClick={() => { try { localStorage.setItem('safqa.banner.dismissed', slot.ar!); } catch {} setGone(true); }}><X className="h-4 w-4" /></button>
    </div>
  );
}
