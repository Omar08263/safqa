# «الجديد في صفقة» — the What's New system

One versioned file, three surfaces. After every user-visible update, add a release to
**`apps/web/src/features/changelog.json`** (newest first, `latest` = its version). The next deploy shows
it once per device on the site, in the Hub and in the app.

| Surface | Code | Shown when | Remembered in |
|---|---|---|---|
| Site | `apps/web/src/components/whats-new.tsx` (player + `/whats-new` page) | `latest` is newer than the device's seen version, after onboarding, one auto-popup per page load (`claimAutoPopup`) | `localStorage['safqa.whatsnew.seen.v1']` |
| Hub | `apps/admin/public/whatsnew.js` + `whatsnew.css` (no build) | 1.8 s after boot, waits while another modal is open; `window.safqaWhatsNew(version?)` reopens | `localStorage['safqa.hub.whatsnew.seen']` |
| App | `apps/mobile/src/app/whats-new.tsx` | reads the API (see contract) | `AsyncStorage['safqa.whatsnew.seen.v1']` |

Shared helpers (pure, used by web, edge and tests): `apps/web/src/features/changelog-lib.ts`
(`forAudience`, `shouldAutoOpen`, `cmpVersion`, `validateChangelog`). `changelog.test.ts` runs in CI and
fails on a bad file (latest ≠ first release, wrong order, missing fields, unknown kind/audience,
external `to` links, missing images, bodies over 220 characters, more than 9 slides).

## API contract — `GET https://safqa-api.safqaeg.workers.dev/api/v2/changelog`

- `?audience=web|hub`: only releases and slides for that surface, `schema: 2`, `latest` = the newest
  release that surface can see. Releases left with no slides and no highlights are dropped.
- `?audience=app` **or no query** (APKs ≤ 5.4.0 call without it): the app view — app releases only,
  and every slide has an `image` (a photo, or the pre-rendered art `whats-new/art/<version>-<id>.jpg`).
  Run `PW=<playwright> node scripts/whats-new-art.cjs` after adding image-less app slides; the test fails
  until the files exist.
- Versions: the app's release can differ from the site's (app 5.4.0 while the site is on 6.0.0) — use
  `audience` so each surface sees the release that matches what it shipped.
- Public, no auth, `cache-control: public, max-age=300`.

```ts
type Audience = 'web' | 'app' | 'hub';
type Kind = 'new' | 'better' | 'fix' | 'speed' | 'security';
type Changelog = { schema?: 2; latest: string; releases: Release[] };
type Release = {
  version: string;           // x.y.z, newest first
  date: string;              // YYYY-MM-DD (Cairo)
  codename: string; headline: string; lede: string;
  accent: string;            // #rrggbb
  audience?: Audience[];     // omitted = everyone
  slides: Slide[];           // 1–9
  highlights?: { text: string; kind?: Kind; audience?: Audience[] }[]; // the «وكمان في التحديث ده» recap
};
type Slide = {
  id: string; emoji: string; title: string; body: string; // body ≤ 220 chars, Egyptian Arabic
  image?: string;            // relative to the site root (whats-new/x.webp); omitted → animated art hero
  to?: string; cta?: string; // site path + button label (the Hub ignores them)
  cue?: string; color?: string; kind?: Kind; audience?: Audience[];
};
```

App rule: show a release when `cmpVersion(latest, seen) > 0` (never on a rollback), store the version on close.
The app should call `?audience=app` in its next OTA; until then it receives everything.

## Writing a release

1. `node scripts/whats-new-draft.mjs` prints the commits since the last release date, grouped by kind.
2. Add the release at the top of `changelog.json` and set `latest`. Say only what is live and true.
   Big things become slides; the small fixes go into `highlights`.
3. `npx vitest run apps/web/src/features/changelog.test.ts`.
4. Deploy web (and edge, so the API serves it). The Hub reads the API, so it needs no deploy.

Accessibility: `role="dialog"`, `aria-modal`, labelled by the slide title, polite live region
(«شريحة 2 من 6»), focus moves in and returns on close, Tab stays inside, Esc closes, arrows move
(RTL: ← next), Space pauses. With reduced motion (system or Safqa «calm») nothing auto-advances and
the animations stop.
