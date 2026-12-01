import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BADGES, cleanEntry, type Entry, forAudience, mergeFeed, safeImage, safeTo, SEED } from './news';

const root = join(__dirname, '../../../..');

describe('news seed (real shipped features only)', () => {
  it('has unique ids, valid badges, real image files and sane dates', () => {
    const ids = new Set<string>();
    for (const e of SEED) {
      expect(ids.has(e.id), `dup ${e.id}`).toBe(false);
      ids.add(e.id);
      expect(BADGES as readonly string[]).toContain(e.badge);
      expect(e.title.length).toBeGreaterThan(2);
      expect(e.bullets.length).toBeLessThanOrEqual(5);
      expect(safeImage(e.image), `image ${e.id}`).toBe(e.image);
      expect(existsSync(join(root, 'apps/web/public', e.image)), `file ${e.image}`).toBe(true);
      expect(existsSync(join(root, 'apps/web/public', e.image.replace('.webp', '-s.webp'))), `thumb ${e.image}`).toBe(true);
      expect(Number.isFinite(Date.parse(e.at))).toBe(true);
      expect(Date.parse(e.at)).toBeLessThanOrEqual(Date.now() + 86400_000);
      if (e.cta) expect(safeTo(e.cta.to), `to ${e.id}`).toBe(e.cta.to);
    }
  });
  it('keeps hub-only entries out of the public feed', () => {
    const users = forAudience(mergeFeed([]), 'users');
    expect(users.some((e) => e.aud === 'hub')).toBe(false);
    expect(forAudience(mergeFeed([]), 'hub').some((e) => e.aud === 'users')).toBe(false);
    expect(users.length).toBeGreaterThan(8);
  });
});

describe('merge + clean', () => {
  const row = (o: Partial<Entry>): Entry => cleanEntry({ id: 'x-1', title: 'خبر', status: 'published', ...o });
  it('a row overrides the seed entry with the same id; archived hides it', () => {
    const first = SEED[0]!;
    const edited = mergeFeed([{ ...first, title: 'معدّل' }]).find((e) => e.id === first.id);
    expect(edited?.title).toBe('معدّل');
    expect(mergeFeed([{ ...first, status: 'archived' }]).some((e) => e.id === first.id)).toBe(false);
  });
  it('drafts and far-future entries are not shown; pinned come first', () => {
    const items = mergeFeed([row({ id: 'draft-1', status: 'draft' }), row({ id: 'later-1', at: new Date(Date.now() + 5 * 86400_000).toISOString() }), row({ id: 'pin-1', pinned: true, at: '2020-01-01T00:00:00Z' })]);
    expect(items.some((e) => e.id === 'draft-1' || e.id === 'later-1')).toBe(false);
    expect(items[0]!.pinned).toBe(true);
  });
  it('rejects bad ids, empty titles, store without slug', () => {
    expect(() => cleanEntry({ id: 'Bad Id', title: 'x' })).toThrow();
    expect(() => cleanEntry({ id: 'ok-id', title: '' })).toThrow();
    expect(() => cleanEntry({ id: 'ok-id', title: 'x', kind: 'store' })).toThrow();
  });
  it('only accepts site images and site/hub links', () => {
    expect(safeImage('https://evil.example/x.png')).toBe('');
    expect(safeImage('/news/a.webp')).toBe('/news/a.webp');
    expect(safeImage('https://safqaeg.pages.dev/news/a.webp')).toBe('https://safqaeg.pages.dev/news/a.webp');
    expect(safeImage('/news/../../etc/passwd')).toBe('');
    expect(safeTo('https://evil.example')).toBe('');
    expect(safeTo('//evil.example')).toBe('');
    expect(safeTo('javascript:alert(1)')).toBe('');
    expect(safeTo('/leaderboard')).toBe('/leaderboard');
    expect(safeTo('#/news')).toBe('#/news');
  });
  it('clamps lengths and defaults', () => {
    const e = cleanEntry({ id: 'len-1', title: 'ع'.repeat(500), bullets: Array(9).fill('نقطة'), badge: 'مجاني', accent: 'red' });
    expect(e.title.length).toBe(90);
    expect(e.bullets.length).toBe(5);
    expect(e.badge).toBe('جديد');
    expect(e.accent).toBe('#E8B04A');
    expect(e.status).toBe('draft');
  });
});

describe('bundled copies', () => {
  it('the app ships the same seed as the edge (run `node apps/mobile/scripts/sync-news-seed.mjs`)', () => {
    expect(readFileSync(join(root, 'apps/mobile/src/lib/news-seed.json'), 'utf8')).toBe(readFileSync(join(root, 'packages/shared/src/news-seed.json'), 'utf8'));
  });
  it('the shared badge CSS is one file (web + Hub link to it)', () => {
    expect(existsSync(join(root, 'packages/brand/new-badge.css'))).toBe(true);
  });
});
