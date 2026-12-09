import { describe, expect, it } from 'vitest';
import raw from './changelog.json';
import { type Changelog, cmpVersion, forApp, forAudience, shouldAutoOpen, validateChangelog } from './changelog-lib';

const c = raw as Changelog;

describe('changelog.json (What\'s New source of truth)', () => {
  it('is valid', () => { expect(validateChangelog(c)).toEqual([]); });
  it('every slide image exists in apps/web/public', async () => {
    const { existsSync } = await import('node:fs');
    const { join } = await import('node:path');
    const missing = c.releases.flatMap((r) => r.slides.filter((s) => s.image && !existsSync(join(__dirname, '../../public', s.image))).map((s) => `${r.version}/${s.id}`));
    expect(missing).toEqual([]);
  });
  it('the app view has a real image file on every slide (run scripts/whats-new-art.cjs)', async () => {
    const { existsSync } = await import('node:fs');
    const { join } = await import('node:path');
    const app = forApp(c);
    expect(app.releases.length).toBeGreaterThan(0);
    const missing = app.releases.flatMap((r) => r.slides.filter((s) => !s.image || !existsSync(join(__dirname, '../../public', s.image))).map((s) => `${r.version}/${s.id}`));
    expect(missing).toEqual([]);
  });
});

describe('changelog-lib', () => {
  it('compares versions numerically', () => {
    expect(cmpVersion('6.0.0', '5.3.0')).toBeGreaterThan(0);
    expect(cmpVersion('5.10.0', '5.9.9')).toBeGreaterThan(0);
    expect(cmpVersion('5.3.0', '5.3.0')).toBe(0);
  });
  it('auto-opens only for a newer release', () => {
    expect(shouldAutoOpen('6.0.0', '5.3.0')).toBe(true);
    expect(shouldAutoOpen('6.0.0', '6.0.0')).toBe(false);
    expect(shouldAutoOpen('5.3.0', '6.0.0')).toBe(false); // rolled-back deploy never replays
    expect(shouldAutoOpen('6.0.0', null)).toBe(true);
  });
  it('filters by audience and drops empty releases', () => {
    const t: Changelog = { latest: '2.0.0', releases: [
      { version: '2.0.0', date: '2026-12-09', codename: 'x', headline: 'h', lede: 'l', accent: '#000000', audience: ['hub'], slides: [{ id: 'a', emoji: '1', title: 't', body: 'b' }] },
      { version: '1.0.0', date: '2026-12-01', codename: 'x', headline: 'h', lede: 'l', accent: '#000000', slides: [{ id: 'a', emoji: '1', title: 't', body: 'b', audience: ['web'] }, { id: 'b', emoji: '1', title: 't', body: 'b', audience: ['app'] }], highlights: [{ text: 'z', audience: ['hub'] }] },
    ] };
    const web = forAudience(t, 'web');
    expect(web.latest).toBe('1.0.0');
    expect(web.releases.map((r) => r.slides.map((s) => s.id))).toEqual([['a']]);
    expect(forAudience(t, 'hub').releases.map((r) => r.version)).toEqual(['2.0.0', '1.0.0']);
    expect(forAudience(t, 'hub').releases[1]!.slides).toEqual([]);
    expect(forAudience(t, 'app').releases[0]!.slides.map((s) => s.id)).toEqual(['b']);
  });
  it('catches common mistakes', () => {
    const bad = JSON.parse(JSON.stringify(c)) as Changelog;
    bad.latest = '0.0.1';
    bad.releases[0]!.slides[0]!.to = 'https://evil.example';
    const e = validateChangelog(bad);
    expect(e.some((x) => x.includes('latest'))).toBe(true);
    expect(e.some((x) => x.includes('site path'))).toBe(true);
  });
});
