# Safqa — the 30 approved features (Dec 2026)

Owner approved all 30 on Dec 1. Status as of the first build round. "Existing" = already shipped before this round
(audited in code). D1 rule for everything below: no scheduled full scans; aggregates are computed at most once per
TTL and served Cache API → KV; per-request SQL is PK or indexed `LIMIT` only.

| # | Feature | Status | Where |
|---|---------|--------|-------|
| 1 | Price history chart + buy-now/wait advice | Existing | `/p/:id` (SeriesChart + PredictionCard) |
| 2 | Target-price alerts | Existing | `/watchlist` target price + alerts `targetHit` |
| 3 | Same product across stores | Existing | `/p/:id` «الأسعار في كل المتاجر», `/compare`, twins |
| 4 | Coupons tested/verified | Existing + upgraded | `/coupons`: «✓ اتأكد» only after ≥3 real "worked" votes and ≥70% success; otherwise «لسه متأكدناش منه» |
| 5 | Hot/cold voting | Existing | VoteBar, `/api/v5/vote` |
| 6 | Points, levels, badges | Existing | XP + ranks + community badges; T-18 verified seals |
| 7 | Weekly top hunters | **New** | `/leaderboard` (week/all), `GET /api/v6/leaderboard` (xp_log(at) index, 1 h cache) |
| 8 | Shareable wishlists | Existing | `/collections` share by link/QR, `/shared` |
| 9 | Share image for WhatsApp/Facebook | **New** | «صورة للمشاركة» on `/p/:id`: 1080×1350 PNG canvas, Web Share API; photos via allow-listed `/api/v6/img` |
| 10 | Image search | **New** | `/lens`: photo without barcode → Workers AI vision → catalog search sorted by price (`POST /api/v6/lens/photo`) |
| 11 | Voice search (Egyptian Arabic) | Existing + upgraded | `/voice`: browser speech, or Whisper (`@cf/openai/whisper-large-v3-turbo`, `POST /api/v6/voice`) where unsupported |
| 12 | Budget AI shopping assistant | Existing | `/assistant`, `/voice` budget intent |
| 13 | Fake-discount detector | Existing | `/p/:id` «رادار الخصم الوهمي» |
| 14 | Store ratings (delivery, returns, service) | **New** | `/stores` column + rate form; `store_ratings` table |
| 15 | Flash countdowns | Existing + upgraded | event countdowns; coupon expiry countdown when < 7 days |
| 16 | Daily/weekly digest (opt-in) | Existing | double opt-in email digest, smart push/Telegram |
| 17 | Monthly savings tracker | Existing | `/savings` |
| 18 | Supermarket prices + cheapest basket | Not built | No supermarket is in the catalog yet; needs store ingestion first (30-store plan). No fake prices. |
| 19 | Installment plans comparison | Partial (existing calculators) | `/toolbox` installment calculators. No published, machine-readable plan data → no comparison table. |
| 20 | Bank/card offers per product | Not built | No real, licensed data source. Will not invent offers. |
| 21 | Nearby branch map | **New** | `/nearby`: OpenStreetMap branches (Overpass, on demand), OSM tiles, online prices labelled as online |
| 22 | Occasion pages | Existing (T-17) | occasions control + `/calendar` |
| 23 | Android home-screen widget | Not built | Needs a native module + a new APK build (cannot ship over OTA). Next app release. |
| 24 | Offline favorites/lists | Existing + upgraded | PWA shell offline; collections/savings local; SW v10 keeps last copy of public product/deal reads |
| 25 | More themes | **New** | Mint, Soft rose, Pure black (OLED), Nile night |
| 26 | Referral invites with perks | **New** | `/referral` server link; +50 XP inviter (≤10/month), +20 XP invitee; new accounts only; no cash |
| 27 | Public profiles, badge, followers | **New** | `/u/:id` server profile, verified seal, followers/following |
| 28 | Follow a store/brand | **New** | follow buttons on `/p/:id` and `/stores`; `/following` feed |
| 29 | Monthly best-deals report | **New** | `/report` (biggest real drops of the month; 6 h cache, closed months 30 days) |
| 30 | Elderly mode | **New** | Theme menu «وضع الخط الكبير»: larger text/targets, no motion, simple home shortcuts |

Migration: `apps/edge/migrations/0015_features30.sql` (follows, store_ratings, xp_log(at) index).
