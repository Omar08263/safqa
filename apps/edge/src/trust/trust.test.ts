import { describe, expect, it } from 'vitest';
import { dimensions, looksExecutable, sniff, stillHasLocation, stripMetadata } from './media';
import { evaluate, extractUrls, personalData, priceCheck, strikeLevelFor, strikeStep, urlReputation } from './policy';

function jpegWithExif() {
  const exif = [0xff, 0xe1, 0x00, 0x10, ...'Exif'.split('').map((c) => c.charCodeAt(0)), 0, 0, 1, 2, 3, 4, 5, 6, 7, 8];
  const com = [0xff, 0xfe, 0x00, 0x06, 0x68, 0x69, 0x21, 0x21];
  const sof = [0xff, 0xc0, 0x00, 0x11, 8, 0x01, 0x00, 0x02, 0x00, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1];
  const sos = [0xff, 0xda, 0x00, 0x08, 1, 1, 0, 0, 0x3f, 0, 0x12, 0x34, 0xff, 0xd9];
  return new Uint8Array([0xff, 0xd8, ...exif, ...com, ...sof, ...sos]);
}

describe('media (step a)', () => {
  it('sniffs real types from magic bytes, not names', () => {
    expect(sniff(jpegWithExif())).toBe('image/jpeg');
    expect(sniff(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]))).toBe('image/png');
    expect(sniff(new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]))).toBe('video/mp4');
    expect(sniff(new TextEncoder().encode('<svg onload=alert(1)>xx'))).toBeNull();
  });
  it('flags disguised executables and scripts', () => {
    expect(looksExecutable(new Uint8Array([0x4d, 0x5a, 0x90, 0]))).toMatch(/EXE/);
    expect(looksExecutable(new TextEncoder().encode('PK\u0003\u0004....'))).toMatch(/ZIP/);
    expect(looksExecutable(new TextEncoder().encode('<html><script>'))).toMatch(/HTML/);
    expect(looksExecutable(jpegWithExif())).toBeNull();
  });
  it('strips EXIF/COM from JPEG and keeps the image readable', () => {
    const src = jpegWithExif();
    const out = stripMetadata('image/jpeg', src);
    expect(out.removed).toEqual(expect.arrayContaining(['EXIF', 'COM']));
    expect(out.bytes.length).toBeLessThan(src.length);
    expect(stillHasLocation('image/jpeg', out.bytes)).toBe(false);
    expect(dimensions('image/jpeg', out.bytes)).toEqual({ w: 512, h: 256 });
    expect(out.bytes[out.bytes.length - 1]).toBe(0xd9);
  });
});

describe('policy', () => {
  const base = { contactVerified: true, ageDays: 40, xp: 900, published: 4, rejected90: 0, penalties30: 0, strikes90: 0 };
  it('grants only when every criterion is met', () => {
    expect(evaluate(base).eligible).toBe(true);
    expect(evaluate({ ...base, contactVerified: false }).eligible).toBe(false);
    expect(evaluate({ ...base, ageDays: 3 }).eligible).toBe(false);
    expect(evaluate({ ...base, penalties30: 1 }).eligible).toBe(false);
    expect(evaluate({ ...base, xp: 0, published: 0 }).eligible).toBe(false);
  });
  it('strike ladder: warning → cooldown → 24h mute → revoke; ban only proposed', () => {
    expect(strikeStep(1).action).toBe('warning');
    expect(strikeStep(2)).toMatchObject({ action: 'cooldown', hours: 72 });
    expect(strikeStep(3)).toMatchObject({ action: 'mute', hours: 24 });
    expect(strikeStep(4)).toMatchObject({ action: 'revoke', proposeBan: false });
    expect(strikeStep(5)).toMatchObject({ action: 'revoke', proposeBan: true });
    expect(strikeLevelFor(0, true)).toBe(3);
    expect(strikeLevelFor(0, false)).toBe(1);
  });
  it('URL reputation', () => {
    expect(urlReputation('https://www.amazon.eg/dp/B0X').verdict).toBe('trusted');
    expect(urlReputation('https://amaz0n-eg-login.xyz/verify').verdict).toBe('malicious');
    expect(urlReputation('http://192.168.1.4/x').verdict).toBe('malicious');
    expect(urlReputation('https://bit.ly/abc').verdict).toBe('suspicious');
    expect(urlReputation('https://some-small-shop.com/p/1').verdict).toBe('unknown');
    expect(extractUrls('شوف noon.com/egypt-ar/x و https://bit.ly/zz.')).toEqual(['noon.com/egypt-ar/x', 'https://bit.ly/zz']);
  });
  it('price claims vs store data', () => {
    const ref = { price: 10000, min90: 9500, median30: 10200 };
    expect(priceCheck(9800, ref).verdict).toBe('ok');
    expect(priceCheck(5000, ref).verdict).toBe('suspicious');
    expect(priceCheck(1000, ref).verdict).toBe('fake');
    expect(priceCheck(1000, null).verdict).toBe('unverified');
  });
  it('personal data in text', () => {
    expect(personalData('كلمني 01012345678')).toContain('رقم موبايل');
    expect(personalData('كلمني ٠١٠١٢٣٤٥٦٧٨')).toContain('رقم موبايل');
    expect(personalData('السعر 12500 جنيه')).toEqual([]);
  });
});
