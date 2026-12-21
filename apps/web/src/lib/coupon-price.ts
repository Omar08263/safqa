// Calculates effective product price after applying a store coupon.
export interface StoreCoupon {
  code: string;
  kind: 'percent' | 'fixed';
  value: number;
  maxDiscountEgp?: number;
  minSpendEgp?: number;
}

export function priceAfterCoupon(
  priceEgp: number,
  coupon: StoreCoupon | null | undefined,
): { finalPrice: number; savings: number; applied: boolean } {
  const price = Math.max(0, Number(priceEgp) || 0);
  if (!coupon || !coupon.value || coupon.value <= 0) {
    return { finalPrice: price, savings: 0, applied: false };
  }
  if (coupon.minSpendEgp && price < coupon.minSpendEgp) {
    return { finalPrice: price, savings: 0, applied: false };
  }
  let discount = coupon.kind === 'percent' ? (price * coupon.value) / 100 : coupon.value;
  if (coupon.maxDiscountEgp && coupon.maxDiscountEgp > 0) {
    discount = Math.min(discount, coupon.maxDiscountEgp);
  }
  discount = Math.min(price, Math.round(discount));
  return { finalPrice: Math.max(0, Math.round(price - discount)), savings: discount, applied: discount > 0 };
}
