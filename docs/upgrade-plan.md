# Safqa — long-term upgrade plan

**Status:** plan published 1 Dec 2026, Africa/Cairo. This document is the full upgrade plan, not a sprint-only note.
**Companion:** the 30 hard features, with build notes, are in [`docs/roadmap-30.md`](./roadmap-30.md). A public Arabic page will live at `/roadmap`.
**Later the same day:** added pillars for a Telegram-like community, Discussions, offline Hub AI, an agent council, events, badges/uploads, motion/sound, and a path to **30 stores**. These do not replace the 30 features; they sit beside them.
**Method:** every baseline below is dated and sourced. Where we have no measurement (traffic, retention, live D1 counts tonight), the KPI is “instrument first, then set a numeric target from a real baseline” — never a invented number.
**Constraints (unchanged):** free tiers only · real data, never invented prices · no block-evasion, no disguised crawlers, no captcha solving · robots.txt + honest `SafqaBot` · no paid APIs · Amazon Associates is **off** (Omar declined, 1 Dec 2026) · money, bans and deletions need owner approval · D1 100k writes/day and KV 1k writes/day stay sacred · AI budget ≈ 180 Workers AI calls/day · do **not** implement card payments in this plan (see [Agentic checkout](#agentic-checkout)).

---

## Sprint: next 3 hours

Highest-impact work that four parallel workers can **build and deploy** in about three hours, without stepping on each other. Split by repo area and deploy target. If another worker has already started a file in your stream (the box currently has uncommitted Hub `cmd.js` / `connections.ts` / `jobs.ts` work), **join that work — do not fork a second command bus**.

Do not start Vectorize, widgets (needs a native APK + version bump), prediction models, partner portals, or any payment/card code in this sprint.

### Stream A — `apps/web` only → deploy `safqaeg.pages.dev`

**Owner of:** typography, year-end season strip, product-page layout/CLS. May also edit `packages/brand` tokens if needed; nobody else touches that package this sprint.

| Item | Deliverable in ~3 hours |
|---|---|
| Typography lock | Prices and counts use isolated Latin numerals (`.num`, `unicode-bidi: isolate`); Arabic body has no letter-spacing that breaks joining; “ج.م” never collides with the number. |
| Season mode v0 | Home (and `/hot`) show a year-end strip with a countdown to the published window 24 Dec 2026 – 6 Jan 2027 (`docs/roadmap-v5.md` / `future/forecast.ts`). Reuses the existing season calendar; no fake “expected % off”. |
| Product CLS / LCP | Reserve image space on `/p/:id`; stop layout jump. Last **measured** product CLS was **0.36** (see baselines). |

**Acceptance**
- Screenshots at 390px and 1024px of `/`, `/p/:id` (a live product), and `/roadmap`: Arabic letters are connected, prices do not overlap “ج.م”, no horizontal overflow.
- Re-run Lighthouse mobile on `/` and one product page (same recipe as `deploy/status/quality.mjs`). **Target:** product CLS **< 0.1** (was 0.36 on 25 Nov 2026). Performance scores: publish the new numbers; only claim a win if they beat the 25 Nov figures below. Do not quote a new score without a new run.
- Season strip visible, copy dated, reduced-motion respected.

**Risk:** medium — typography has already been patched several times today; verify on a hard refresh, not a cached tab. **Free-tier:** yes (static Pages). **Deps:** none.

### Stream B — `apps/edge` only → deploy Worker `safqa-api`

**Owner of:** Hub command path. Do not edit `apps/admin` or `wrangler.toml` unless you must uncomment Analytics Engine (prefer leaving that for the owner toggle + a later commit).

| Item | Deliverable in ~3 hours |
|---|---|
| Command-bus lite (feature 16, slim) | `POST /api/v2/hub/command` returns a `job_id` immediately (HTTP 202 or a fast 200). Rule parser runs first (already in `owner-tools.ts`). Workers AI, if needed, runs in `waitUntil` / a follow-up with a hard timeout. `GET /api/v2/hub/command/:id` (or equivalent) returns `queued | parsed | needs_review | applying | done | failed`. Idempotency key stops double-apply. If D1 writes are exhausted, status is `deferred` until 02:00 Cairo, never a hung request. |

**Acceptance**
- A rule-matched command (e.g. a flag toggle preview) returns a job id in **< 500 ms** (measure from the box with `curl -w '%{time_total}'`).
- A slow/AI command still returns a job id quickly; polling shows progress; cancelling or a second identical request does not apply twice.
- `ops_log` still records the command. Autopilot guardrails unchanged (no money/ban/delete).

**Risk:** high if two workers edit `owner-tools.ts` / `hub.ts` at once — rebase and test. **Free-tier:** yes (one DO or kstate row; no new paid service). **Deps:** existing command parser.

### Stream C — `apps/admin` only → deploy `safqa-admin.pages.dev`

**Owner of:** Hub UI for commands. Agrees the JSON shape with Stream B in the first 15 minutes, then works against that contract (mock if the Worker is not up yet).

| Item | Deliverable in ~3 hours |
|---|---|
| Command progress UI | The command box never sits on a single long fetch. Double-submit is disabled. The owner sees queued → preview → apply/cancel. Failed and deferred-budget states are explicit in Arabic. |

**Acceptance**
- Double-click does not fire two applies (manual test + a quick unit or UI guard).
- The UI shows a job id within one second or an honest error; it never spins with no id.
- Works on 390px and 1024px.

**Risk:** the working tree already has uncommitted `apps/admin/public/cmd.js` and related files — extend those if they are the command UI, do not add a third script. **Free-tier:** yes (static admin Pages). **Deps:** Stream B contract.

### Stream D — `apps/mobile` only, **OTA, no version bump**

**Owner of:** typography + season chip in the Expo app. No new native modules (no `expo-camera`, no widgets) — those need APK **5.4.0** and Omar’s approval. Do not bump `app.json`.

| Item | Deliverable in ~3 hours |
|---|---|
| Typography + season chip | Same numeral isolation and Arabic joining rules on the product screen and home. A year-end chip that opens `/smart?tab=seasons` or in-app season info. Publish via the existing OTA path (`deploy/mobile/publish-ota.mjs`) for runtime 5.3.0. |

**Acceptance**
- A 5.3.0 install that checks for OTA (force-close, open twice) shows the typography fix and the chip.
- No APK, no `versionCode` change, no new permissions.

**Risk:** OTA does not update native widgets or splash; typography in JS/RN styles is enough. **Free-tier:** yes. **Deps:** existing OTA signing.

### Sprint coordination

- Merge/rebase often; touch only your stream’s paths.
- Stream A should also land `/roadmap` if it is not already live (this plan’s page). If the planning worker already added it, A only verifies the screenshots.
- After all four deploys: one person records a short acceptance note (commands, URLs, Lighthouse JSON path, OTA manifest id) in the Hub ops log or a GitHub comment — not invented metrics.

---

## Current measured state (do not treat as live if newer runs exist)

Figures below are the last measurements we could open on 1 Dec 2026. Several are from 25 Nov 2026 and may have shifted after later deploys (fonts, typography, CSP, catalog read-quota fix). Re-measure before declaring a regression or a win.

| Thing | Value | Source & date |
|---|---|---|
| App version | **5.3.0** / `versionCode` **53** | `apps/mobile/app.json` on 1 Dec 2026 |
| Lighthouse home (mobile, simulated 4G) | perf **56**, a11y **100**, best-practices **100**, SEO **100**, LCP **6635 ms**, CLS **0.012** | `/workspace/safqa-v6-work/data/quality/latest.json`, 25 Nov 2026 03:01 UTC |
| Lighthouse `/hot` | perf **57**, a11y **99**, BP **100**, SEO **92**, LCP **7192 ms**, CLS **0** | same file |
| Lighthouse product `/p/…` | perf **37**, a11y **96**, BP **100**, SEO **100**, LCP **7488 ms**, CLS **0.36** | same file — CLS and LCP are the real pain |
| Earlier “first run” summary | perf **52**, a11y **99**, BP **99**, SEO **95** | `docs/oss-integrations.md` (same audit window; prefer the per-page JSON above) |
| Catalog size (twins build) | **16,256** products, **928** cross-store matches | `docs/oss-integrations.md`, 25 Nov 2026. Not re-counted against D1 this turn. |
| Cross-store groups (older note) | ≈ **270** groups when brand+model+storage must agree | `docs/roadmap-v5.md` — different matcher snapshot; do not mix with the 928 twins figure |
| Legacy static snapshot | **231** products in `deploy/live/catalog.json` (9 categories) | file on disk 1 Dec 2026 — this is the old hand-curated set, **not** the live Worker catalog |
| Shopify family | Kimo Store, Compumarts, Tradeline — official `/products.json`, ≈17k items in that family | `docs/catalog.md` |
| Sitemap family | 2B, Raya Shop, Sigma, El Badr, B.TECH, Jumia (electronics only) | same; polite ≥2.5 s, robots honored |
| B.TECH sitemap size | **60,861** URL candidates | `safqa-hunter` health JSON, 25 Nov 2026 02:44 UTC, **dry run** (4 fetched, 3 extracted) — not a full backfill report |
| Raya | ≈22k URLs (documented) | `docs/roadmap-v5.md` |
| El Araby | **disabled** — HTTP 404 to honest SafqaBot; we do not evade | `docs/catalog.md` |
| Amazon.eg / noon official feeds | Dormant; Omar declined Associates on 1 Dec 2026 | owner message; `docs/catalog.md` |
| Price history start | First crawls **Nov 2026** — a few weeks of real points, not a year | `docs/roadmap-v5.md` |
| Fake-discount v1 on 25 Nov | **0 flags** (most products had a single price point) | `docs/roadmap-v5.md` |
| D1 write incident | **129,438** rows written on 25 Nov 2026 (account cap 100k/day) — one-time rescale + 16k insert, not steady state | `docs/write-budget.md` (Cloudflare GraphQL) |
| D1 read incident | API returned **500** after the free **5M reads/day** burned; mitigated in commit `01e8e80` (memoised aggregates) | git log, 1 Dec 2026 checkout |
| GitHub Actions | Pulse cut from every 10 min to every **6 hours** (commit `05c99c0`) because 144 runs/day ≈ 4,320 min/month > **2,000** free private-repo minutes. Worker cron still does 10-min uptime. | git log |
| Workers AI budget | ≈ **180** calls/day reserved in config | `docs/backend.md` / `docs/hub.md` |
| Write-budget guards | Background stops at **40k** rows/day, non-essential at **70k**, box bulk refused above **55k** account rows/day | `docs/write-budget.md` |
| Analytics Engine / Web Analytics / Vectorize | Hooks exist (`aePoint`, embeddings sink + migration 0011) but **not enabled** (dashboard / token permission) | `apps/edge/wrangler.toml` (AE commented), `docs/oss-integrations.md` |
| Offline e5 index | `index.json` + `vecs.bin` in `~/.safqa/pages-assets/ai` (built 25 Nov 2026) | disk |
| HF Space | Old Space fully disconnected (commit `211e701`) — redirect only, no data mirror | git log |
| Traffic, sign-ups, retention, live offer freshness tonight | **Unknown** — no privacy-first analytics enabled yet | — |

Honest performance picture: accessibility and SEO on the audited pages were already strong; **LCP 6–7+ s** and **product CLS 0.36** are the quality gap. Coverage picture: Shopify feeds are the reliable spine; sitemap stores are incremental; El Araby, Amazon, and noon are not crawlable under our rules.

---

## Principles for every later phase

1. Safety beats speed (owner rule). Ship without a new app version when OTA is enough.
2. No fake data, no fake KPIs, no fake affiliate revenue.
3. New write paths must declare their D1/KV cost or they do not ship.
4. Features that need a season of history (calibrated prediction, Egypt Price Index) may be **designed** early and **published** only when intervals are honest.
5. The 30 features in `docs/roadmap-30.md` are integrated below (IDs **#1–#30**). Waves in that file map roughly: Wave 1 → 2 weeks + start of 1–3 months; Wave 2 → 1–3 months into Ramadan; Wave 3 → 3–12 months.

---

## Phase: next 2 weeks (2–15 Dec 2026)

Goal: make the site feel excellent and trustworthy through year-end sales, fix owner Hub lag, turn on measurement, and land the Wave-1 unlockers that do not need a year of history.

| ID | Item (maps to) | Concrete deliverable | KPI & target | Deps | Effort | Free-tier | Risk |
|---|---|---|---|---|---|---|---|
| W2-1 | Sprint leftovers + typography lock | All Stream A–D acceptance still green after a hard refresh; visual QA at 390/768/1024 | 0 open “letters split / price collide” reports on those widths; product CLS < 0.1 on a new Lighthouse run | Sprint | S | Yes | Medium — cache, tabloids, RTL edge cases |
| W2-2 | Season mode v1 (**#10**) | `season_mode` flag; themed home/hot; “clean deals” = high Deal DNA and no fake-discount v1 flag; no invented historical curves | Flag can be flipped from the Hub; strip live for 24 Dec–6 Jan; reduced-motion OK | Sprint v0, Deal DNA (live) | M | Yes | Low |
| W2-3 | Hub command bus (**#16**) | Full DO/`HubBus` (or the lite path hardened): SSE or 1s poll, cancel, audit, deferred-budget | p95 enqueue < 300 ms; 0 hung Hub commands in a 24h ops sample | Sprint B/C | M | Yes (one DO) | Medium (D1 cap, AI timeout) |
| W2-4 | One-click rollback catalog (**#21**) | Each deploy script records surface + SHA + id; Hub lists last ~20; rollback for flags (already), OTA (script exists), Pages & Worker via wrangler | A flagged Pages or Worker deploy can be rolled back from the Hub in < 5 minutes in a drill | #16 | M | Yes | Medium (wrangler permissions, don’t roll the wrong surface) |
| W2-5 | Privacy-first analytics (**#26**) | Owner enables CF Web Analytics + Analytics Engine; uncomment `[[analytics_engine_datasets]]`; events: page, search, watch, clickout, error (no raw ids) | Event path receives data for those five names; daily points stay under 100k; public `/legal` updated | Owner dashboard clicks | S | Yes (free AE + RUM) | Low if we don’t over-emit |
| W2-6 | Fake-discount radar v2 (**#4**) | Store-level campaign rollup + `/trust` badges; “unsure” when history is short | Every badge is clickable to evidence. Do not expect a large flag count yet (v1 was 0 on 25 Nov) | History, twins | M | Yes (1 row/store/day) | Medium (false accusations) |
| W2-7 | Anomaly quarantine (**#17**) | Wild / extractor-broken offers hidden from “lowest price”, auto-reviewed at 30 min | After a staged bad extract, the public lowest price is not the bad one within 10 min | Brain + radar (live) | M | Yes | Medium (hiding a real deal) |
| W2-8 | Perf pass | Fonts, image dimensions, defer non-critical JS, product LCP | New Lighthouse JSON: home LCP **< 4 s** as a first milestone (was 6.6 s); product LCP **< 4 s** (was 7.5 s); a11y stays ≥ 96. Stretch later toward 2.5 s | W2-1 | M | Yes | Medium (don’t break RTL/fonts) |
| W2-9 | Edge vector search prep (**#23**) | Register `registerEmbeddings` behind a flag; owner grants Vectorize permission; first batch from the existing e5/hunter path | `/api/v5/search?mode=semantic` returns guarded matches on a labelled sample of 20 queries; precision recorded (no target until the sample exists) | Owner token permission | M | Yes (Vectorize free tier) | Medium (bad merges) |
| W2-10 | Group watch v0 (**#8**) | Per-product goal counter, rounded; notify via existing smart/ntfy path | Counter hidden below 3, rounded above 20; one end-to-end notify in a owner test | Watchlist, notify | M | Yes (light writes) | Low |
| W2-11 | Offline pack start (**#13**) | `catalog-lite.json` (top ~3k by heat + watched) built in `deploy/pages/deploy.sh` | Lite file < 3 MB compressed; search works in the site with the network off after first visit (service worker) | Deploy script | M | Yes | Low |
| W2-12 | Native barcode + widgets — **design only** in this phase | Spec for 5.4.0; no APK until Omar approves a version bump | Written spec in the repo; 0 unexpected `versionCode` changes | Owner | S | Yes | Low |
| W2-13 | Consistency / visual-regression hook | Reuse `deploy/qa/shots.cjs` on `/`, `/hot`, `/p/:id`, `/login`, `/roadmap`, `/settings` in CI or a daily box job (Actions minutes are tight — prefer the box or the 6h pulse) | 0 overflow at 390/1024 on those routes in the job log | shots.cjs (live) | S | Yes (watch Actions minutes: 2,000/month cap) | Low |

**Owner actions in these two weeks:** enable Analytics Engine + Web Analytics; grant Vectorize on the API token; decide later on a 5.4.0 bump; do not sign up for Amazon Associates.

---

## Phase: 1–3 months (mid-Dec 2026 – early Mar 2027, through Ramadan)

Goal: ship the flagship user intelligence (prediction, voice, photo, BNPL, warranty, budget, basket v2, restock, trust, Franco search) once measurement and vectors are on. Ramadan 2027 falls in this window (calendar in `future/forecast.ts` uses an approximate Gregorian range around Feb–Mar 2027 — treat Islamic dates as approximate, as the existing calendar already does).

| ID | Item (maps to) | Concrete deliverable | KPI & target | Deps | Effort | Free-tier | Risk |
|---|---|---|---|---|---|---|---|
| M1-1 | Calibrated prediction v1 (**#1**) | Product card + `/time-machine` show `lo/mid/hi` and a confidence label; wide intervals when history is thin; never a promise | On a backtest of products with ≥ 15 history points, interval coverage is reported honestly (target: ≥ 80% of next-7-day actuals inside the band, or we don’t publish a tight band) | History depth, optional AE residuals | L | Yes | High if we over-claim |
| M1-2 | Production Arabic voice (**#3**) | In-app voice intents (search, watch-below, compare) + existing `/voice` wired to the same parser | 20 scripted Egyptian/Franco utterances: intent accuracy recorded; prices spoken only from catalog | Intent package, optional Whisper | M | Yes (Workers AI budget) | Medium (dialect ASR quality) |
| M1-3 | Auto savings ledger (**#12**) | Click-out event + user confirms “I bought”; `/savings` row; optional later receipt | Confirmed rows only; unconfirmed click-outs are not called “savings”. After analytics is on, we can state a confirmation rate — no target until a week of real events exists | #26, click-out hook | M | Yes | Low |
| M1-4 | Photo & receipt search (**#2**) | Camera/upload → barcode first, then vision JSON → vector search with matcher guards | On a 15-image labelled set (shelf + receipt), top-5 hit rate is published; if < 60%, we keep the “not sure, type or scan” fallback in front | #23, #15 | L | Yes (strict daily vision cap) | High (mis-ID, AI budget) |
| M1-5 | Native barcode in 5.4.0 (**#15**) | `expo-camera` EAN/UPC; GTIN → catalog → `/api/v2/barcode` → semantic name | Scan-to-product on a known GTIN in the catalog succeeds; UPCitemdb trial failure is silent | Omar approves 5.4.0 | S | Yes (existing free lookup + cache) | Low |
| M1-6 | Android widgets in 5.4.0 (**#11**) | Watched-price widget + daily-drops widget | Widget updates at least every 60 min on a test device; typography does not split Arabic | 5.4.0, #13 for stale-safe data | M | Yes | Medium (OEM background limits) |
| M1-7 | Offline pack complete (**#13**) | App + site lite catalog, watched prices, last-sync banner | Watchlist and lite search usable in airplane mode after a sync | W2-11 | M | Yes | Low |
| M1-8 | BNPL true-cost on the PDP (**#6**) | Owner-reviewed fee tables in the Hub; on-device math; no “0%” without a dated official source | Every displayed plan cites table date + source URL; if no table, the blank toolbox calculator remains | Owner gathers official PDFs | M | Yes | Medium (stale fees) |
| M1-9 | Warranty / import checker (**#7**) | Title signals + owner-curated official-dealer lists + “not enough evidence” | No “official” label without a cited source; Hub audit log for list edits | Owner dealer lists | M | Yes | High (libel / trust) |
| M1-10 | Smart budget planner (**#9**) | Monthly cap, watchlist vs cap, buy/wait using #1 when ready (prices-only v1 earlier) | Suggestions always show the numbers used; no credit advice | #1 optional, #8, #12 | M | Yes | Low |
| M1-11 | Basket optimizer v2 (**#5**) | Coupons + user/owner shipping rules + optional BNPL view | Plan matches a 5-item fixture test; missing rules fall back to user fees | Coupons live, #6 optional | M | Yes | Low |
| M1-12 | Restock radar (**#28**) | In-stock transitions, “back at 30-day low” notify, PDP dates | Mass-OOS from one store is quarantined (#17), not celebrated as news | #17, ingest `k` field | M | Yes | Medium (bad stock flags) |
| M1-13 | Store trust score (**#14**) | Public 0–100 with open formula on `/trust` + `/sources` | Formula published; no penalty for “store blocked our bot” | #4, #17, #28 | M | Yes | Medium |
| M1-14 | Franco / dialect queries (**#24**) | Rule-based Franco normaliser + constraint parse; AI only for long queries, cached | Same 20-utterance set as voice, plus typed Franco; report accuracy, then set a target | #26 logs, #23 helps | M | Yes | Low |
| M1-15 | Catalog coverage (ops) | Continue polite B.TECH / Raya / Jumia backfill under write guards; WooCommerce adapter if a store is detected; El Araby **feed ask only** | Publish weekly: stores, products, % offers checked < 24h / < 7d (read from `/api/v5/health` — set targets after the first week of published freshness numbers) | Hunter, write budget | L (ongoing) | Yes | Medium (403/429 pauses already exist) |
| M1-16 | a11y leftovers | Heading order on `/hot`, label/name mismatches from the 25 Nov audit, product a11y 96 → ≥ 99 | New Lighthouse a11y ≥ 99 on home, hot, product | W2-8 | S | Yes | Low |

---

## Phase: 3–6 months (Mar–Jun 2027)

Goal: platform and growth loops that need weeks of clean events and a thicker price history. First honest public Price Index only if the series can be explained.

| ID | Item (maps to) | Concrete deliverable | KPI & target | Deps | Effort | Free-tier | Risk |
|---|---|---|---|---|---|---|---|
| M2-1 | A/B engine (**#18**) | Experiments on flags + AE metrics; no experiments on the displayed price | One non-price experiment (e.g. home layout) reaches a pre-registered sample size; early-stop if errors rise | #26, flag rollouts | M | Yes | Medium (mis-read small samples) |
| M2-2 | Revenue & savings analytics (**#19**) | Hub dashboard: real InstaPay MRR, confirmed savings, search→watch. Zero Amazon “expected revenue” | Every figure has a source table/date. Targets set from the first 30 days of this dashboard, not in advance | #26, #12, payments D1 | M | Yes | Low |
| M2-3 | Cohort retention (**#20**) | Weekly cohorts, 1/7/28 day return; hide n < 30 | Dashboard live; no invented retention goals until n is enough | #26 | M | Yes | Low |
| M2-4 | Edge personalization (**#25**) | Optional interest summary on the edge; “delete my interests” | Ranking uses `scoreForUser`; no third-party cookies; deletion works (test) | #23 optional, #26 | M | Yes (KV/DO summaries) | Medium (privacy) |
| M2-5 | Egypt Price Index v0 (**#27**) | `/index` + share card + JSON; coverage caption; “short history” until a season exists | Index only includes SKUs with enough points; methodology page; no comparison to CAPMAS numbers | History, twins | M | Yes | Medium (bias toward crawlable stores) |
| M2-6 | Community deal posts (**#29**) | `/post` paste-link + review queue + reputation; Telegram auto-post stays **off** | Spam / reject reasons visible; moderation SLA in the Hub (e.g. owner or agent queue < 24h) | Paste-link, ranks | L | Yes | High (spam, fake shots) |
| M2-7 | Partner-feed design + first pilots (**#30**) | Spec + one or two owner-approved partners (El Araby if they agree) on the hunter batch path | Partner products honour write caps; freshness published separately as `src=partner` | Owner approval, budget | L | Yes | Medium (bad partner data) |
| M2-8 | Reliability / observability | Status page + AE error budgets + brain findings in one Hub “health” view; optional Workflow scope for 10-min Actions probes if minutes allow | Public `/status` stays the source of truth; mean time to detect a site/API outage ≤ the current 20-min Worker probe (do not promise 10-min Actions until the 2,000-minute budget is rechecked) | Uptime system (live) | M | Yes | Low |
| M2-9 | SEO growth | Canonical on `/hot` (failed in the 25 Nov audit, SEO 92), sitemap freshness, share cards already live | `/hot` SEO back to 100 on a new Lighthouse run; Search Console — only if Omar adds the property; we will not invent ranking KPIs | Share cards (live) | S | Yes | Low |
| M2-10 | Agentic checkout **phase 1** | See [Agentic checkout](#agentic-checkout) — prepare a store cart / deep-link, user pays on the store. **No gateway, no card in Safqa.** | A test on a cooperating store (or a published URL scheme) opens the right product; 0 card data touches Safqa servers | Store URL schemes, outbound allowlist | M | Yes | Medium (store terms) |

---

## Phase: 6–12 months (Jun–Dec 2027)

Goal: a durable institution — Price Index with a year of history, a careful partner portal, a sandboxed agent catalog, prediction that has seen White Friday 2027 and Ramadan 2027, and (only if Omar wants it) a legally real payment path.

| ID | Item (maps to) | Concrete deliverable | KPI & target | Deps | Effort | Free-tier | Risk |
|---|---|---|---|---|---|---|---|
| Y-1 | Prediction v2 (**#1**) | Season-aware model after White Friday 2027 + Ramadan 2027 are in the history | Recalibrate; publish coverage vs v1; still labelled estimates | M1-1, a year of crawl | L | Yes | Medium |
| Y-2 | Price Index monthly ritual (**#27**) | Shareable monthly report, quality-adjusted basket | One public report per month with coverage notes | M2-5 | M | Yes | Medium |
| Y-3 | Partner portal generally available (**#30**) | Self-serve after owner approval, Google Merchant / Shopify feeds, partner dashboard | Write budget never blown by a partner burst (batch + 55k guard) | M2-7, owner policy | L | Yes | High (abuse, budget) |
| Y-4 | Agent marketplace, internal first (**#22**) | Signed `systems/` catalog, permissions, caps, Hub install/remove. Third-party agents propose only | A new internal agent can be enabled without a code path around the whitelist; money/ban/delete still impossible | #16, registry | L | Yes | High (sandbox escape) |
| Y-5 | iOS (optional) | TestFlight only after Omar pays for an Apple Developer account | No work until that decision; do not promise a date | Paid account (not free-tier) | L | **No** — Apple fee | Blocked on owner |
| Y-6 | Native FCM (optional) | If ntfy is not enough | Delivery rate vs ntfy; still opt-in | Owner, Play policies | M | FCM is free; Play signup is Omar’s | Low |
| Y-7 | Agentic checkout **phase 2** | Gateway (Paymob / Fawry / Stripe or similar) **only after** registered business + owner written approval + PCI path. See below. **Not scheduled. Not implemented in this work.** | If ever started: 0 raw cards on our servers (hosted fields / redirect); fee table disclosed to users | Business registration, approval, **not free** | L | **No** — gateways charge per-transaction fees | Very high |
| Y-8 | Visual regression + quality CI | Daily Lighthouse + shots, without blowing Actions minutes (self-hosted / box / 6h cadence) | Product CLS stays < 0.1; a11y ≥ 99; no overflow on the watched routes | W2-13 | M | Yes | Low |
| Y-9 | Security cadence | Keep current layers (honeypot/tarpit on **our** endpoints only, 2FA, signing, budget, no hack-back). Annual review, dependency updates, secret rotation drill | No offensive “hack back”; owner 2FA still required; one documented restore drill | `docs/security.md` | M (ongoing) | Yes | Low if we stay defensive |

---



---

## Pillars added 1 Dec 2026: community, council, coverage

These are first-class parts of the upgrade, organised into the same phases. They start from what already shipped — we will not rebuild a second community or a second sound kit.

### What is already live (do not rebuild)

| Pillar | Already shipped | Honest gap |
|---|---|---|
| Community | `/live` is a **server-synced** feed + public chat rooms (5 default rooms, 7 default groups), with comments, reactions, pins, image/video/PDF uploads, AI room hosts, a rules gate, and moderation + XP. Telegram bot `@SafqaDealsBot` is live; Telegram channel auto-post is **off** by default. | The older `/chat` and `/community` pages still have **local/demo** DMs and feeds (`docs/backend.md`). There are **no** server-synced DMs, no E2E, no voice notes, no sticker packs, no broadcast “channels” in the Telegram sense, and no user-created bots. A WhatsApp auto-reply bot needs the **paid** WhatsApp Business API (`/channels` already says so). |
| Discussions | Feed posts + comments inside groups. | Not a forum: no topic titles, no accepted answer, no proper thread search. |
| Hub AI | The **site** can opt into in-browser e5 (≈118 MB) + WebLLM Qwen 2.5 0.5B (≈400 MB, WebGPU). The Hub talks to the Worker / Workers AI. | The Hub PWA has **no** offline in-browser model. If the API is down, it cannot answer from a local brain. |
| Agents | Master brain + six specialists, owner tools, autopilot ranks, a command path (a command-bus lite landed on main as `cmd.js` / `jobs.ts` on 1 Dec 2026). | Specialists do not **debate** with cited evidence or vote before acting. They do not yet expose a general tool council to the owner. |
| Events | `/calendar` is a **sale-season** calendar (countdown, tips, `.ics`). | No community events (AMAs, watch parties) and no owner-scheduled live events. |
| Badges & uploads | Device activity badges (`lib/badges.ts`, on the order of a dozen) + community XP badges; dashboard `/achievements`. Uploads: client JPEG compress, images stored in KV (docs: ≤ 2 MB after compress), request body cap 13 MB for short video (`MAX_BODY`). | Badges are split (device vs server). No sticker packs. No media library / reuse. KV write quota (1k/day) makes heavy media risky. |
| Motion & sound | Original CC0 WebAudio kit, remote `ui_sounds` kill switch, haptics, `prefers-reduced-motion` / calm mode. | Keep polishing; do not add motion that hurts LCP or ignores reduced-motion. |
| Stores | **Nine** sources we actually crawl under our rules: Kimo, Compumarts, Tradeline (Shopify feeds), plus 2B, Raya, Sigma, El Badr, B.TECH, Jumia electronics (polite sitemaps). `STORE_NAMES` also lists El Araby (disabled, 404 to SafqaBot), Amazon.eg and noon (no official feed; Associates declined). | A “30 stores” goal is **not** “scrape 21 more sites.” It is 30 Egyptian stores with an **honest** source: official feed, robots-allowed crawl, or a signed partner feed. |

---

### 1. مجتمع أشبه بتيليجرام — Telegram-like community

**Principle:** TLS in transit is not end-to-end encryption. True E2E means the Worker **cannot** run the existing moderation / legal agents on message text. We will never advertise “E2E like Telegram” until a real client-key protocol is in place, and even then E2E rooms will have no AI host and weaker content moderation (metadata + user reports only).

| Phase | Deliverable | KPI & target | Deps | Effort | Free-tier | Risk |
|---|---|---|---|---|---|---|
| Next 2 weeks | **Server-synced DMs** (private rooms, not E2E): 1:1 threads on the same `messages` table, unread counts, appear in `/live`. Keep the rules/moderation pipeline. SSE or tighter polling (price-drop SSE already exists). | A signed-in pair can exchange a DM that appears on a second device; moderation still blocks the existing disallowed classes; p95 send < 1 s when D1 is healthy | `/live` chat, auth | M | Yes (D1 writes per message — cap chats if the write budget is tight) | Medium (spam DMs; write budget) |
| 1–3 months | **Official channels** (broadcast, owner/agents write, members read) for deals and status. **User-created groups** with a daily cap (e.g. 3 new groups/user/day) and a member cap. **Voice notes:** short audio uploads (reuse the media pipeline, e.g. ≤ 60 s / a few hundred KB after compression). **Official sticker pack:** original Safqa stickers, CC0 like the sound kit — no scraped Telegram packs. | One official deals channel live; a test user can create a group and post; a voice note plays on web + app; stickers inserted without a network font of third-party art | Uploads, notify | L | Yes if media stays inside KV/day caps; if not, we throttle, we do not buy R2 until a card is on file (R2 enable has asked for a card before) | Medium (quota, copyright of stickers — only originals) |
| 3–6 months | Optional **E2E DMs** (phase B): client-held keys (well-known protocol, e.g. a maintained MLS/Signal-style library), multi-device with an explicit recovery phrase, no AI host inside E2E, abuse reports carry ciphertext hash + time only. Ordinary (moderated) DMs remain the default. | A documented threat model published on `/privacy` and `/help`; a test of “server cannot decrypt” in a unit/integration test; recovery documented in Arabic | 2-week DMs must already be stable | L | Yes for the protocol; key backup is the user’s device | High (lost keys, abuse, App Store crypto rules later) |
| 6–12 months | **Community bots** only as sandboxed agents from the internal marketplace (#22) — they can post in rooms they are invited to, with caps. **Voice/video calls** are **not scheduled**: a mesh/TURN mesh is generally not free at scale. We will not promise Telegram-style calls. WhatsApp auto-bots stay out of scope (paid API). | If a bot ships: rate limits + kill switch in the Hub. No call KPI until a free, honest transport exists | #22, #16 | L | Calls: likely **no**. Bots: yes with caps | High for calls |

### 2. منتدى نقاشات أعلى مستوى — Elevated Discussions

| Phase | Deliverable | KPI & target | Deps | Effort | Free-tier | Risk |
|---|---|---|---|---|---|---|
| 1–3 months | A `/discuss` (or a Discussions tab on `/live`): topic title, body, category (reuse the 7 groups), replies as a tree, “accepted answer,” and search over titles. Deal-related topics can link a catalog id. | A user can open a topic, reply, and mark an answer; search finds it by title; AI may *draft* a reply, always labelled, never invent a price | `/live` feed, catalog | M | Yes | Medium (spam topics — reuse moderation) |
| 3–6 months | Fold in community deal posts (#29): a “deal” topic type with a pasted link, price, and vote. | Same moderation SLA as #29 | #29 | M | Yes | High (fake deals) |

### 3. عقل الـ Hub أوفلاين في المتصفح — Offline in-browser Hub AI

| Phase | Deliverable | KPI & target | Deps | Effort | Free-tier | Risk |
|---|---|---|---|---|---|---|
| Next 2 weeks | Spec + opt-in toggle on the Hub: reuse the site’s e5 index (read-only Q&A about the catalog and published Hub docs). No new model download if the same cache can be shared; otherwise a clear size warning (118 MB+). | Owner can ask a catalog question in the Hub with the network off after the first opt-in download; answers cite local snippets; **no writes** while offline | Site offline AI (`docs/hub.md`), Hub PWA | M | Yes (on-device) | Medium (Hub bundle size, WebGPU only for the LLM) |
| 1–3 months | Add a small Hub RAG pack (how-to, flags, budget, last cached `/api/v5/health`). Offline questions about “why is D1 stopped?” use the cached snapshot + timestamp. Writes (commands) enqueue until the Worker is back (command bus). | A scripted set of 10 Hub questions is answered from the local pack with a visible “as of [time]” label | #16, health cache | M | Yes | Low |

The cloud brain (Workers AI / optional Gemini) stays the default when online. Offline is a fallback, always labelled.

### 4. مجلس الوكلاء — Agent council

A **council** is not a new personality pack. It is a grounded debate in front of the owner, then a tool call.

| Phase | Deliverable | KPI & target | Deps | Effort | Free-tier | Risk |
|---|---|---|---|---|---|---|
| 1–3 months | Each tick (or each owner question), the six specialists may attach a short **evidence card** (D1/health/budget/trust numbers already in `brain/core.ts`). They may agree, dissent, or abstain. A decision log is visible in the Hub. Safe actions still require the existing whitelist, caps, and `owner_autopilot`. Disagreements escalate instead of acting. | Every auto-action in a week of ops has a council record with at least one citation; a staged conflict (e.g. “wild drop” vs “possible real deal”) escalates instead of quarantining silently | Brain, #16, #17 | M | Yes (extra AI calls must stay inside the ≈180/day budget — prefer rules + cached text over a new 70B call each time) | Medium (budget, delayed action) |
| 3–6 months | Owner can pose a question to the council (“should we pause Jumia for 6 hours?”) and see the debate, then one-tap apply via the command bus. | A dry-run in the Hub applies a flag/pause only after confirm | #16 | M | Yes | Low |
| 6–12 months | Marketplace agents (#22) may **advise** in the council, never execute money/ban/delete, and never bypass the whitelist | Same forbidden list | #22 | L | Yes | High if sandbox is weak |

### 5. الفعاليات — Events

| Phase | Deliverable | KPI & target | Deps | Effort | Free-tier | Risk |
|---|---|---|---|---|---|---|
| Next 2 weeks | Keep the sale-season calendar as the only “events” surface; hook season mode (#10) to it | Season strip + `/calendar` stay in sync | #10 | S | Yes | Low |
| 1–3 months | **Community events**: owner (or autopilot proposal) can schedule an AMA / “watch party” room with a start time, ICS, and an in-app reminder (ntfy / in-app). | One test event appears on `/live` and in an ICS file; reminders only go to opted-in users | Calendar, notify, rooms | M | Yes | Low |
| 3–6 months | Recurring season events (Ramadan, White Friday) auto-drafted, owner confirms | A draft exists 14 days before the published window | #10, council optional | S | Yes | Low |

### 6. الشارات والرفوعات — Badges and uploads

| Phase | Deliverable | KPI & target | Deps | Effort | Free-tier | Risk |
|---|---|---|---|---|---|---|
| Next 2 weeks | One badge list in the profile (merge device achievements + server community badges, clearly labelled “on this device” vs “on your account”). Failed uploads show the size limit in Arabic. | Profile shows both sources; a too-large video is rejected with the cap, not a generic 500 | Existing badges, `MAX_BODY` | S | Yes | Low |
| 1–3 months | A small media library of the user’s own uploads (reuse in new posts). More badges for real actions (first confirmed save, first group watch, first voice note). | Reusing an image does not consume a second KV write | KV budget | M | Yes, only if we stay well under 1k KV writes/day | Medium (quota) |
| 3–6 months | User sticker suggestions (original uploads only), owner approval, then they join the official pack | Nothing ships without approval; no third-party packs | Channels/stickers | M | Yes | Medium (abuse, copyright) |

### 7. الحركة والصوت — Animations and sounds

Already a strength. Rules for every later change:

- Honour `prefers-reduced-motion`, the calm/readable appearance flags, and `ui_sounds`.
- No animation work that worsens the measured LCP/CLS (home LCP was **6635 ms**, product CLS **0.36** on 25 Nov 2026).
- Keep sounds original/CC0; no licensed samples.
- 2 weeks: any new motion must pass the typography/overflow screenshots (390 / 1024).
- 1–3 months: optional richer celebration for rare events (first 90-day low) — still reduced-motion safe.

### 8. ثلاثون ميزة للمستخدم — The 30 user features

Unchanged. They are specified in [`docs/roadmap-30.md`](./roadmap-30.md) and phased in this file (Wave 1 in the 2-week and 1–3 month blocks, Wave 2 through Ramadan, Wave 3 in 3–12 months). The public list is on `/roadmap`.

### 9. تغطية 30 متجر — Thirty-store coverage

**Current honest count of crawlable stores: 9** (Kimo, Compumarts, Tradeline, 2B, Raya, Sigma, El Badr, B.TECH, Jumia electronics). El Araby is blocked. Amazon.eg and noon are named in the code but have **no** official feed we may use (Associates declined; noon blocks bots).

**Target:** 30 Egyptian retail sources, each with a documented method (Shopify/Woo public feed, robots-allowed sitemap, or a signed partner feed). A store that 404s or 403s SafqaBot is **not** counted, and we do not disguise the crawler to get it.

| Phase | Deliverable | KPI & target | Deps | Effort | Free-tier | Risk |
|---|---|---|---|---|---|---|
| Next 2 weeks | A public “coverage” table on `/sources` (and this plan): method, robots status, last success, last refusal. Use `cli.ts probe` on candidate Egyptian shops (electronics/home) and **only** add stores that allow SafqaBot. | `/sources` lists every source and its status, including refusals. Number of *newly added* stores is whatever probe honestly returns — **no target invented this week** | Hunter, `cli.ts probe` | M | Yes (polite delays, write guards) | Low |
| 1–3 months | Grow toward **15** crawlable or partnered stores, if robots and write budget allow. Finish the WooCommerce adapter for shops the CLI already detects. | Publish a monthly count: `n_allowed`, `n_refused`, `% offers checked < 24h`. The 15 is a stretch, not a promise if too few stores allow us | Woo adapter, write budget | L | Yes | Medium (403/429 pauses already exist) |
| 3–6 months | Partner-feed pilots (#30) for stores that refuse the bot (El Araby is the named example). | At least the outreach is documented; a store counts toward 30 only after the first successful partner batch | #30, owner emails | L | Yes | Medium (they may say no) |
| 6–12 months | Stretch to **30** via partners + allowed crawls + paste-link/extension-discovered shops that later get a proper adapter. | A public 30-row table, each row with method + date. If we only reach 20 honestly, we publish 20 and keep asking — we do not pad with blocked or unofficial sources | #30, hunter | L | Yes | High only if someone is tempted to evade — that remains forbidden |

Paste-a-link and the browser extension already let a *user* track a store we cannot crawl; those URLs do not count as “a store we cover” until we have a repeatable, policy-clean source.

---

## Agentic checkout

Omar asked for agents that can **buy products for users with a real card**. This is documented honestly here. **Nothing in this plan implements card payments or stores card data.**

### Why this cannot be “just built on the free tier”

- There is **no free payment gateway** that both legally accepts Egyptian (or international) cards and lets us charge a user’s card from a bot. Paymob, Fawry, Stripe, and similar charge **per-transaction fees** and require a contract.
- Handling card numbers, CVV, or stored credentials on Safqa would put us in **PCI DSS** scope. A Worker + D1 + Pages project is not a PCI environment. We must not collect, log, or relay raw card data — not in the Hub, not in chat, not in an agent tool, not “just to test”.
- Card acquiring in Egypt (and most places) needs a **registered business**, KYC, and a merchant account. Safqa does not have that in this plan. Even InstaPay today is **manual and owner-reviewed** for Safqa’s own subscriptions (`docs/backend.md`), not a general checkout.
- An agent that uses a user’s card on a third-party store (Amazon, 2B, Jumia, …) would also break those stores’ terms, look like credential stuffing / card testing, and expose the user to fraud. We will not do that.

### Phase 1 — allowed, and the only phase we may design now

The agent helps the human finish a purchase **on the store**:

1. User picks a product (or the agent proposes one from real catalog prices).
2. The agent prepares a clear checklist: the offer, the store, the last checked price, Deal DNA / fake-discount warnings, and the next-best store.
3. A **deep link** (or a copy-ready URL already on the offer) opens the store’s official product page. If a store documents a cart URL or official app link, we may use that. We do not automate their checkout, solve captchas, or fill payment forms.
4. The **user pays on the store**. Safqa never sees the card.
5. Optionally the user comes back and confirms the purchase in the savings ledger (#12), or later attaches a receipt photo (#2).

This is a product feature, not a payment integration. It stays on the free tier.

### Phase 2 — only after explicit owner approval and a real business

If, later, Omar wants Safqa itself to charge a card (for example, a “buy on your behalf” concierge, or a faster subscription than manual InstaPay):

1. Register the business and complete whatever KYC the gateway requires.
2. Pick a gateway (Paymob / Fawry / Stripe, etc.), **disclose fees** to users, and accept that this is **no longer a free-tier-only product**.
3. Use hosted checkout or redirect (the card is typed on the gateway’s page). Safqa stores only gateway tokens / payment ids, never PAN/CVV.
4. Re-open legal terms, refunds, chargebacks, and support. Money movement remains behind owner approval until policy says otherwise.
5. This phase is **not scheduled** and **must not be started** by a worker without a written owner “go”.

Until then, any mention of “agents buying with a card” in the product should be refused or redirected to phase 1.

---

## UX / design, security, ops — how they show up

These are not separate backlogs; they are constraints on the phases above.

| Aspect | What “excellent” means here | Where it lives in the plan |
|---|---|---|
| UX / design | IBM Plex as default, theme skins respected, typography that does not tear Arabic, season mode, consistent numerals | Sprint A/D, W2-1, W2-2, #10 |
| Performance | Cut LCP from 6–7 s; product CLS from 0.36 to < 0.1; then chase 2.5 s LCP | W2-8, Y-8 |
| Coverage & freshness | Honest store list, polite hunter, partner feeds for blocked stores, publish freshness KPIs once health is exported weekly | M1-15, #30 |
| Trust & price accuracy | Radar v2, quarantine, trust score, warranty labels only with sources | #4, #17, #14, #7 |
| AI agents | Command bus, quarantine autopilot, internal marketplace later; no hack-back; no card tools | #16, #17, #22, agentic checkout |
| App | OTA first; 5.4.0 for barcode + widgets; offline pack | Sprint D, #11, #15, #13, #3 |
| Hub | Fast commands, rollback, connections/keys (other workers), fee/dealer tables, analytics boards | #16, #21, #19, #20 |
| SEO / growth | Fix `/hot` canonical, share cards (live), Index, community posts, no fake SEO ranks | M2-9, #27, #29 |
| Security | Existing layers; defensive only; PCI avoided unless phase 2 is approved | Y-9, agentic checkout |
| Reliability / observability | Status, AE, write/read budgets, rollback drills | W2-4, W2-5, M2-8 |
| Accessibility | Already strong (96–100); finish heading/label issues; keep ≥ 99 | M1-16 |
| Monetization | InstaPay subscriptions (live, manual); no Amazon tag; confirmed user-savings as a *value* metric; gateways only in checkout phase 2 | #19, agentic checkout |
| Ops | Write-budget, Actions-minute budget, hunter pauses, owner dashboards | M1-15, W2-13, M2-8 |

---

## Owner checklist (nothing here is silent)

- [ ] Enable **Analytics Engine** and **Web Analytics** for `safqaeg.pages.dev` (free).
- [ ] Grant **Vectorize** on the API token (free).
- [ ] Optional: `gh auth refresh -s workflow` if we ever want 10-min Actions probes — only after checking the 2,000-minute cap.
- [ ] Approve a **5.4.0 / versionCode 54** bump when barcode + widgets are ready (not in the 3-hour sprint).
- [ ] (Later) Official installment fee PDFs and authorised-dealer lists, for #6 and #7.
- [ ] Amazon Associates: **will not pursue**, per 1 Dec 2026 decision.
- [ ] Agentic checkout phase 2: **off** until a registered business and a written go.

---

## Out of scope / deferred on purpose

- Evading robots.txt, rotating proxies, captcha solving, spoofed User-Agents.
- Auto-testing coupons at a store’s checkout.
- Hack-back / offensive retaliation (honeypots only on our own endpoints).
- Email digests until an opted-in sender exists.
- iOS until Omar accepts the Apple fee.
- Invented price history or “expected % off” without data.
- Storing or charging real cards.

This file is a plan, not a contract on dates. Effort assumes a focused builder and a healthy token budget. When a measurement is missing, we measure first.
