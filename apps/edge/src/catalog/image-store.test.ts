import { describe, expect, it } from 'vitest';
import { HUNTER_ONLY, imageStore, MAX_SANE_PRICE, STORE_NAMES, storeFromHost } from './api';

describe('imageStore (whose photo is this?)', () => {
  it('maps Shopify shop file ids to stores', () => {
    expect(imageStore('https://cdn.shopify.com/s/files/1/0622/7050/5109/files/x.jpg?v=1')).toBe('compumarts');
    expect(imageStore('https://cdn.shopify.com/s/files/1/0554/5594/0776/products/y.jpg')).toBe('kimo');
    expect(imageStore('https://cdn.shopify.com/s/files/1/0647/8000/9538/files/z.webp')).toBe('tradeline');
  });
  it('maps store image hosts', () => {
    expect(imageStore('https://eg.jumia.is/unsafe/fit-in/500x500/a.jpg')).toBe('jumia');
    expect(imageStore('https://prod-fastly.rayashop.com/a.png')).toBe('raya');
    expect(imageStore('https://api.sigma-computer.com/a.png')).toBe('sigma');
    expect(imageStore('https://2b.com.eg/media/a.jpg')).toBe('2b');
  });
  it('is null when unknown', () => {
    expect(imageStore(null)).toBeNull();
    expect(imageStore('https://example.com/a.jpg')).toBeNull();
    expect(imageStore('not a url')).toBeNull();
  });
  it('rejects placeholder prices', () => expect(MAX_SANE_PRICE).toBe(1_000_000));
});

describe('quick-win stores are registered (hunter sink answers unknown_store otherwise)', () => {
  it('maps every quick-win host to its hunter store id', () => {
    for (const [host, id] of [['www.dream2000.com', 'dream2000'], ['homzmart.com', 'homzmart'], ['egyptlaptop.com', 'egyptlaptop'], ['www.raneen.com', 'raneen'], ['spinneys-egypt.com', 'spinneys'], ['chefaa.com', 'chefaa']] as const) {
      expect(storeFromHost(host), host).toBe(id); expect(STORE_NAMES[id]![2]).toBeTruthy();
    }
  });
  it('labels Dream 2000 Shopify photos and Raneen/Egyptlaptop hosts', () => {
    expect(imageStore('https://cdn.shopify.com/s/files/1/0741/2557/4283/files/a.jpg')).toBe('dream2000');
    expect(imageStore('https://www.raneen.com/media/catalog/product/1/2/a.jpg')).toBe('raneen');
    expect(imageStore('https://egyptlaptop.com/images/detailed/65/a.webp')).toBe('egyptlaptop');
  });
  it('raneen is hunter-only (Crawl-Delay 10 s): no on-view Worker fetch', () => { expect(HUNTER_ONLY.has('raneen')).toBe(true); });
});
