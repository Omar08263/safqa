// Step (a) of the upload pipeline: real file type from magic bytes, size caps, and metadata stripping.
// Pure functions (no env) so they are unit-tested. Nothing here decodes pixels: metadata blocks are removed
// structurally (JPEG APPn/COM segments, PNG text/eXIf chunks, WebP EXIF/XMP chunks, MP4 GPS atoms).

export type Sniffed = 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif' | 'video/mp4' | 'video/webm' | null;

export function sniff(b: Uint8Array): Sniffed {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'image/webp';
  if (ascii(b, 0, 6) === 'GIF87a' || ascii(b, 0, 6) === 'GIF89a') return 'image/gif';
  if (ascii(b, 4, 4) === 'ftyp') return 'video/mp4';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'video/webm';
  return null;
}
function ascii(b: Uint8Array, at: number, n: number) {
  let s = '';
  for (let i = at; i < at + n && i < b.length; i++) s += String.fromCharCode(b[i]!);
  return s;
}
/** Executables / archives / scripts disguised with an image name are rejected outright (rule 2.3). */
export function looksExecutable(b: Uint8Array): string | null {
  if (b[0] === 0x4d && b[1] === 0x5a) return 'Windows EXE';
  if (b[0] === 0x7f && ascii(b, 1, 3) === 'ELF') return 'ELF binary';
  if (ascii(b, 0, 4) === 'PK\u0003\u0004') return 'ZIP/APK archive';
  if (ascii(b, 0, 2) === '#!') return 'script';
  const head = ascii(b, 0, Math.min(b.length, 512)).toLowerCase();
  if (/<script|<\?php|<html|<svg/.test(head)) return 'HTML/SVG/script';
  return null;
}

export interface StripResult { bytes: Uint8Array; removed: string[] }

export function stripMetadata(type: Sniffed, b: Uint8Array): StripResult {
  if (type === 'image/jpeg') return stripJpeg(b);
  if (type === 'image/png') return stripPng(b);
  if (type === 'image/webp') return stripWebp(b);
  if (type === 'video/mp4') return stripMp4Gps(b);
  return { bytes: b, removed: [] };
}

function stripJpeg(b: Uint8Array): StripResult {
  const out: Uint8Array[] = [b.subarray(0, 2)];
  const removed: string[] = [];
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) break; // corrupt → keep the rest as is
    const m = b[i + 1]!;
    if (m === 0xd9) { out.push(b.subarray(i, i + 2)); i += 2; break; }
    if (m === 0xda) { out.push(b.subarray(i)); i = b.length; break; } // start of scan: pixel data follows
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { out.push(b.subarray(i, i + 2)); i += 2; continue; }
    const len = (b[i + 2]! << 8) | b[i + 3]!;
    const seg = b.subarray(i, i + 2 + len);
    // APP1 (EXIF/XMP, holds GPS), APP2..APP15 except ICC (APP2 "ICC_PROFILE" keeps colours right), APP13 (IPTC), COM.
    const isIcc = m === 0xe2 && ascii(b, i + 4, 11) === 'ICC_PROFILE';
    const drop = (m === 0xe1) || (m >= 0xe3 && m <= 0xef) || (m === 0xe2 && !isIcc) || m === 0xfe;
    if (drop) removed.push(m === 0xe1 ? (ascii(b, i + 4, 4) === 'Exif' ? 'EXIF' : 'XMP') : m === 0xed ? 'IPTC' : m === 0xfe ? 'COM' : `APP${m - 0xe0}`);
    else out.push(seg);
    i += 2 + len;
  }
  if (i < b.length) out.push(b.subarray(i));
  return { bytes: concat(out), removed: [...new Set(removed)] };
}

function stripPng(b: Uint8Array): StripResult {
  const out: Uint8Array[] = [b.subarray(0, 8)];
  const removed: string[] = [];
  let i = 8;
  while (i + 12 <= b.length) {
    const len = ((b[i]! << 24) >>> 0) + (b[i + 1]! << 16) + (b[i + 2]! << 8) + b[i + 3]!;
    const type = ascii(b, i + 4, 4);
    const end = i + 12 + len;
    if (end > b.length) { out.push(b.subarray(i)); break; }
    if (['tEXt', 'iTXt', 'zTXt', 'eXIf', 'tIME'].includes(type)) removed.push(type);
    else out.push(b.subarray(i, end));
    i = end;
    if (type === 'IEND') break;
  }
  return { bytes: concat(out), removed: [...new Set(removed)] };
}

function stripWebp(b: Uint8Array): StripResult {
  const out: Uint8Array[] = [];
  const removed: string[] = [];
  let i = 12;
  while (i + 8 <= b.length) {
    const type = ascii(b, i, 4);
    const len = b[i + 4]! | (b[i + 5]! << 8) | (b[i + 6]! << 16) | ((b[i + 7]! << 24) >>> 0);
    const end = i + 8 + len + (len & 1);
    if (type === 'EXIF' || type === 'XMP ') removed.push(type.trim());
    else {
      const chunk = b.slice(i, Math.min(end, b.length));
      if (type === 'VP8X' && chunk.length > 8) chunk[8] = chunk[8]! & ~0x0c; // clear EXIF (0x08) + XMP (0x04) flags
      out.push(chunk);
    }
    i = end;
  }
  const body = concat(out);
  const head = new Uint8Array(12);
  head.set(b.subarray(0, 12));
  const size = body.length + 4;
  head[4] = size & 0xff; head[5] = (size >> 8) & 0xff; head[6] = (size >> 16) & 0xff; head[7] = (size >>> 24) & 0xff;
  return { bytes: concat([head, body]), removed: [...new Set(removed)] };
}

/** MP4: blank the payload of GPS atoms (©xyz, loci) in place — size and offsets stay valid. */
function stripMp4Gps(b: Uint8Array): StripResult {
  const out = b.slice();
  const removed: string[] = [];
  const pats: [number[], string][] = [[[0xa9, 0x78, 0x79, 0x7a], '©xyz'], [[0x6c, 0x6f, 0x63, 0x69], 'loci']];
  for (const [p, name] of pats) {
    for (let i = 4; i + 4 < out.length; i++) {
      if (out[i] !== p[0] || out[i + 1] !== p[1] || out[i + 2] !== p[2] || out[i + 3] !== p[3]) continue;
      const size = ((out[i - 4]! << 24) >>> 0) + (out[i - 3]! << 16) + (out[i - 2]! << 8) + out[i - 1]!;
      if (size < 8 || size > 4096 || i - 4 + size > out.length) continue;
      out.fill(0, i + 4, i - 4 + size);
      removed.push(name);
    }
  }
  return { bytes: out, removed: [...new Set(removed)] };
}

/** Image dimensions straight from the header (no decode). */
export function dimensions(type: Sniffed, b: Uint8Array): { w: number; h: number } | null {
  if (type === 'image/png' && b.length > 24) return { w: (b[16]! << 24 | b[17]! << 16 | b[18]! << 8 | b[19]!) >>> 0, h: (b[20]! << 24 | b[21]! << 16 | b[22]! << 8 | b[23]!) >>> 0 };
  if (type === 'image/gif') return { w: b[6]! | (b[7]! << 8), h: b[8]! | (b[9]! << 8) };
  if (type === 'image/jpeg') {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1]!;
      const len = (b[i + 2]! << 8) | b[i + 3]!;
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { h: (b[i + 5]! << 8) | b[i + 6]!, w: (b[i + 7]! << 8) | b[i + 8]! };
      i += 2 + len;
    }
  }
  if (type === 'image/webp' && b.length > 30) {
    const t = ascii(b, 12, 4);
    if (t === 'VP8X') return { w: 1 + (b[24]! | (b[25]! << 8) | (b[26]! << 16)), h: 1 + (b[27]! | (b[28]! << 8) | (b[29]! << 16)) };
    if (t === 'VP8 ') return { w: (b[26]! | (b[27]! << 8)) & 0x3fff, h: (b[28]! | (b[29]! << 8)) & 0x3fff };
    if (t === 'VP8L') { const v = b[21]! | (b[22]! << 8) | (b[23]! << 16) | (b[24]! << 24); return { w: (v & 0x3fff) + 1, h: ((v >> 14) & 0x3fff) + 1 }; }
  }
  return null;
}

/** True when the file still carries GPS/EXIF after stripping (defence in depth: the pipeline rejects it). */
export function stillHasLocation(type: Sniffed, b: Uint8Array): boolean {
  if (type === 'image/jpeg') { const s = stripJpeg(b); return s.removed.includes('EXIF'); }
  if (type === 'image/png') return stripPng(b).removed.includes('eXIf');
  if (type === 'image/webp') return stripWebp(b).removed.includes('EXIF');
  return false;
}

function concat(parts: Uint8Array[]) {
  const n = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
