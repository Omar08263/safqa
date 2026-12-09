# Safqa v6 — open-source integrations

Every v6 system is registered in **`apps/edge/src/systems/registry.ts`** (`SYSTEMS`), has one
remote-config flag (`sys_*`, default ON until a row exists), and is visible/switchable in
**Safqa Hub → 🧩 الأنظمة** (`GET /api/v6/hub/systems`, `POST /api/v6/hub/systems/:id`).
The master AI (`apps/edge/src/brain`) senses them every tick (`Signals.systems`) and turns
problems into findings (outages, stale twins index, low accessibility score). Guarded flags can
be rolled back by «حارس» like any other feature. Public list: `GET /api/v6/systems`, page `/systems`.

Rules kept: free tiers only, no D1 writes on hot paths (D1 was capped on 2026-11-25), honest
User-Agent, no bypass of any site's bot protection, push only to people who opted in, no fake data.

| # | System (flag) | Open-source basis · license | What we built / added | Where it lives | Status |
|---|---|---|---|---|---|
| 1 | 🔔 جرس الموبايل — phone push (`sys_ntfy`) | [ntfy](https://github.com/binwiederhier/ntfy) · Apache-2.0 / GPL-2.0 (we only call the public ntfy.sh HTTP API) | Private per-user topic = HMAC(JWT_SECRET, user id) — never stored; opt-in is one `user_kv` row (`sys:ntfy`). Smart alerts (instant + digest) and owner escalations (`notifyOwner`) also ring the phone. Test push endpoint. | `apps/edge/src/systems/ntfy.ts`, `catalog/smart.ts`, `autopilot.ts` · web `src/v6/ntfy.tsx` (in /smart → التنبيهات الذكية) · Hub owner bell | Live. Opt-in saving needs D1 writes (works after the 02:00 Cairo reset). |
| 2 | 🧬 توأم المنتج — cross-store twins (`sys_twins`) | Entity-resolution approach of [dedupe](https://github.com/dedupeio/dedupe) (MIT) + [multilingual-e5-small](https://huggingface.co/intfloat/multilingual-e5-small) (MIT) embeddings already built for offline AI | Our matcher (no copied code): cosine ≥0.90 blocking on the existing int8 index, then hard guards — cross-store only, brand, variant words (Pro/Ti/XT/DDR4…), first model number, model codes (FX607VU≠FX607VJ), capacities (TB→GB, inch, W, mAh…), price ratio 0.55–1.8, stricter similarity for big gaps. 928/16,256 products matched; 256 static shards; top price gaps for the owner. | `deploy/ai/twins.py` (runs in `deploy/pages/deploy.sh`) → `/ai/twins/*.json` · web `src/v6/twins.tsx` on `/p/:id` · Hub top gaps | Live. Rebuilds on every Pages deploy (~1 s). |
| 3 | 🪧 كارت المشاركة + rich results (`sys_seo`) | Idea of [prerender](https://github.com/prerender/prerender) (MIT) + schema.org Product / Open Graph | Pages Function rewrites `<head>` of `/p/:id` with HTMLRewriter (no headless browser): real title + price, product photo for WhatsApp/Facebook/Telegram/X, canonical, `product:price:*`, JSON-LD `Product` + `Offer`/`AggregateOffer`. Reads `/api/v6/card/:id` — edge-cached 30 min, read-only (never triggers a recrawl). | `apps/web/functions/p/[id].ts` · `apps/edge/src/systems/api.ts` | Live. Deploy scripts now run wrangler from `apps/web` so the function ships. |
| 4 | 🟢 نبض صفقة — uptime/status (`sys_uptime`) | [Upptime](https://github.com/upptime/upptime) (MIT) | 6 checks (site, product page + share card, API/D1, catalog, Hub, APK release). Worker cron every 20 min → one KV blob (72 writes/day), 7-day history, incidents. Public `/status`; Hub card; brain finding on outages. The GitHub Actions version (10 min, `status-data` branch) is ready. | `apps/edge/src/systems/uptime.ts`, `/api/v6/status` · `deploy/status/probe.mjs`, `deploy/status/pulse.yml` · web `src/v6/status.tsx` | Live (Worker cron). Actions workflow **staged**: gh token lacks `workflow` scope. |
| 5 | ♿ مفتّش الجودة — quality audit (`sys_quality`) | [Lighthouse](https://github.com/GoogleChrome/lighthouse) (Apache-2.0), accessibility via [axe-core](https://github.com/dequelabs/axe-core) (MPL-2.0) | 5 key pages (home, hot, product, smart, status), mobile; scores + top failing audits → `status-data/quality/latest.json` (+90-day history). Hub shows findings; brain flags accessibility < 85. | `deploy/status/quality.mjs`, `deploy/status/pulse.yml` (daily 03:30 Cairo) | First run done from the box (perf 52 · a11y 99 · best-practices 99 · SEO 95). Daily Actions run staged (same scope issue). |

## Considered, not added (yet)

- **Semantic search / similar products**: already in Safqa (offline-AI e5 index in the browser), so v6 reuses that index for twins instead of duplicating it. A Vectorize version needs a token with Vectorize permission.
- **Privacy-first analytics (Plausible/Umami model)**: Cloudflare Web Analytics is free and cookie-less, but creating the site needs an API token with the RUM write permission (the current token can only list) or a one-time dashboard click. Then it's one `<script>` tag.
- **Analytics Engine price observations**: hooks exist (T-1); the binding needs the one-time free enable in the dashboard.
- **Novu / Knock-style notification workflows**: ntfy + Telegram + in-app cover it on the free stack; email stays off until an opted-in sender exists.
- **GrowthBook-style experiments**: flags already have percentage rollouts; measuring needs event writes, so this waits for the D1 budget redesign (T-1).

## One-time owner steps

1. `gh auth refresh -s workflow` on the box (or add the `workflow` scope to the token), then copy
   `deploy/status/pulse.yml` → `.github/workflows/pulse.yml` and un-ignore it in `.gitignore`.
   That moves uptime to 10-minute Actions probes and turns on the daily Lighthouse run.
2. Optional: enable Cloudflare Web Analytics for `safqaeg.pages.dev` (free) for the analytics system.

## 2026-12-09 — OSS shortlist (admin, product fetching, data quality, protection, control, always-live) + what shipped

Omar's ask (t231u/t233u/t234u): integrate the best free GitHub projects for administration and for real product fetching,
plus protection, control, integration, AI, planning and always-live operation, and make **the best deals the most prominent
and fastest thing on the site**. Stars/license/last push read with `gh api repos/<repo>` on 2026-12-09 (Cairo).
Extends `docs/upgrade-catalog.md` (not repeated here: UI, search, PWA, i18n, a11y, mobile). Legend: ✔ in Safqa · ✅ adopt
(lane noted) · 🟡 later/conditional · ⛔ rejected (reason). Copyleft (AGPL/GPL) is never embedded.

### Shipped today

1. **Evidence-ranked «أحسن الصفقات دلوقتي» — first on Home** (`apps/edge/src/catalog/deal-rank.ts`, `home-deals.ts`,
   `apps/web/src/components/top-deals.tsx`, `src/lib/home-top.ts`). Ranking = observed drop that IS today's price (same store,
   ±2%) › below its own 30-day median › store claim (half weight, ranked last). Hard gates: no re-read in 72 h → out; placeholder
   (≥1,000,000), ×20 and >80% evidence ignored; inflated «was» (≥5× price) ignored; ≤3 per store; real titles only.
   Served slim from the existing KV snapshot by `GET /api/v5/home-top` (edge cache 60 s + 240 s SWR, **zero new DB reads per
   visit**, build adds ≤2 bounded IN-list reads inside the existing home-deals cron step). The request starts from `<head>`
   (`public/appearance.js`), the first two photos are preloaded, and a 6-hour device copy renders on the first frame.
2. **Price-history sanity** (`apps/edge/src/catalog/price-sanity.ts`): sentinel prices (1,000,000+, 99999, 123456…) and ×20
   mis-scales are removed before `low`/`med30`, and a drop is never recorded from a placeholder (ops finding: RAM 1,010 EGP vs
   med30 1,010,000).
3. **Hunter observation gate** (safqa-hunter `safqa/src/validate.ts`): sentinel prices fail the item; a sentinel or ×20
   «was» price is dropped to null (the item stays).

### A. Product fetching & extraction

| Repo | ★ | License | Last push | Verdict | Use in Safqa |
|---|---|---|---|---|---|
| [scrapinghub/extruct](https://github.com/scrapinghub/extruct) | 991 | BSD-3-Clause | 2026-10-15 | ✔ ported (TS) + parity oracle | JSON-LD/microdata/OG layers in hunter `extract/jsonld.ts`; `scripts/extruct-parity.py` keeps the port honest |
| [scrapinghub/price-parser](https://github.com/scrapinghub/price-parser) | 353 | BSD-3-Clause | 2026-11-02 | ✔ ported ideas | Arabic-Indic digits, decimal-comma EGP, installment/range guards in hunter `text.ts`; **today:** sentinel-price gate (`validate.ts`) |
| [scrapy/protego](https://github.com/scrapy/protego) | 100 | BSD-3-Clause | 2026-12-01 | ✔ parity oracle | RFC 9309 matcher, 0 diffs on 73 real robots files |
| [apify/crawlee](https://github.com/apify/crawlee) | 26,709 | Apache-2.0 | 2026-12-09 | ✔ base of safqa-hunter (fork) | request queue/retries; its fingerprinting HTTP client is deliberately not used |
| [harlan-zw/mdream](https://github.com/harlan-zw/mdream) | 1,032 | MIT | 2026-12-08 | ✔ in hunter | HTML→markdown price-candidate layer (1–5 ms) |
| [adbar/trafilatura](https://github.com/adbar/trafilatura) | 7,309 | Apache-2.0 | 2026-12-07 | 🟡 reference | article text — not needed for prices |
| [microlinkhq/metascraper](https://github.com/microlinkhq/metascraper) | 2,756 | MIT | 2026-12-06 | 🟡 W3 | nicer titles/images for pasted links only |
| [unclecode/crawl4ai](https://github.com/unclecode/crawl4ai) | 88,658 | Apache-2.0 | 2026-11-30 | ⛔ | browser/LLM-centric, heavy; structured data already covers 90%+ |
| [dgtlmoon/changedetection.io](https://github.com/dgtlmoon/changedetection.io) | 36,294 | Apache-2.0 | 2026-12-07 | ✔ semantics ported | hunter `watch.ts` (drop/rise/restock/sold-out from stored snapshots); **today:** edge ranker uses the same «observed change» rule |
| [scrapinghub/dateparser](https://github.com/scrapinghub/dateparser) | 2,868 | BSD-3-Clause | 2026-12-08 | 🟡 | Arabic «منذ ساعتين» dates if a store shows them; not needed yet |
| [schemaorg/schemaorg](https://github.com/schemaorg/schemaorg) | 6,332 | Apache-2.0 | 2026-12-08 | ✔ vocabulary | Product/Offer/AggregateOffer read in hunter and emitted in `/p/:id` share cards |

### B. Matching, dedup & data quality

| Repo | ★ | License | Last push | Verdict | Use in Safqa |
|---|---|---|---|---|---|
| [dedupeio/dedupe](https://github.com/dedupeio/dedupe) | 4,535 | MIT | 2025-07-29 | ✔ approach | twins matcher (blocking + hard guards) |
| [moj-analytical-services/splink](https://github.com/moj-analytical-services/splink) | 2,629 | MIT | 2026-12-08 | ✔ offline lane | hunter `scripts/splink_link.py` |
| [rapidfuzz/RapidFuzz](https://github.com/rapidfuzz/RapidFuzz) | 4,243 | MIT | 2026-12-08 | ✔ equivalent in TS | hunter uses `fuzzball` (same algorithms, JS) |
| [fivetran/great_expectations](https://github.com/fivetran/great_expectations) | 11,976 | Apache-2.0 | 2026-12-07 | ✔ ideas, ⛔ runtime | Python/heavy; we ported the *expectations*: **today** `price-sanity.ts` (sentinel ≥1,000,000, ×20 outliers) before low/med30 and before a drop is recorded |
| [frictionlessdata/frictionless-py](https://github.com/frictionlessdata/frictionless-py) | 862 | MIT | 2026-11-24 | 🟡 | schema-validate the offline snapshot exports |
| [pola-rs/polars](https://github.com/pola-rs/polars) | 40,797 | MIT | 2026-12-09 | 🟡 offline | fast analytics over hunt JSONL on the box/Actions |
| [duckdb/duckdb](https://github.com/duckdb/duckdb) | 43,883 | MIT | 2026-12-08 | 🟡 offline | SQL over JSONL/Parquet price history for audits |
| [zentity-io/zentity](https://github.com/zentity-io/zentity) | 172 | Apache-2.0 | 2026-10-13 | ⛔ | needs Elasticsearch |
| [akaszynski/keepa](https://github.com/akaszynski/keepa) | 326 | Apache-2.0 | 2026-10-30 | ⛔ | Keepa API is paid; we keep our own history |

### C. Admin / Hub / control

| Repo | ★ | License | Last push | Verdict | Use in Safqa |
|---|---|---|---|---|---|
| [TanStack/table](https://github.com/TanStack/table) | 28,771 | MIT | 2026-12-07 | 🟡 W3 | sortable store-health / crawl-log tables (Hub is no-build: vendored ESM) |
| [marmelab/react-admin](https://github.com/marmelab/react-admin) | 27,019 | MIT | 2026-12-08 | ⛔ | Hub rewrite; not worth it |
| [refinedev/refine](https://github.com/refinedev/refine) | 36,122 | MIT | 2026-09-10 | ⛔ | same (also quiet since 2026-09) |
| [appsmithorg/appsmith](https://github.com/appsmithorg/appsmith) | 41,354 | Apache-2.0 | 2026-12-09 | ⛔ | needs a server/VM |
| [ToolJet/ToolJet](https://github.com/ToolJet/ToolJet) | 41,375 | AGPL-3.0 | 2026-12-08 | ⛔ | AGPL + server |
| [directus/directus](https://github.com/directus/directus) | 39,075 | NOASSERTION | 2026-12-08 | ⛔ | BSL-style license + server |
| [pocketbase/pocketbase](https://github.com/pocketbase/pocketbase) | 61,628 | MIT | 2026-10-26 (archived) | ⛔ | archived upstream; would add a second DB |
| [open-feature/js-sdk](https://github.com/open-feature/js-sdk) | 293 | Apache-2.0 | 2026-12-08 | 🟡 | standard flag API over our `remote-config` flags if we ever swap providers |
| [Flagsmith/flagsmith](https://github.com/Flagsmith/flagsmith) | 10,625 | BSD-3-Clause | 2026-12-08 | ⛔ self-host | our KV flags + % rollouts already cover it |
| [Unleash/unleash](https://github.com/Unleash/unleash) | 14,373 | AGPL-3.0 | 2026-12-08 | ⛔ | AGPL server |
| [growthbook/growthbook](https://github.com/growthbook/growthbook) | 8,701 | NOASSERTION | 2026-12-09 | 🟡 | experiments later (needs event writes; D1 budget) |
| [apache/casbin](https://github.com/apache/casbin) | 20,540 | Apache-2.0 | 2026-12-06 | 🟡 | RBAC policy model for Hub roles (owner/ops/viewer) — current role check is code-level |
| [openfga/openfga](https://github.com/openfga/openfga) | 6,262 | Apache-2.0 | 2026-12-08 | ⛔ | needs a server |
| [permitio/opal](https://github.com/permitio/opal) | 5,531 | Apache-2.0 | 2026-12-07 | ⛔ | needs a server |

### D. Always-live ops: uptime, health, jobs, auto-recovery

| Repo | ★ | License | Last push | Verdict | Use in Safqa |
|---|---|---|---|---|---|
| [upptime/upptime](https://github.com/upptime/upptime) | 17,230 | MIT | 2026-12-08 | ✔ | `sys_uptime` (Worker cron + staged Actions) |
| [louislam/uptime-kuma](https://github.com/louislam/uptime-kuma) | 95,355 | MIT | 2026-12-09 | ⛔ | needs an always-on host |
| [TwiN/gatus](https://github.com/TwiN/gatus) | 13,073 | Apache-2.0 | 2026-12-02 | 🟡 | Go single binary; Actions-only mode possible; Upptime covers it |
| [healthchecks/healthchecks](https://github.com/healthchecks/healthchecks) | 10,594 | BSD-3-Clause | 2026-12-07 | 🟡 | dead-man switch for the hunter cron (free hosted tier) — needs Omar's account |
| [openstatusHQ/openstatus](https://github.com/openstatusHQ/openstatus) | 9,301 | AGPL-3.0 | 2026-12-08 | ⛔ | AGPL |
| [triggerdotdev/trigger.dev](https://github.com/triggerdotdev/trigger.dev) | 16,921 | Apache-2.0 | 2026-12-08 | ⛔ | server or paid cloud for our volume |
| [inngest/inngest](https://github.com/inngest/inngest) | 6,108 | NOASSERTION | 2026-12-09 | ⛔ | same |
| [taskforcesh/bullmq](https://github.com/taskforcesh/bullmq) | 9,660 | MIT | 2026-12-09 | ⛔ | needs Redis; Workers cron + KV locks used instead |
| [kestra-io/kestra](https://github.com/kestra-io/kestra) | 30,484 | Apache-2.0 | 2026-12-08 | ⛔ | JVM server |
| [windmill-labs/windmill](https://github.com/windmill-labs/windmill) | 19,036 | NOASSERTION | 2026-12-09 | ⛔ | server |
| [getsentry/sentry-javascript](https://github.com/getsentry/sentry-javascript) | 8,806 | NOASSERTION | 2026-12-09 | ✅ W2 (T-31) | waits on Omar's free account |
| [SigNoz/signoz](https://github.com/SigNoz/signoz) | 32,818 | NOASSERTION | 2026-12-08 | ⛔ | server |

### E. Protection (defensive)

| Repo | ★ | License | Last push | Verdict | Use in Safqa |
|---|---|---|---|---|---|
| [gitleaks/gitleaks](https://github.com/gitleaks/gitleaks) | 31,664 | MIT | 2026-11-25 | ✔ W1 | secret scanning in CI |
| [google/osv-scanner](https://github.com/google/osv-scanner) | 11,739 | Apache-2.0 | 2026-12-08 | ✔ W1 | dependency vulns |
| [coreruleset/coreruleset](https://github.com/coreruleset/coreruleset) | 3,395 | Apache-2.0 | 2026-12-09 | 🟡 reference | WAF rule ideas; CF free WAF managed rules are the runtime |
| [OWASP/CheatSheetSeries](https://github.com/OWASP/CheatSheetSeries) | 34,383 | CC-BY-SA-4.0 | 2026-12-08 | ✔ reference | CC-BY-SA docs (not code) |
| [panva/jose](https://github.com/panva/jose) | 7,916 | MIT | 2026-12-08 | 🟡 W3 | audited JWT verify replacing hand-rolled HS256 |
| [cloudflare/workers-oauth-provider](https://github.com/cloudflare/workers-oauth-provider) | 1,909 | MIT | 2026-12-08 | 🟡 | if Safqa ever exposes an MCP/OAuth API to partners |

### F. Integration, AI, planning, analytics

| Repo | ★ | License | Last push | Verdict | Use in Safqa |
|---|---|---|---|---|---|
| [honojs/hono](https://github.com/honojs/hono) | 33,454 | MIT | 2026-12-08 | 🟡 | router for new Worker modules (we have our own `on()` router) |
| [cloudflare/workers-sdk](https://github.com/cloudflare/workers-sdk) | 4,794 | Apache-2.0 | 2026-12-09 | ✔ | wrangler |
| [n8n-io/n8n](https://github.com/n8n-io/n8n) | 213,553 | NOASSERTION | 2026-12-09 | ⛔ | Sustainable-use license + server |
| [activepieces/activepieces](https://github.com/activepieces/activepieces) | 25,963 | NOASSERTION | 2026-12-08 | ⛔ | server |
| [promptfoo/promptfoo](https://github.com/promptfoo/promptfoo) | 28,161 | MIT | 2026-12-08 | ✅ W2 (T-31) | red-team gate/ops prompts |
| [langfuse/langfuse](https://github.com/langfuse/langfuse) | 38,373 | NOASSERTION | 2026-12-08 | 🟡 | LLM tracing for the DeepSeek ops agents — cloud free tier needs Omar's account |
| [huggingface/text-embeddings-inference](https://github.com/huggingface/text-embeddings-inference) | 5,160 | Apache-2.0 | 2026-12-08 | ⛔ | GPU server; we run e5 in-browser/ONNX |
| [umami-software/umami](https://github.com/umami-software/umami) | 40,680 | MIT | 2026-12-08 | 🟡 | MIT analytics — needs a host+DB; CF Web Analytics preferred |
| [plausible/analytics](https://github.com/plausible/analytics) | 30,064 | AGPL-3.0 | 2026-12-08 | ⛔ | AGPL |
| [makeplane/plane](https://github.com/makeplane/plane) | 63,975 | AGPL-3.0 | 2026-12-08 | ⛔ | AGPL; GitHub Projects/Issues is enough for planning |
| [toeverything/AFFiNE](https://github.com/toeverything/AFFiNE) | 82,632 | NOASSERTION | 2026-12-09 | ⛔ | not needed |
| [GoogleChrome/lighthouse-ci](https://github.com/GoogleChrome/lighthouse-ci) | 7,179 | Apache-2.0 | 2026-12-05 | ✅ W2 (T-31) | perf budgets |
| [grafana/k6](https://github.com/grafana/k6) | 32,503 | AGPL-3.0 | 2026-12-09 | ⛔ embed / 🟡 local tool | AGPL — fine only as a local CLI, never shipped |
| [nextapps-de/flexsearch](https://github.com/nextapps-de/flexsearch) | 13,825 | Apache-2.0 | 2026-06-28 | ⛔ | uFuzzy + FTS5 already chosen |

### Deliberately rejected (and why)

- **Anything that disguises the crawler or evades blocking** (undetected-chromedriver, puppeteer/playwright-stealth, curl-impersonate-style
  TLS fingerprinting, proxy/IP rotators, captcha solvers): against Safqa's crawling rules. ⚠️ Finding: safqa-hunter
  `safqa/src/adapters/mega.ts` (Noon + Amazon) still uses `impit`/`impers` browser-TLS impersonation and the
  `safqa-mega-hunt.yml` / `safqa-hot-lane.yml` workflows start a WARP egress pool (`usque`). Left untouched here on purpose —
  it is pending Omar's decision; the recommended fix is to route those two stores through `politeFetch` (SafqaBot UA, robots.txt)
  or official feeds/affiliate APIs only.
- Server-bound tools (Uptime Kuma, BullMQ/Redis, Trigger.dev, Kestra, Windmill, Appsmith, Directus, SigNoz, OpenFGA): no free
  always-on host on our stack; Workers cron + KV + D1/Turso cover the same jobs.
- AGPL/GPL servers (Unleash, Plausible, Plane, ToolJet, OpenStatus, k6 when shipped): copyleft.
- Paid data (Keepa API): we build our own history.

### Pending / next

- Hub «صحة المتاجر» coverage table on TanStack Table (store → last good run, extracted/fetched, invalid, freshness p50/p90).
- 2b.com.eg: its sitemap now lists 404 pages (dry run 2026-12-09: 18 fetched, 0 extracted) → re-probe the sitemap.
- healthchecks.io dead-man switch + Langfuse traces need Omar's free accounts.
