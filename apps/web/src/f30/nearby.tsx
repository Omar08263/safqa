// #21 Nearby branches map: real branch locations from OpenStreetMap (Overpass API, on demand only) for the chains
// Safqa tracks, drawn on OSM tiles without any map library. Prices shown are the chain's ONLINE prices; the page
// says so — branch prices can differ. Location never leaves the browser except as the Overpass bounding box.
import { Link } from '@tanstack/react-router';
import { LocateFixed, MapPin, Minus, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { PageHeader } from '../fx/fx';
import { useTr } from '../lib/tr';

const CHAINS: { slug: string; ar: string; re: RegExp }[] = [
  { slug: 'btech', ar: 'بي.تك', re: /b\.?\s?-?tech|بي\.?\s?تك|بى\.?\s?تك/i },
  { slug: '2b', ar: 'تو بي', re: /^2b\b|\b2b egypt|تو بي/i },
  { slug: 'raya', ar: 'راية شوب', re: /raya|راية|رايه/i },
  { slug: 'tradeline', ar: 'تريدلاين', re: /tradeline|تريد\s?لاين/i },
  { slug: 'sigma', ar: 'سيجما', re: /sigma|سيجما/i },
  { slug: 'compumarts', ar: 'كمبيومارتس', re: /compumarts?|كمبيو\s?مارت/i },
  { slug: 'elbadr', ar: 'البدر جروب', re: /el\s?badr|البدر/i },
  { slug: 'kimo', ar: 'كيمو', re: /kimo|كيمو/i },
  { slug: 'elaraby', ar: 'العربي', re: /el\s?araby|العربي/i },
];
interface Branch { id: number; lat: number; lon: number; name: string; slug: string; chain: string; addr?: string }

const lon2x = (lon: number, z: number) => ((lon + 180) / 360) * 2 ** z * 256;
const lat2y = (lat: number, z: number) => { const r = (lat * Math.PI) / 180; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z * 256; };
export function matchChain(name: string): (typeof CHAINS)[number] | null { return CHAINS.find((c) => c.re.test(name)) ?? null; }

async function overpass(lat: number, lon: number, km = 8): Promise<Branch[]> {
  const d = km / 111; const bbox = `${lat - d},${lon - d * 1.2},${lat + d},${lon + d * 1.2}`;
  const q = `[out:json][timeout:20];(nwr["shop"~"electronics|mobile_phone|computer|appliance|hifi"](${bbox}););out center 300;`;
  const r = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: new URLSearchParams({ data: q }) });
  if (!r.ok) throw new Error(`Overpass ${r.status}`);
  const j = (await r.json()) as { elements: { id: number; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> }[] };
  const out: Branch[] = [];
  for (const e of j.elements) {
    const t = e.tags ?? {}; const name = t['name:ar'] || t.name || t.brand || '';
    const c = matchChain(`${t.brand ?? ''} ${t.name ?? ''} ${t['name:en'] ?? ''} ${t['name:ar'] ?? ''}`);
    const la = e.lat ?? e.center?.lat, lo = e.lon ?? e.center?.lon;
    if (!c || la == null || lo == null) continue;
    out.push({ id: e.id, lat: la, lon: lo, name: name || c.ar, slug: c.slug, chain: c.ar, addr: [t['addr:street'], t['addr:city']].filter(Boolean).join('، ') || undefined });
  }
  return out;
}
const km = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => { const R = 6371, dLa = ((b.lat - a.lat) * Math.PI) / 180, dLo = ((b.lon - a.lon) * Math.PI) / 180; const h = Math.sin(dLa / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };

export function NearbyPage() {
  const tr = useTr();
  const [me, setMe] = useState<{ lat: number; lon: number } | null>(null);
  const [z, setZ] = useState(13);
  const [list, setList] = useState<Branch[] | null>(null);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [sel, setSel] = useState<number | null>(null);
  const W = 720, H = 440;
  const locate = (fallback?: { lat: number; lon: number }) => {
    setErr(''); setBusy(true);
    const go = async (p: { lat: number; lon: number }) => { setMe(p); try { setList((await overpass(p.lat, p.lon)).sort((a, b) => km(p, a) - km(p, b))); } catch (e) { setErr(tr(`مقدرناش نجيب الفروع من OpenStreetMap دلوقتي (${(e as Error).message}) — جرّب تاني بعد شوية`, 'Could not load branches from OpenStreetMap')); } setBusy(false); };
    if (fallback) { void go(fallback); return; }
    if (!navigator.geolocation) { setErr(tr('المتصفح مش بيدعم تحديد المكان', 'No geolocation')); setBusy(false); return; }
    navigator.geolocation.getCurrentPosition((p) => void go({ lat: p.coords.latitude, lon: p.coords.longitude }), () => { setErr(tr('محتاجين إذن الموقع — أو اختار مدينة تحت', 'Location permission needed — or pick a city')); setBusy(false); }, { timeout: 10000, maximumAge: 600000 });
  };
  const tiles = useMemo(() => {
    if (!me) return [];
    const cx = lon2x(me.lon, z), cy = lat2y(me.lat, z); const x0 = cx - W / 2, y0 = cy - H / 2; const out = [];
    for (let tx = Math.floor(x0 / 256); tx <= Math.floor((x0 + W) / 256); tx++) for (let ty = Math.floor(y0 / 256); ty <= Math.floor((y0 + H) / 256); ty++) out.push({ k: `${z}/${tx}/${ty}`, left: tx * 256 - x0, top: ty * 256 - y0 });
    return out;
  }, [me, z]);
  const pos = (b: { lat: number; lon: number }) => me ? { left: lon2x(b.lon, z) - (lon2x(me.lon, z) - W / 2), top: lat2y(b.lat, z) - (lat2y(me.lat, z) - H / 2) } : { left: 0, top: 0 };
  const cities = [{ ar: 'القاهرة', lat: 30.0444, lon: 31.2357 }, { ar: 'الجيزة', lat: 30.0131, lon: 31.2089 }, { ar: 'إسكندرية', lat: 31.2001, lon: 29.9187 }, { ar: 'مدينة نصر', lat: 30.0561, lon: 31.3301 }, { ar: 'المنصورة', lat: 31.0409, lon: 31.3785 }];
  return (
    <div className="space-y-4">
      <PageHeader icon={<MapPin className="h-6 w-6" />} kicker={tr('فروع قريبة', 'Nearby branches')} title={tr('خريطة فروع المتاجر حواليك 🗺️', 'Store branches near you 🗺️')} lede={tr('أماكن فروع المتاجر اللي صفقة بتتابع أسعارها، من خريطة OpenStreetMap المفتوحة. الأسعار اللي هتشوفها هي أسعار الأونلاين — سعر الفرع ممكن يختلف.', 'Branches of the chains Safqa tracks, from OpenStreetMap. Prices shown are online prices — branch prices can differ.')}>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={() => locate()} disabled={busy} className="press inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 font-bold text-primary-foreground"><LocateFixed className="h-4 w-4" />{busy ? tr('بندوّر…', 'Searching…') : tr('استخدم مكاني', 'Use my location')}</button>
          {cities.map((c) => <button key={c.ar} type="button" onClick={() => locate(c)} disabled={busy} className="press rounded-full border border-border bg-card px-3 py-2 text-sm font-bold">{c.ar}</button>)}
        </div>
      </PageHeader>
      {err ? <p className="rounded-2xl bg-amber-500/10 p-3 text-sm">{err}</p> : null}
      {me ? (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="relative mx-auto w-full max-w-[720px] overflow-hidden rounded-3xl border border-border bg-accent" style={{ aspectRatio: `${W} / ${H}` }} dir="ltr" data-qa="nearby-map">
            <div className="absolute left-0 top-0 origin-top-left" style={{ width: W, height: H, transform: 'scale(var(--map-s,1))' }} ref={(el) => { if (el?.parentElement) el.style.setProperty('--map-s', String(el.parentElement.clientWidth / W)); }}>
              {tiles.map((t) => <img key={t.k} src={`https://tile.openstreetmap.org/${t.k}.png`} alt="" width={256} height={256} className="absolute max-w-none select-none" style={{ left: t.left, top: t.top }} referrerPolicy="strict-origin-when-cross-origin" draggable={false} decoding="async" />)}
              <span className="absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-blue-600 shadow" style={pos(me)} aria-label={tr('مكانك', 'You')} />
              {list?.map((b) => { const p = pos(b); if (p.left < -10 || p.top < -10 || p.left > W + 10 || p.top > H + 10) return null; return (
                <button key={b.id} type="button" onClick={() => setSel(b.id)} className={`absolute -translate-x-1/2 -translate-y-full text-2xl ${sel === b.id ? 'z-10 scale-125' : ''}`} style={p} aria-label={b.name}>📍</button>
              ); })}
            </div>
            <div className="absolute end-2 top-2 flex flex-col gap-1">
              <button type="button" onClick={() => setZ(Math.min(16, z + 1))} className="grid h-9 w-9 place-items-center rounded-full bg-card shadow" aria-label={tr('قرّب', 'Zoom in')}><Plus className="h-4 w-4" /></button>
              <button type="button" onClick={() => setZ(Math.max(11, z - 1))} className="grid h-9 w-9 place-items-center rounded-full bg-card shadow" aria-label={tr('بعّد', 'Zoom out')}><Minus className="h-4 w-4" /></button>
            </div>
            <p className="absolute bottom-0 start-0 bg-card/80 px-2 text-xs">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="underline">OpenStreetMap</a> contributors</p>
          </div>
          <div className="space-y-2">
            <p className="font-bold">{list ? tr(`لقينا ${list.length} فرع في حدود 8 كم`, `${list.length} branches within 8 km`) : tr('بنحمّل…', 'Loading…')}</p>
            {list && !list.length ? <p className="t-meta">{tr('مفيش فروع متسجلة على OpenStreetMap قريب منك للمتاجر دي.', 'No mapped branches nearby for these chains.')}</p> : null}
            <ul className="max-h-[440px] space-y-2 overflow-y-auto">
              {list?.slice(0, 40).map((b) => (
                <li key={b.id} className={`rounded-2xl border p-3 ${sel === b.id ? 'border-primary bg-primary/5' : 'border-border bg-card'}`} onMouseEnter={() => setSel(b.id)}>
                  <p className="font-bold">{b.name}</p>
                  <p className="t-meta">{b.chain} · <bdi className="num">{km(me, b).toFixed(1)}</bdi> {tr('كم', 'km')}{b.addr ? ` · ${b.addr}` : ''}</p>
                  <div className="mt-2 flex flex-wrap gap-2 text-sm">
                    <Link to="/search" search={{ store: b.slug } as never} className="press rounded-full bg-accent px-3 py-1 font-bold">{tr(`أسعار ${b.chain} أونلاين`, 'Online prices')}</Link>
                    <a href={`https://www.openstreetmap.org/?mlat=${b.lat}&mlon=${b.lon}#map=18/${b.lat}/${b.lon}`} target="_blank" rel="noopener noreferrer" className="press rounded-full border border-border px-3 py-1 font-bold">{tr('الاتجاهات', 'Directions')}</a>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}
    </div>
  );
}
