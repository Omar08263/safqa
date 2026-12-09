// Price-history chart (Wave 2, 2026-12-09): uPlot (~50 KB, canvas) replaces the recharts AreaChart here.
// Why: recharts drew the dates as evenly spaced categories (a 1-day and a 3-week gap looked the same) and its
// fixed «dataMin − 100» domain showed NEGATIVE prices on cheap products. uPlot uses a real time axis, a
// stepped line (a price holds until it changes), a y-range that never goes below 0, the all-time low as a
// dashed line, and a live readout of the point under the finger/cursor (textContent only — Trusted Types safe).
import { formatEGP } from '@safqa/shared';
import { useEffect, useRef } from 'react';
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import { usePrefs } from '../lib/prefs';
import { useTr } from '../lib/tr';

const H = 240;

/** Any CSS colour → rgba() with the given alpha (via the canvas colour parser). */
function withAlpha(color: string, a: number): string {
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return color;
  ctx.fillStyle = color;
  const c = String(ctx.fillStyle);
  if (c.startsWith('#') && c.length === 7) {
    const n = Number.parseInt(c.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }
  const m = c.match(/rgba?\(([^)]+)\)/);
  if (m) { const [r, g, b] = (m[1] ?? '').split(',').map((x) => x.trim()); return `rgba(${r},${g},${b},${a})`; }
  return color;
}

/** Pure: y-range with breathing room that never dips below zero. */
export function yRange(values: number[], low?: number | null): [number, number] {
  const all = low ? [...values, low] : values;
  const min = Math.min(...all), max = Math.max(...all);
  const pad = Math.max((max - min) * 0.18, max * 0.06, 1);
  return [Math.max(0, Math.floor(min - pad)), Math.ceil(max + pad)];
}

export function SeriesChart({ series, low }: { series: { at: string; price: number }[]; low?: number | null }) {
  const { locale } = usePrefs();
  const tr = useTr();
  const box = useRef<HTMLDivElement>(null);
  const readout = useRef<HTMLParagraphElement>(null);
  const pts = series.length >= 2 ? [...series, { at: new Date().toISOString(), price: series[series.length - 1]?.price ?? 0 }] : [];
  const prices = pts.map((p) => p.price);
  const lo = prices.length ? Math.min(...prices) : 0, hi = prices.length ? Math.max(...prices) : 0;
  const dateFmt = (sec: number, long = false) => new Date(sec * 1000).toLocaleDateString(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', long ? { day: 'numeric', month: 'long', year: 'numeric' } : { day: 'numeric', month: 'short' });
  const idle = tr(`من ${formatEGP(lo, locale)} لـ ${formatEGP(hi, locale)} — المس الرسم عشان تشوف أي يوم`, `${formatEGP(lo, locale)} – ${formatEGP(hi, locale)} — touch the chart for any day`);

  // biome-ignore lint/correctness/useExhaustiveDependencies: series identity + locale fully determine the chart
  useEffect(() => {
    const el = box.current;
    if (!el || pts.length < 2) return undefined;
    const css = getComputedStyle(document.documentElement);
    const v = (n: string, f: string) => css.getPropertyValue(n).trim() || f;
    const accent = v('--accent', '#e8b33b'), muted = v('--muted', '#9a9a9a'), line = v('--line', 'rgba(127,127,127,.25)'), palm = v('--palm', '#3fb27f');
    const font = `11px ${getComputedStyle(document.body).fontFamily}`;
    const xs = pts.map((p) => Math.floor(Date.parse(p.at) / 1000));
    const ys = pts.map((p) => p.price);
    const opts: uPlot.Options = {
      width: Math.max(200, el.clientWidth),
      height: H,
      padding: [14, 22, 0, 2],
      legend: { show: false },
      cursor: { drag: { x: false, y: false }, points: { size: 9, fill: accent, stroke: accent } },
      scales: { x: { time: true }, y: { range: () => yRange(ys, low) } },
      axes: [
        { stroke: muted, font, grid: { show: false }, ticks: { show: false }, space: 64, values: (_u, vals) => vals.map((s) => dateFmt(s)) },
        { stroke: muted, font, size: 52, grid: { stroke: line, dash: [3, 3], width: 1 }, ticks: { show: false }, values: (_u, vals) => vals.map((n) => (n >= 1000 ? `${Math.round(n / 100) / 10}k` : String(Math.round(n)))) },
      ],
      series: [
        {},
        {
          stroke: accent,
          width: 2.5,
          points: { show: false },
          paths: uPlot.paths.stepped?.({ align: 1 }),
          fill: (u) => {
            const g = u.ctx.createLinearGradient(0, u.bbox.top, 0, u.bbox.top + u.bbox.height);
            g.addColorStop(0, withAlpha(accent, 0.42));
            g.addColorStop(1, withAlpha(accent, 0));
            return g;
          },
        },
      ],
      hooks: {
        draw: [
          (u) => {
            if (!low) return;
            const y = Math.round(u.valToPos(low, 'y', true));
            const { ctx } = u;
            ctx.save();
            ctx.strokeStyle = palm;
            ctx.lineWidth = devicePixelRatio;
            ctx.setLineDash([4 * devicePixelRatio, 4 * devicePixelRatio]);
            ctx.beginPath();
            ctx.moveTo(u.bbox.left, y);
            ctx.lineTo(u.bbox.left + u.bbox.width, y);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = palm;
            ctx.font = `${11 * devicePixelRatio}px ${getComputedStyle(document.body).fontFamily}`;
            // Label at the start edge of the reading direction (right in Arabic), drawn in that direction.
            const rtl = locale === 'ar';
            ctx.direction = rtl ? 'rtl' : 'ltr';
            ctx.textAlign = rtl ? 'right' : 'left';
            const x = rtl ? u.bbox.left + u.bbox.width - 6 * devicePixelRatio : u.bbox.left + 6 * devicePixelRatio;
            ctx.fillText(`${tr('أقل سعر', 'Low')} ${formatEGP(low, locale)}`, x, y - 6 * devicePixelRatio);
            ctx.restore();
          },
        ],
        setCursor: [
          (u) => {
            const i = u.cursor.idx;
            if (!readout.current) return;
            readout.current.textContent = i == null ? idle : `${formatEGP(ys[i] ?? 0, locale)} · ${dateFmt(xs[i] ?? 0, true)}`;
          },
        ],
      },
    };
    const u = new uPlot(opts, [xs, ys], el);
    const ro = new ResizeObserver(() => u.setSize({ width: Math.max(200, el.clientWidth), height: H }));
    ro.observe(el);
    return () => { ro.disconnect(); u.destroy(); };
  }, [series, low, locale]);

  if (series.length < 2) {
    return <div className="grid h-48 place-items-center rounded-2xl bg-accent/50 p-4 text-center text-sm text-muted">{tr('بدأنا نسجّل سعر المنتج ده — الرسم البياني هيظهر مع أول تغيير حقيقي في السعر 📈', 'We just started tracking this product; the chart appears with the first real price change')}</div>;
  }
  return (
    <figure className="w-full" data-qa="price-chart">
      <p ref={readout} className="t-meta mb-1 min-h-5 tabular-nums" aria-live="polite">{idle}</p>
      <div ref={box} className="safqa-uplot w-full touch-pan-y" dir="ltr" role="img" aria-label={tr(`رسم تاريخ السعر: ${idle}`, `Price history chart: ${idle}`)} style={{ height: H }} />
    </figure>
  );
}
