import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { asinFromPath, divById, isAmazonHost, isBotCheck, parseAmazonPage, parsePrice } from './amazon-page';

const real = readFileSync(new URL('./fixtures/amazon-eg-B0GWK4B45N-no-buybox.html', import.meta.url), 'utf8');

// Synthetic page that mirrors Amazon's buy-box markup (for ASINs that do have a featured offer), plus noisy carousels.
const withBuyBox = `<title>Foo : Amazon.eg: x</title><input type="hidden" id="ASIN" name="ASIN" value="B0TESTASIN">
<span id="productTitle" class="a-size-large"> Test &amp; Phone 256GB </span>
<div id="corePriceDisplay_desktop_feature_div"><div class="a-section"><span class="a-price aok-align-center priceToPay" data-a-size="xl"><span class="a-offscreen"><span dir="rtl">جنيه</span>‎12,499.00‎</span><span aria-hidden="true"><span class="a-price-whole">12,499</span></span></span>
<span class="a-price a-text-price" data-a-strike="true"><span class="a-offscreen">‎14,999.00‎</span></span></div></div>
<div id="availability"><span class="a-size-medium a-color-success"> متوفر في المخزون </span></div>
<div id="desktop_buybox"><input id="add-to-cart-button"></div>
<img id="landingImage" src="data:x" data-a-dynamic-image="{&quot;https://m.media-amazon.com/images/I/a._SX300_.jpg&quot;:[200,300],&quot;https://m.media-amazon.com/images/I/a._SX679_.jpg&quot;:[430,679]}">
<div id="sims"><span class="a-price"><span class="a-offscreen">1,111.00</span></span></div>`;

describe('amazon.eg page parsing', () => {
  it('B0GWK4B45N (real fixture): no buy box, so price is the lowest NEW offer 35,999, never the carousel 28,498', () => {
    const { product } = parseAmazonPage(real);
    expect(product?.asin).toBe('B0GWK4B45N');
    expect(product?.title).toContain('UA75U8000HUXEG');
    expect(product?.priceKind).toBe('lowest-new');
    expect(product?.price).toBe(35999);
    expect(product?.price).not.toBe(28498);
    expect(product?.inStock).toBe(true);
    expect(product?.image).toMatch(/^https:\/\/m\.media-amazon\.com\/images\/I\/61GRF--5GSL\._AC_SL1500_\.jpg$/);
    expect(product?.currency).toBe('EGP');
  });
  it('uses the buy-box price (priceToPay) with list price, ignoring carousels', () => {
    const { product } = parseAmazonPage(withBuyBox);
    expect(product).toMatchObject({ asin: 'B0TESTASIN', title: 'Test & Phone 256GB', price: 12499, listPrice: 14999, priceKind: 'buybox', inStock: true });
    expect(product?.image).toContain('SX679');
  });
  it('out of stock and missing-price pages', () => {
    expect(parseAmazonPage(withBuyBox.replace('متوفر في المخزون', 'غير متوفر حالياً')).product?.inStock).toBe(false);
    const none = withBuyBox.replace(/<div id="corePriceDisplay_desktop_feature_div">[\s\S]*?<\/div><\/div>/, '');
    expect(parseAmazonPage(none)).toEqual({ product: null, reason: 'noprice' });
    expect(parseAmazonPage('<html>nothing</html>').reason).toBe('notproduct');
  });
  it('parses prices in Arabic, Latin and European formats', () => {
    expect(parsePrice('جنيه ‎35,999.00‎')).toBe(35999);
    expect(parsePrice('EGP 1,299')).toBe(1299);
    expect(parsePrice('١٢٬٣٤٥٫٥٠')).toBe(12345.5);
    expect(parsePrice('1.299,00')).toBe(1299);
    expect(parsePrice('free')).toBeNull();
  });
  it('divById respects nesting', () => {
    expect(divById('<div id="a"><div>x</div><b>y</b></div><div>z</div>', 'a')).toBe('<div id="a"><div>x</div><b>y</b></div>');
  });
  it('detects bot-check pages (we stop, never work around)', () => {
    expect(isBotCheck(200, '<form action="/errors/validateCaptcha">')).toBe(true);
    expect(isBotCheck(503, '')).toBe(true);
    expect(isBotCheck(200, real)).toBe(false);
  });
  it('ASIN + host helpers', () => {
    expect(asinFromPath('/dp/B0GWK4B45N')).toBe('B0GWK4B45N');
    expect(asinFromPath('/%D8%AA/dp/B0GWK4B45N/ref=x')).toBe('B0GWK4B45N');
    expect(asinFromPath('/gp/product/b0gwk4b45n?x=1')).toBe('B0GWK4B45N');
    expect(isAmazonHost('amzn.eu') && isAmazonHost('www.amazon.eg') && !isAmazonHost('amazon.com') && !isAmazonHost('evilamazon.eg')).toBe(true);
  });
});
