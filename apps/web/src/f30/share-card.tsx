// #9 Share-image generator: a 1080×1350 card (WhatsApp status / Facebook friendly) drawn on a canvas,
// shared as a real PNG file through the Web Share API, or downloaded where sharing files isn't supported.
// Arabic is drawn with direction=rtl and the site font (IBM Plex Sans Arabic); numbers are drawn as separate
// LTR runs so «ج.م» never glues to them. No letter-spacing on Arabic.
import { ImageDown } from 'lucide-react';
import { useState } from 'react';
import { useToast } from '../fx/fx';
import { useTr } from '../lib/tr';
import { proxiedImg } from './api';

export interface ShareCardInput { title: string; price: number; oldPrice?: number | null; store: string; image?: string | null; url: string; low?: number | null }

const W = 1080, H = 1350;
const group = (n: number) => Math.round(n).toLocaleString('en-US');

function loadImg(src: string): Promise<HTMLImageElement | null> {
  return new Promise((res) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => res(null); i.src = src; setTimeout(() => res(null), 6000); });
}
function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const words = text.split(/\s+/); const lines: string[] = []; let cur = '';
  for (const w of words) { const t = cur ? `${cur} ${w}` : w; if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; if (lines.length === maxLines) break; } else cur = t; }
  if (lines.length < maxLines && cur) lines.push(cur);
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) lines[maxLines - 1] = `${lines[maxLines - 1]!.replace(/\s*\S+$/, '')} …`;
  return lines;
}
function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }

export async function drawShareCard(p: ShareCardInput): Promise<Blob> {
  const fam = '"IBM Plex Sans Arabic", "Segoe UI", Tahoma, sans-serif';
  await Promise.all(['400', '700'].map((w) => document.fonts?.load(`${w} 40px "IBM Plex Sans Arabic"`, 'صفقة').catch(() => null)));
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#F7F1E6'); g.addColorStop(1, '#EADFC9');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // glow blobs
  for (const [x, y, r, col] of [[160, 120, 380, 'rgba(201,132,10,.20)'], [960, 1250, 420, 'rgba(14,107,82,.16)']] as const) { const rg = ctx.createRadialGradient(x, y, 0, x, y, r); rg.addColorStop(0, col); rg.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H); }
  ctx.direction = 'rtl'; ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
  // brand
  ctx.fillStyle = '#161513'; ctx.font = `700 64px ${fam}`; ctx.fillText('صفقة', W - 72, 118);
  ctx.fillStyle = '#5F5A54'; ctx.font = `400 32px ${fam}`; ctx.fillText('أرخص سعر في مصر، من غير خصم وهمي', W - 72, 168);
  // photo tile
  rr(ctx, 72, 210, W - 144, 620, 48); ctx.fillStyle = '#FFFFFF'; ctx.fill();
  const img = p.image ? await loadImg(proxiedImg(p.image)) : null;
  if (img) { const s = Math.min((W - 224) / img.width, 560 / img.height); const w = img.width * s, h = img.height * s; ctx.drawImage(img, (W - w) / 2, 240 + (560 - h) / 2, w, h); }
  else { ctx.textAlign = 'center'; ctx.font = `400 220px ${fam}`; ctx.fillText('🛍️', W / 2, 600); ctx.textAlign = 'right'; }
  // discount badge
  const pct = p.oldPrice && p.oldPrice > p.price ? Math.round((1 - p.price / p.oldPrice) * 100) : 0;
  if (pct >= 3) { rr(ctx, 104, 242, 210, 92, 46); ctx.fillStyle = '#B8432F'; ctx.fill(); ctx.fillStyle = '#fff'; ctx.direction = 'ltr'; ctx.textAlign = 'center'; ctx.font = `700 52px ${fam}`; ctx.fillText(`-${pct}%`, 209, 306); ctx.direction = 'rtl'; ctx.textAlign = 'right'; }
  // title
  ctx.fillStyle = '#161513'; ctx.font = `700 50px ${fam}`;
  const lines = wrap(ctx, p.title, W - 144, 2); lines.forEach((l, i) => ctx.fillText(l, W - 72, 910 + i * 66));
  // price row: currency and number drawn as separate runs (RTL «ج.م» on the right, LTR digits to its left)
  const money = (xRight: number, y: number, n: number, numPx: number, curPx: number, weight = 700): number => {
    ctx.direction = 'rtl'; ctx.textAlign = 'right'; ctx.font = `400 ${curPx}px ${fam}`; const cw = ctx.measureText('ج.م').width; ctx.fillText('ج.م', xRight, y);
    ctx.direction = 'ltr'; ctx.font = `${weight} ${numPx}px ${fam}`; const t = group(n); ctx.fillText(t, xRight - cw - Math.round(curPx / 3), y);
    return cw + Math.round(curPx / 3) + ctx.measureText(t).width;
  };
  const py = 910 + lines.length * 66 + 70;
  ctx.fillStyle = '#0E6B52'; const used = money(W - 72, py, p.price, 96, 52);
  if (pct >= 3 && p.oldPrice) { ctx.fillStyle = '#8A847C'; ctx.direction = 'ltr'; ctx.textAlign = 'right'; ctx.font = `400 46px ${fam}`; const t = group(p.oldPrice); const ox = W - 72 - used - 36; const tw = ctx.measureText(t).width; ctx.fillText(t, ox, py - 8); ctx.fillRect(ox - tw, py - 24, tw, 4); }
  // store + lowest seen
  ctx.direction = 'rtl'; ctx.textAlign = 'right'; ctx.fillStyle = '#5F5A54'; ctx.font = `400 38px ${fam}`;
  ctx.fillText(`في ${p.store}`, W - 72, py + 70);
  if (p.low && p.low > 0) { const lbl = 'أقل سعر شوفناه:'; ctx.fillText(lbl, W - 72, py + 126); const lw = ctx.measureText(lbl).width; money(W - 72 - lw - 16, py + 126, p.low, 38, 34, 400); }
  // footer link
  rr(ctx, 72, H - 132, W - 144, 84, 42); ctx.fillStyle = '#161513'; ctx.fill();
  ctx.fillStyle = '#F7C55A'; ctx.direction = 'ltr'; ctx.textAlign = 'center'; ctx.font = `700 36px ${fam}`;
  ctx.fillText(p.url.replace(/^https?:\/\//, ''), W / 2, H - 78);
  return await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('canvas'))), 'image/png'));
}

export function ShareImageButton({ input, className = '' }: { input: ShareCardInput; className?: string }) {
  const tr = useTr(); const toast = useToast(); const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const blob = await drawShareCard(input);
      const file = new File([blob], 'safqa-deal.png', { type: 'image/png' });
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
      if (nav.canShare?.({ files: [file] })) await nav.share({ files: [file], text: `${input.title}\n${input.url}` }).catch(() => null);
      else { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'safqa-deal.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); toast(tr('الصورة اتحمّلت — ابعتها على واتساب أو فيسبوك', 'Image downloaded — post it on WhatsApp or Facebook'), 'success'); }
    } catch { toast(tr('مقدرناش نعمل الصورة — جرّب تاني', 'Could not make the image'), 'error'); }
    setBusy(false);
  };
  return (
    <button type="button" onClick={() => void go()} disabled={busy} data-qa="share-image" className={`press inline-flex items-center gap-2 rounded-full border border-border bg-card px-4 py-3 font-bold ${className}`}>
      <ImageDown className="h-4 w-4" />{busy ? tr('بنجهّز الصورة…', 'Making image…') : tr('صورة للمشاركة', 'Share image')}
    </button>
  );
}
