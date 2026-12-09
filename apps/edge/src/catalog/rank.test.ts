import { describe, expect, it } from 'vitest';
import { normAr, normQuery } from './core';
import { rankByRelevance } from './rank';

const r = (title: string, title_ar = '', brand = '') => ({
  title,
  title_ar,
  brand,
  id: title,
});

describe('Arabic folding', () => {
  it('folds hamza/alef, ya, ta marbuta, digits and tashkeel', () => {
    expect(normAr('آيفون ١٥ برو')).toBe('ايفون 15 برو');
    expect(normAr('شاشة سامسونج')).toBe('شاشه سامسونج');
    expect(normAr('مُكَيِّف')).toBe('مكيف');
    expect(normAr('على ۲۰')).toBe('علي 20');
    expect(normQuery('أيفون ١٥')).toBe('iphone 15');
  });
});

describe('rankByRelevance', () => {
  it('puts the phone before accessories for «ايفون 15»', () => {
    const rows = [
      r('Silicone case for iPhone 15 Pro Max'),
      r('Apple iPhone 15 128GB', 'ابل ايفون 15'),
      r('Samsung Galaxy S24'),
    ];
    const out = rankByRelevance(rows, 'ايفون ١٥');
    expect(out[0]?.title).toBe('Apple iPhone 15 128GB');
    expect(out).toHaveLength(3);
    expect(new Set(out.map((x) => x.id)).size).toBe(3);
  });
  it('tolerates one typo and Arabic spelling variants', () => {
    const rows = [
      r('LG Smart TV 55'),
      r('Samsung Galaxy A55', 'سامسونج جالاكسي'),
      r('Xiaomi Redmi 13'),
    ];
    expect(rankByRelevance(rows, 'سامسونغ جالكسي')[0]?.title).toBe(
      'Samsung Galaxy A55',
    );
    expect(rankByRelevance(rows, 'xiaomi redmo')[0]?.title).toBe(
      'Xiaomi Redmi 13',
    );
  });
  it('never drops rows and is a no-op for empty queries', () => {
    const rows = [r('a'), r('b')];
    expect(rankByRelevance(rows, '')).toBe(rows);
    expect(rankByRelevance(rows, 'zzzz qqq').map((x) => x.id)).toEqual([
      'a',
      'b',
    ]);
  });
});

describe('real-world ordering (live «iphone 15» results, 2026-12-09)', () => {
  it('ranks the phone over «for iPhone 15» accessories and headphones', () => {
    const rows = [
      r(
        'USB C Headphones Wired for iPhone 18 17 16 15, iPad, Mac, Earbuds Type C',
      ),
      r(
        'FOX-EG Leather Wallet Strong Magnetic Leather Card Wallet with Mag-Safe Compatible iPhone 15',
      ),
      r('UGREEN for iPhone 15 Pro Max 6.7 inch With Easy Install Kit'),
      r('Apple iPhone 15 Pro Max 256GB Natural Titanium'),
      r('iPhone 15 128GB Black', 'ايفون 15'),
    ];
    const out = rankByRelevance(rows, 'iphone 15').map((x) => x.title);
    expect(out.slice(0, 2).sort()).toEqual([
      'Apple iPhone 15 Pro Max 256GB Natural Titanium',
      'iPhone 15 128GB Black',
    ]);
  });
});
