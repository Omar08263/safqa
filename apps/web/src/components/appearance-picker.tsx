import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MoonStar, Palette, Sun, Type } from 'lucide-react';
import { DESIGN_IDS, DESIGNS, FONT_IDS, FONTS, PREVIEW, readBig, setBig, type DesignId, type FontId, type Mode } from '../lib/skins';
import { useAppearance } from '../lib/appearance';
import { usePrefs } from '../lib/prefs';
import { useTr } from '../lib/tr';

function Preview({ family }: { family: string }) {
  return (
    <p className="rounded-2xl border border-border bg-card px-3 py-2 text-center text-base" style={{ fontFamily: family }} dir="rtl">
      {PREVIEW}
    </p>
  );
}

export function useBig(): boolean {
  const [big, set] = useState(readBig);
  useEffect(() => { const f = () => set(readBig()); window.addEventListener('safqa:big', f); window.addEventListener('storage', f); return () => { window.removeEventListener('safqa:big', f); window.removeEventListener('storage', f); }; }, []);
  return big;
}

/** Live miniature of a design: header, card, CTA, nav — colors from the catalog, no extra CSS loaded. */
export function DesignThumb({ id, mode, on, onClick }: { id: DesignId; mode: Mode; on: boolean; onClick: () => void }) {
  const tr = useTr();
  const d = DESIGNS[id];
  const c = d[mode];
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`flex flex-col gap-1.5 rounded-2xl border p-1.5 text-start transition ${on ? 'border-primary bg-primary/10' : 'border-border bg-card hover:bg-accent'}`}
    >
      <span className="relative block overflow-hidden rounded-xl" style={{ background: c.bg, aspectRatio: '16 / 11' }} aria-hidden="true">
        <span className="flex h-[18%] items-center justify-end gap-1 px-1.5" style={{ background: c.nav, borderBottom: `1px solid ${c.line}` }}>
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: c.ink, opacity: 0.45 }} />
          <span className="h-2 w-5 rounded-full" style={{ background: `linear-gradient(90deg, ${c.cta}, ${c.cta2})` }} />
        </span>
        <span className="block px-1.5 pt-1.5">
          <span className="mb-1 block h-1.5 w-[55%] rounded-sm" style={{ background: c.ink, opacity: 0.85 }} />
          <span className="mb-1 block h-1 w-[40%] rounded-sm" style={{ background: c.ink, opacity: 0.4 }} />
          <span className="block rounded-md p-1" style={{ background: c.elev, boxShadow: `0 4px 10px -6px ${c.ink}55`, border: `1px solid ${c.line}` }}>
            <span className="mb-1 block h-6 rounded-sm" style={{ background: c.chip }} />
            <span className="mb-1 block h-1 w-[70%] rounded-sm" style={{ background: c.ink, opacity: 0.45 }} />
            <span className="block h-2.5 w-8 rounded-full" style={{ background: `linear-gradient(90deg, ${c.cta}, ${c.cta2})` }} />
          </span>
        </span>
        <span className="absolute inset-x-0 bottom-0 flex h-[16%] items-center justify-around" style={{ background: c.nav, borderTop: `1px solid ${c.line}` }}>
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: c.cta }} />
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: c.ink, opacity: 0.3 }} />
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: c.ink, opacity: 0.3 }} />
        </span>
      </span>
      <span className="px-0.5 text-[12px] leading-tight">
        <span className="block font-semibold">{d.icon} {tr(d.ar, d.en)}</span>
      </span>
    </button>
  );
}

export function DesignGallery({ compact = false }: { compact?: boolean }) {
  const tr = useTr();
  const { design, setDesign, theme, setTheme } = usePrefs();
  const [a, setA] = useAppearance();
  const pick = (id: DesignId) => { if (a.followSystem) setA({ ...a, followSystem: false }); setDesign(id); };
  return (
    <div>
      <p className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold"><Palette className="h-4 w-4 text-primary" />{tr('نظام التصميم', 'Design system')}</p>
      <p className="mb-2 text-xs text-muted">{tr('كل نظام له كروت وأزرار وخطوط وظلال وخلفية خاصة. أوبسيديان وذهب هو الافتراضي.', 'Each system has its own cards, buttons, type, shadows and backdrop. Obsidian & Gold is the default.')}</p>
      <div className={`grid gap-2 ${compact ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4'}`}>
        {DESIGN_IDS.map((id) => (
          <DesignThumb key={id} id={id} mode={theme} on={design === id} onClick={() => pick(id)} />
        ))}
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button type="button" aria-pressed={theme === 'light'} onClick={() => setTheme('light')} className={`flex items-center justify-center gap-2 rounded-2xl border px-3 py-2 text-sm ${theme === 'light' ? 'border-primary bg-primary/10 font-semibold' : 'border-border bg-card hover:bg-accent'}`}>
          <Sun className="h-4 w-4" />{tr('نهاري', 'Light')}
        </button>
        <button type="button" aria-pressed={theme === 'dark'} onClick={() => setTheme('dark')} className={`flex items-center justify-center gap-2 rounded-2xl border px-3 py-2 text-sm ${theme === 'dark' ? 'border-primary bg-primary/10 font-semibold' : 'border-border bg-card hover:bg-accent'}`}>
          <MoonStar className="h-4 w-4" />{tr('ليلي', 'Dark')}
        </button>
      </div>
      <p className="mt-1.5 text-[11px] text-muted">{tr(DESIGNS[design].blurbAr, DESIGNS[design].blurbEn)}</p>
    </div>
  );
}

export function AppearancePicker({ compact = false }: { compact?: boolean }) {
  const tr = useTr();
  const { font, setFont } = usePrefs();
  const [a, setA] = useAppearance();
  const big = useBig();
  return (
    <div className="space-y-3">
      <button type="button" role="switch" aria-checked={big} data-qa="big-mode" onClick={() => setBig(!big)}
        className={`flex w-full items-center justify-between gap-3 rounded-2xl border px-3 py-2.5 text-start text-sm ${big ? 'border-primary bg-primary/10 font-semibold' : 'border-border bg-card hover:bg-accent'}`}>
        <span><span className="block font-semibold">👓 {tr('وضع الخط الكبير (لكبار السن)', 'Large text mode (seniors)')}</span><span className="block text-muted">{tr('خط أكبر، أزرار أكبر، ومن غير حركة', 'Bigger text and buttons, no motion')}</span></span>
        <span className={`relative h-6 w-11 flex-none rounded-full transition ${big ? 'bg-primary' : 'bg-accent'}`} aria-hidden="true"><span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow ${big ? 'end-0.5' : 'start-0.5'}`} /></span>
      </button>
      <button type="button" role="switch" aria-checked={a.reduceMotion} onClick={() => setA({ ...a, reduceMotion: !a.reduceMotion })}
        className={`flex w-full items-center justify-between gap-3 rounded-2xl border px-3 py-2.5 text-start text-sm ${a.reduceMotion ? 'border-primary bg-primary/10 font-semibold' : 'border-border bg-card hover:bg-accent'}`}>
        <span><span className="block font-semibold">{tr('تقليل الحركة', 'Reduced motion')}</span><span className="block text-muted">{tr('يوقف الأنيميشن في كل التصميمات', 'Stops animation in every design')}</span></span>
        <span className={`relative h-6 w-11 flex-none rounded-full transition ${a.reduceMotion ? 'bg-primary' : 'bg-accent'}`} aria-hidden="true"><span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow ${a.reduceMotion ? 'end-0.5' : 'start-0.5'}`} /></span>
      </button>
      <DesignGallery compact={compact} />
      <div>
        <p className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold"><Type className="h-4 w-4 text-primary" />{tr('الخط', 'Font')}</p>
        <div className="grid gap-1.5">
          {FONT_IDS.map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={font === id}
              onClick={() => setFont(id)}
              className={`rounded-2xl border px-3 py-2 text-start text-sm transition ${font === id ? 'border-primary bg-primary/10 font-semibold' : 'border-border bg-card hover:bg-accent'}`}
              style={{ fontFamily: FONTS[id].family }}
            >
              {tr(FONTS[id].ar, FONTS[id].en)}
            </button>
          ))}
        </div>
        <div className="mt-2"><Preview family={FONTS[font].family} /></div>
      </div>
    </div>
  );
}

/** Header / overflow control: a compact popover with the design + font pickers. */
export function AppearanceMenu({ children }: { children?: ReactNode }) {
  const tr = useTr();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement | null>(null);
  const { design, theme } = usePrefs();
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    window.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); window.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <div className="relative" ref={box}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="grid h-9 w-9 place-items-center rounded-full hover:bg-accent"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={tr('الخط والتصميم', 'Font and design')}
        title={tr('الخط والتصميم', 'Font and design')}
      >
        {children ?? <span className="h-4 w-4 rounded-full border border-border" style={{ background: DESIGNS[design][theme].cta }} />}
      </button>
      {open ? (
        <div role="dialog" aria-label={tr('الخط والتصميم', 'Font and design')} className="absolute end-0 top-[calc(100%+8px)] z-50 max-h-[min(80vh,40rem)] w-[min(26rem,calc(100vw-2rem))] overflow-y-auto rounded-3xl border border-border bg-background p-3 shadow-lg">
          <AppearancePicker compact />
        </div>
      ) : null}
    </div>
  );
}

export type { FontId, DesignId };
