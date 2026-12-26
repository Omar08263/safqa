// «الجديد في صفقة» — one versioned changelog (changelog.json) feeds the site player, the Hub
// overlay (apps/admin/public/whatsnew.js) and the app (/api/v2/changelog?audience=app).
// Pure helpers only: imported by the web bundle, the edge Worker and the tests.
// Contract: docs/whats-new.md.

export type Audience = 'web' | 'app' | 'hub';
export type Kind = 'new' | 'better' | 'fix' | 'speed' | 'security';
export const AUDIENCES: readonly Audience[] = ['web', 'app', 'hub'];
export const KINDS: Record<Kind, { ar: string; emoji: string }> = {
  new: { ar: 'جديد', emoji: '✨' },
  better: { ar: 'أحسن', emoji: '⬆️' },
  fix: { ar: 'إصلاح', emoji: '🔧' },
  speed: { ar: 'أسرع', emoji: '⚡' },
  security: { ar: 'حماية', emoji: '🛡️' },
};

export type Slide = {
  id: string; emoji: string; title: string; body: string;
  /** Optional: path under the site root (e.g. whats-new/lens.webp). Without it the player draws an art hero. */
  image?: string;
  to?: string; cta?: string; cue?: string; color?: string;
  kind?: Kind; audience?: Audience[];
};
export type Highlight = { text: string; kind?: Kind; audience?: Audience[] };
export type Release = {
  version: string; date: string; codename: string; headline: string; lede: string; accent: string;
  slides: Slide[]; highlights?: Highlight[]; audience?: Audience[];
};
export type Changelog = { schema?: number; latest: string; releases: Release[] };

const sees = (a: Audience[] | undefined, who: Audience) => !a || a.length === 0 || a.includes(who);

/** Releases and slides one surface should show; releases left with nothing to show are dropped. */
export function forAudience(c: Changelog, who: Audience): Changelog {
  const releases = c.releases
    .filter((r) => sees(r.audience, who))
    .map((r) => ({ ...r, slides: r.slides.filter((s) => sees(s.audience, who)), highlights: (r.highlights ?? []).filter((h) => sees(h.audience, who)) }))
    .filter((r) => r.slides.length > 0 || r.highlights.length > 0);
  return { schema: 2, latest: releases[0]?.version ?? c.latest, releases };
}

/** Semver-ish compare (major.minor.patch, numbers only). */
export function cmpVersion(a: string, b: string): number {
  const pa = a.split('.').map(Number); const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) { const d = (pa[i] ?? 0) - (pb[i] ?? 0); if (d) return d; }
  return 0;
}

/** Should the auto-player open? Only when the latest release is newer than what this device saw. */
export function shouldAutoOpen(latest: string | undefined, seen: string | null | undefined): boolean {
  if (!latest) return false;
  if (!seen) return true;
  return cmpVersion(latest, seen) > 0;
}

/** Every problem in the file (empty = valid). Run by changelog.test.ts in CI. */
export function validateChangelog(c: Changelog): string[] {
  const errs: string[] = [];
  const hex = /^#[0-9a-f]{6}$/i;
  if (!c.releases?.length) return ['no releases'];
  if (c.latest !== c.releases[0]!.version) errs.push(`latest ${c.latest} ≠ first release ${c.releases[0]!.version}`);
  const seen = new Set<string>();
  c.releases.forEach((r, i) => {
    const at = `v${r.version}`;
    if (!/^\d+\.\d+\.\d+$/.test(r.version)) errs.push(`${at}: version must be x.y.z`);
    if (seen.has(r.version)) errs.push(`${at}: duplicate version`); seen.add(r.version);
    if (i > 0 && cmpVersion(c.releases[i - 1]!.version, r.version) <= 0) errs.push(`${at}: releases must be newest first`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date)) errs.push(`${at}: date must be YYYY-MM-DD`);
    for (const k of ['codename', 'headline', 'lede'] as const) if (!r[k]?.trim()) errs.push(`${at}: missing ${k}`);
    if (!hex.test(r.accent)) errs.push(`${at}: accent must be #rrggbb`);
    if (!r.slides?.length) errs.push(`${at}: needs at least one slide`);
    if ((r.slides?.length ?? 0) > 9) errs.push(`${at}: max 9 slides (put the rest in highlights)`);
    for (const a of r.audience ?? []) if (!AUDIENCES.includes(a)) errs.push(`${at}: bad audience ${a}`);
    const ids = new Set<string>();
    for (const s of r.slides ?? []) {
      const sa = `${at}/${s.id}`;
      if (!s.id || ids.has(s.id)) errs.push(`${sa}: missing or duplicate id`); ids.add(s.id);
      if (!s.title?.trim() || !s.body?.trim() || !s.emoji) errs.push(`${sa}: needs emoji, title, body`);
      if (s.body && s.body.length > 220) errs.push(`${sa}: body over 220 chars`);
      if (s.color && !hex.test(s.color)) errs.push(`${sa}: color must be #rrggbb`);
      if (s.to && !s.to.startsWith('/')) errs.push(`${sa}: to must be a site path`);
      if (s.image && (s.image.startsWith('/') || /^https?:/i.test(s.image))) errs.push(`${sa}: image must be relative to the site root`);
      if (s.kind && !(s.kind in KINDS)) errs.push(`${sa}: bad kind`);
      for (const a of s.audience ?? []) if (!AUDIENCES.includes(a)) errs.push(`${sa}: bad audience ${a}`);
    }
    for (const h of r.highlights ?? []) { if (!h.text?.trim()) errs.push(`${at}: empty highlight`); if (h.kind && !(h.kind in KINDS)) errs.push(`${at}: bad highlight kind`); }
  });
  return errs;
}

/** Pre-rendered art (scripts/whats-new-art.cjs) for slides without a photo — the app needs a real image. */
export const artPath = (version: string, id: string) => `whats-new/art/${version}-${id}.webp`;

/** The app's view: its audience, and every slide carries an image (photo or pre-rendered art). */
export function forApp(c: Changelog): Changelog {
  const a = forAudience(c, 'app');
  return { ...a, releases: a.releases.map((r) => ({ ...r, slides: r.slides.map((s) => ({ ...s, image: s.image ?? artPath(r.version, s.id) })) })) };
}
