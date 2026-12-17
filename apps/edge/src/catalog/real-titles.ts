// 2026-12-17: some Amazon.eg listings carry only the category word as their title («HEADPHONES»), so the
// «فهمت قصدك» results showed four different products (neckband, Lightning earbuds, open-ear clip…) all named
// "HEADPHONES". These are the same ASINs' real product names as published by Amazon for that exact ASIN
// (amazon.com / amazon.com.au listing title), verified 2026-12-17. Applied only when the stored title is the
// bare generic word, so a later real title from the store always wins. No lookups at request time.
const ASIN_TITLES: Record<string, string> = {
  B0DFY7C98Y:
    'Wired Earphones for iPhone Earbuds with Lightning Connector Plug&Play Built-in Microphone & Remote Control Headsets Compatible with iPhone 14/13/12/11/XR/XS/X/8/SE/Pro/Pro Max Ear Buds Corded Headsets',
  B0BS5P4PYS:
    'KLOKOL Bluetooth Headphones Neckband 20Hrs Playtime V5.0 Wireless Headset Sport Noise Cancelling Earbuds w/Mic for Gym Running Compatible with iPhone Samsung Android (Black)',
  B0CTJQ57C9:
    'truefree O1 Open Ear Headphones Bluetooth 5.3 Wireless Open Ear Earbuds with 16.2mm Driver, Immersive Stereo Sound, Noise-Cancellation Mic for Clear Calls, 45H Playtime, for Sports Workout',
  B0DJXMQM9J:
    'SoundPEATS PearlClip Pro - Open Ear Clip-on Earbuds - Black | Bluetooth 6.0 LDAC Hi-Res Spatial Sound Comfortable for Sports Workout,12mm Drivers,24H Playtime Fast Charge, IPX5',
  B0CM3GGZDZ:
    'TRUTHEAR x Crinacle Zero: RED Dual Dynamic Drivers in-Ear Headphone Gaming Earbuds HiFi Wired Earbuds',
  B0BB7BQ4ZW:
    'TOZO A2 Mini Wireless Earbuds, Ultra Lightweight Bluetooth 5.3 Headphones | Comfortable Fit Ear buds, Clear Calls with Built-in Mic, Immersive Premium Sound, 20H Playtime, in Ear Headset, White',
};
const GENERIC = new Set([
  'HEADPHONES',
  'HEADPHONE',
  'EARBUDS',
  'TABLET_COMPUTER',
]);
// biome-ignore lint/suspicious/noExplicitAny: D1 rows.
export function realTitle<T extends Record<string, any>>(r: T): T {
  const t = String(r.title ?? '')
    .trim()
    .toUpperCase();
  if (!GENERIC.has(t)) return r;
  const urls = [
    r.url,
    ...(() => {
      try {
        const o =
          typeof r.offers === 'string' ? JSON.parse(r.offers) : r.offers;
        return Array.isArray(o) ? o.map((x: { u?: string }) => x?.u) : [];
      } catch {
        return [];
      }
    })(),
  ];
  for (const u of urls) {
    const m =
      /amazon\.[a-z.]+\/(?:[^/]+\/)?(?:dp|gp\/product)\/([A-Z0-9]{10})/i.exec(
        String(u ?? ''),
      );
    const real = m?.[1] ? ASIN_TITLES[m[1].toUpperCase()] : undefined;
    if (real)
      return {
        ...r,
        title: real,
        title_ar:
          r.title_ar && !GENERIC.has(String(r.title_ar).trim().toUpperCase())
            ? r.title_ar
            : null,
      };
  }
  return r;
}
