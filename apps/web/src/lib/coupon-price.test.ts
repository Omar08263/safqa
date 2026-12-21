import { describe, expect, it } from 'vitest';
import { priceAfterCoupon } from './coupon-price';

describe('priceAfterCoupon', () => {
  it('applies percentage coupon with max cap', () => {
    const r = priceAfterCoupon(2000, { code: 'SAVE15', kind: 'percent', value: 15, maxDiscountEgp: 200 });
    expect(r).toEqual({ finalPrice: 1800, savings: 200, applied: true });
  });

  it('skips coupon below minSpendEgp', () => {
    const r = priceAfterCoupon(400, { code: 'BIG', kind: 'fixed', value: 100, minSpendEgp: 500 });
    expect(r).toEqual({ finalPrice: 400, savings: 0, applied: false });
  });

  it('never drops below zero', () => {
    const r = priceAfterCoupon(50, { code: 'HUGE', kind: 'fixed', value: 200 });
    expect(r).toEqual({ finalPrice: 0, savings: 50, applied: true });
  });
});
