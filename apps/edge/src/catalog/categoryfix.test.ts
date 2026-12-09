import { describe, expect, it } from 'vitest';
import { sanityCategory } from './core';

describe('sanityCategory', () => {
  it.each([
    ['HP S4000 Wireless Mouse 2.4GHz Wireless Silent', 'laptops', 'computing'],
    ['RAM LAP SAMSUNG 16G 4800MHZ', 'laptops', 'computing'],
    ["L'Avvento Backpack for Laptops and tablets up to 15.6", 'laptops', 'accessories'],
    ['Star Projector Galaxy Night Light, Birthday Gifts', 'tvs', null],
    ['Logitech K400 Plus Wireless Keyboard', 'tablets', 'computing'],
  ])('%s (%s) -> %s', (title, cur, want) => expect(sanityCategory(title, cur)).toBe(want));
  it('never touches real devices', () => {
    expect(sanityCategory('Lenovo IdeaPad Slim 3 Laptop Core i5 8GB RAM 512GB SSD', 'laptops')).toBeNull();
    expect(sanityCategory('Apple iPhone 17 Pro Max , 512 GB , 12 GB , 5G', 'phones')).toBeNull();
    expect(sanityCategory('Samsung 55 Inch 4K UHD Smart TV', 'tvs')).toBeNull();
    expect(sanityCategory('iPad Wi-Fi 128GB - Blue (A16)', 'tablets')).toBeNull();
    expect(sanityCategory('Apple iPhone 15 128GB with Case', 'phones')).toBeNull();
  });
  it('leaves legitimate networking/computing words alone', () => {
    expect(sanityCategory('Mercusys MA12N N300 Nano Wireless USB Adapter 300Mbps', 'networking')).toBeNull();
    expect(sanityCategory('TP-Link EAP245 Ceiling Mount Access Point 1 Port 1750Mbps', 'networking')).toBeNull();
    expect(sanityCategory('Skin Essentials Rose Drops Purifying Toner', 'computing')).toBeNull();
  });
  it('moves cables/mounts out of tvs and straps out of wearables', () => {
    expect(sanityCategory('Hp HDMI Cable ,5 Meter ,Black', 'tvs')).toBe('accessories');
    expect(sanityCategory('Silicone Strap 20mm For Huawei GT2 42mm - White', 'lifestyle')).toBe('accessories');
  });
  it('ignores unknown/blank input', () => {
    expect(sanityCategory('', 'laptops')).toBeNull();
    expect(sanityCategory('Mouse', null)).toBeNull();
    expect(sanityCategory('Mouse', 'accessories')).toBeNull();
  });
});
