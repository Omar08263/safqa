# ⚡ عروض لايف — live deal pipeline (6.4.0, 2026-12-09)

Deals the hunter or the Worker detect reach every open browser within seconds, with a «جديد» badge for 6 h.

| Stage | Where | What |
|---|---|---|
| 1 Discover | `safqa-hunter/safqa/src/live.ts` | Shopify sitemap `<lastmod>` deltas (or a rotating `products.json` window when lastmod is noisy), WooCommerce Store API `orderby=modified`, JSON-LD sitemap lastmod for an opt-in list. Conditional GET (ETag / If-Modified-Since). |
| 2 Fetch | `politeFetch` | SafqaBot UA, robots.txt per URL, ≥2.5 s per host, 401/403 → cool-down, 429/503 → stop + Retry-After. Never evades. |
| 3 Extract + validate | `extract()`, `checkItem()` | Store JSON / JSON-LD / OG → zod → placeholder-price gate. |
| 4 Detect | `apps/edge/src/live/deals.ts` `classifyLive()` (+ hunter `evidence()`) | Real drop vs. last stored price (≥5%), below 30-day median (≥8%), or new low (≥3%, ≥3 observations). >80% = parse error, ignored. Store «was» price alone never qualifies. |
| 5 Publish | `saveOffers()` → buffer → `flushLive()`; `POST /api/v5/hunter/live-deals` | One Durable Object RPC per invocation. `LiveDealsDO` (SQLite, free plan) keeps 150 deals / 72 h and fans out over hibernating WebSockets. KV `live-deals` copy ≤ every 10 min as a cold fallback. |
| 6 Display | `apps/web/src/features/live-deals/` | Live row on Home, arrival animation, «جديد» badge, «جديد بس» filter, opt-in browser notification. WebSocket first, 20 s ETag short-poll fallback. |

API: `GET /api/v5/live-deals?since=SEQ` (ETag → 304), `GET /api/v5/live-deals/ws` (WebSocket), `POST /api/v5/hunter/live-deals` (HUNTER_TOKEN).

Cadence: `safqa-live-deals.yml` every 10 min (public repo → free minutes); per-store intervals Woo 10 / Shopify 20 / sitemap 60 min; 30 items per store, 7-minute run cap. No new Cloudflare cron (the 5 account crons are used): the existing crons and the hunter batch route flush the buffer.
