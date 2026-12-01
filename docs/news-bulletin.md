# «نشرة صفقة» — the in-app news bulletin (site · app · Hub)

One feed, three surfaces. Every new feature gets a rich card (image, short Arabic explanation, bullets, button), a slide in the
«اعرف الجديد» story walkthrough, and a gold **جديد / حصري / تحديث** badge that disappears once the user has opened the feature.

## Where things live
| Piece | File |
|---|---|
| Seed feed (real shipped features only) | `packages/shared/src/news-seed.json` (the app bundles a copy: `node apps/mobile/scripts/sync-news-seed.mjs`; a test checks they match) |
| Images | `apps/web/public/news/*.webp` (+ `-s.webp` 480 px thumbs); original generated art, no embedded text |
| Edge API | `apps/edge/src/news/news.ts` · migration `apps/edge/migrations/0016_news_bulletin.sql` |
| Site | `apps/web/src/news/*` (feed `/news`, story, coach marks, host) · `apps/web/src/lib/news.ts` |
| Badge component | `packages/brand/new-badge.css` (site + Hub, symlinked) · `apps/web/src/design/new-badge.tsx` · `apps/mobile/src/components/new-badge.tsx` |
| App | `apps/mobile/src/app/news.tsx`, `news-story.tsx`, `src/lib/news.ts`; badge dot on the «المزيد» tab + a row in «المزيد» |
| Hub | `apps/admin/public/news.js` + `news.css` → page «📰 النشرة»; gold «جديد» tag on recent Hub nav items |
| Tokens | `packages/brand/tokens.json` → `gold` group (`--gold-1..5`, `--gold-ink`, `--badge-*`) |

## API
* `GET /api/v2/news` — public feed (KV doc `news:feed` merged with the compiled-in seed, 120 s edge cache, **never reads D1**). `?aud=hub` adds Hub-only items.
* `GET|POST /api/v2/news/seen` — account «seen» flags (`users.settings.seen`; ids `n:<entry>` = read, `f:<feature>` = opened). Needs sign-in; the clients keep the same flags in localStorage / AsyncStorage so it works offline and for guests.
* Hub (admin only): `GET|POST /api/v2/hub/news`, `PUT|DELETE /api/v2/hub/news/:id`, `POST /api/v2/hub/news/:id/state` (`draft|published|archived`). Saving rebuilds the KV doc.
* Until migration 0016 is applied every Hub write answers **409 `migration_pending`** and the Hub page says so; the public feed keeps serving the seed.

## Authoring from the Hub
«📰 النشرة» → ➕ خبر جديد → pick kind (feature/update/announcement/deal/store), audience, badge, image, bullets, button + target, «يظهر فين», story on/off → live preview → احفظ → **انشر**.
Editing a seeded entry saves an override row with the same id (the original returns if you delete the override); «أرشفة» hides it. An entry with a button target **and** a feature key automatically puts a badge on the matching nav item / menu row until the user opens it (or after 21 days).

## Rules
* Arabic is never letter-spaced (breaks joining) — only the Latin micro-caption (NEW/EXCLUSIVE/UPDATE) is tracked.
* No rotated Arabic: the corner «ribbon» is a folded flag tab.
* All motion (sheen sweep, pulse dot, story zoom, entrance stagger) stops with `prefers-reduced-motion` / the app's reduce-motion setting.
* Only real, shipped features go in the seed.
