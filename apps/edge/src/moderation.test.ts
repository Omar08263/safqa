import { describe, expect, it } from 'vitest';
import { AUTO_ACTIONS, GATED_ACTIONS, MAX_AUTO_MINUTES, scanLinks } from './moderation';

describe('moderation limits', () => {
  it('agents can never ban, suspend >24h or delete data on their own', () => {
    expect(MAX_AUTO_MINUTES).toBe(1440);
    for (const g of GATED_ACTIONS) expect(AUTO_ACTIONS as string[]).not.toContain(g);
  });
});
describe('scanLinks', () => {
  it('passes normal store links', () => {
    const s = scanLinks('السعر ده على https://www.amazon.eg/dp/B0TEST كويس؟');
    expect(s.spam).toBe(false); expect(s.scam).toBe(false);
  });
  it('removes shorteners and group invites', () => {
    const s = scanLinks('عرض نار bit.ly/abc وادخل https://chat.whatsapp.com/XYZ');
    expect(s.spam).toBe(true); expect(s.bad.length).toBe(2); expect(s.cleaned).toContain('رابط اتشال');
  });
  it('flags money-transfer scams with phone numbers', () => {
    const s = scanLinks('اربح 5000 جنيه حول فودافون كاش على 01012345678');
    expect(s.scam).toBe(true);
  });
  it('flags look-alike store domains', () => {
    expect(scanLinks('https://amaz0n-eg.shop/deal').spam).toBe(true);
  });
});
