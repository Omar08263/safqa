# DB failover: the site never goes down because of a DB quota

Since 2026-09-01 Cloudflare enforces D1's free limits: 5M rows read and 100k rows written per day.
When a limit is hit, every query fails until 00:00 UTC (02:00 Cairo). This layer keeps the site serving reads automatically,
queues writes, and switches back by itself. It adds no paid services and needs no signup.

It sits on top of T-10's usage guard (`infra/d1guard.ts`, `lg:` last-good KV keys, 60/80/95% levels) and reuses it rather than duplicating it.

## Read chain (automatic, fastest live tier wins)

| # | Tier | Where | Freshness | Deadline | Header `x-safqa-tier` |
|---|------|-------|-----------|----------|-----------------------|
| 1 | D1 | `env.DB` | live | 900 ms | `d1` |
| 2 | Durable Object SQLite replica | `CatalogReplicaDO` (`REPLICA`, name `catalog-v1`) | ≤10 min (cron `*/10`) | 450 ms | `replica` |
| 3 | KV snapshot | `fo:v1:<path>?<sorted qs>` plus T-10's `lg:` keys | ≤3 h | 450 ms | `kv` / `kv-lastgood` |
| 4 | Static JSON on Pages | `https://safqaeg.pages.dev/fb/v5/*` | each Pages deploy | 900 ms | `static` |
| 5 | Client | `apps/web/src/lib/fallback.ts`: static files + Cache API `safqa-v5-lastgood` | last good on device | — | (client) |

Routes covered: `GET /api/v5/{search,deals,suggest,feed,meta,drops,compare}` and `/api/v5/product/:id`.
Every response carries `x-safqa-tier`, `x-safqa-fallback`, `x-safqa-fallback-ms`, `x-safqa-total-ms`, and `x-safqa-data-at`.
If the edge itself is unreachable or returns a 5xx, the web client (`lib/v5.ts`) answers from tier 5.
This covers search, which runs client-side over `search.json`, plus product, deals, meta and drops.

### Circuit breaker (`apps/edge/src/failover/breaker.ts`)
- **Quota error** (`D1_ERROR … exceeded` / daily limit): the breaker opens until the next UTC midnight + 60 s.
  The state is shared in KV `fo:state`, so every isolate skips D1 right away (0 ms spent on D1).
- **Other DB errors or timeouts:** 3 failures within 30 s open the breaker for 30 s in that isolate only.
- **Recovery is automatic:** an open isolate sends 1 probe every 60 s; half-open sends a probe every 10 s.
  The `*/10` cron replica tick probes D1 (`SELECT key FROM settings LIMIT 1`). On success it clears `fo:state`.
  Isolates re-read KV every 15 s and close when they see a newer "closed" record.
- T-10's critical pre-check runs only while the breaker is closed, and is capped at 300 ms.

### Writes while D1 is out
Votes, submissions, price observations and coupon feedback go through `writeOrQueue`.
- When D1 fails with a quota or DB error, the write is stored in the replica's `wq` table and the API returns `202 {queued:true}`.
- Writes are keyed by an idempotency key, so duplicates are deduped.
- The replica tick replays the queue after the reset. It stops at the first DB error and drops an entry after 5 tries.

### Snapshot refresh (no full scans)
- **Replica:** a full rebuild runs on the first run and then weekly. It pages cards by rowid (~20k reads), then fills details 64 buckets per tick.
  Normal ticks only read new rows (`rowid > max`) and changed rows by primary key, from dirty ids that writers push (`markDirty`).
  A measured incremental tick costs 26 D1 reads and 11 DO writes.
- **KV snapshot:** every 3 h, ~16 keys (free plan: 1k KV writes/day).
- **Static:** `deploy/fallback/build-static.mjs` runs inside `deploy/pages/deploy.sh`.
  It exports from the replica through the owner export route, so D1 isn't touched.
  Output: `meta.json`, `deals.json`, `search.json` (compact columns), and `p/<xx>.json` (256 shards, ~49 MB).

## Measurements (local, wrangler dev, 16,027 products)

| Scenario | Tier serving | p50 | p95 | Notes |
|----------|--------------|-----|-----|-------|
| Healthy | d1 | 11 ms | 39 ms | |
| `d1_quota`, first request | d1 → replica | — | — | switch on the first failing request: 177 ms fallback (includes replica cold load), 188 ms total |
| `d1_quota`, after the switch | replica | 13 ms | 23 ms | D1 skipped (breaker open) |
| `d1_quota` + no replica | kv-lastgood | 6 ms | 16 ms | |
| `d1_quota` + no replica | static | 9 ms | 15 ms | |
| no replica + no KV | static | 8 ms | 18 ms | |
| `d1_slow` (5 s hang) | replica | 13 ms | — | first ~3 requests take ≤1.1 s (900 ms deadline), then the breaker opens |
| Owner sim toggle | replica ⇄ d1 | 46 ms on / 40 ms off | | other prod isolates follow within ~15 s (+ KV propagation, up to ~60 s) |
| Write queue | — | — | — | the vote was queued and the duplicate deduped; the queue drained 429 ms after the cron fired post-reset |

## Status page
`GET /api/v6/failover` (public) returns `serving`, `breaker`, `replica` (rows, last sync, queue), `lastServed`, `latencyMs` per tier, and `deadlines`.
`/status` shows it as the card "بيرد دلوقتي من…".

## Owner controls (admin / ops secret only)
- `POST /api/v2/owner/failover/simulate {"minutes": 1-60}`: forces the breaker open in prod, so the site serves from fallbacks. Send `0` to clear it.
- `POST /api/v2/owner/failover/sync {"full":bool,"kv":bool}`: runs a replica tick now.
- `GET /api/v2/owner/failover/export?part=meta|index|deals|bucket|buckets&b=`: used by the static builder.

## Local testing
```
# FO_FAULT = d1_quota | d1_slow, optional flags ,noreplica ,nokv
npx wrangler dev --port 8797 --persist-to <state> --var FO_FAULT:d1_quota
curl -sI localhost:8797/api/v5/search?q=samsung | grep x-safqa
npx vitest run src/failover   # 12 tests
```

## Free limits verified 2026-12-01

| Service | Free allowance | Card? | URL |
|---------|----------------|-------|-----|
| D1 | 5M rows read/day, 100k written/day, 5 GB | no | https://developers.cloudflare.com/d1/platform/pricing/ |
| Durable Objects (SQLite) | 100k req/day, 13,000 GB-s/day, 5M rows read and 100k written per day, 5 GB | no | https://developers.cloudflare.com/durable-objects/platform/pricing/ |
| Workers KV | 100k reads, 1k writes/day, 1 GB | no | https://developers.cloudflare.com/kv/platform/pricing/ |
| R2 | 10 GB, 1M A / 10M B ops per month | payment method needed to enable | https://developers.cloudflare.com/r2/pricing/ |
| Hyperdrive | 100k queries/day | no | https://developers.cloudflare.com/hyperdrive/platform/pricing/ |
| Turso | 100 DBs, 5 GB, 500M rows read/month | no card | https://turso.tech/pricing |
| Neon | 0.5 GB/project (1 GB listed), 100 CU-h, scale to zero | no card | https://neon.com/pricing |
| Supabase | 500 MB, pauses after 1 week idle | no card | https://supabase.com/pricing |
| Upstash Redis | 256 MB, 500k commands/month | no card | https://upstash.com/pricing/redis |
| Firebase Spark (Firestore) | 50k reads, 20k writes/day, 1 GiB | no | https://firebase.google.com/pricing |
| MongoDB Atlas M0 | 512 MB | no | https://www.mongodb.com/pricing |
| PlanetScale | no free tier | — | https://planetscale.com/pricing |
| Xata | trial only | — | https://xata.io/pricing |

## Optional external slots (not wired, because each needs an owner signup)
These can go on the Hub connections page (T-11) as extra read-replica slots, if the owner ever wants more tiers.
1. **Turso** (`TURSO_URL`, `TURSO_TOKEN`): libSQL over HTTP, a natural SQLite mirror of D1. It would slot in between replica and KV.
2. **Neon via Hyperdrive** (`NEON_DATABASE_URL`): Postgres with 100k Hyperdrive queries/day.
3. **Supabase** (`SUPABASE_URL`, `SUPABASE_ANON_KEY`): REST. It pauses after a week idle, so keep it warm from the cron.
4. **Upstash Redis** (`UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`): a hot-key cache for search and deals.
5. **Firebase Firestore / MongoDB Atlas M0**: document snapshots.

Each slot would implement `serve(path, qs)` like the replica and register in `tiers.ts`.

## External tiers (added 2026-12-02): free, card-less providers behind the same chain

Order after the replica/KV/Pages tiers: `… → static (Pages) → turso → neon → supabase → upstash → mirror (jsDelivr / GitHub raw / HF dataset) → client`.
A provider switches on by itself when its Worker secrets exist (`apps/edge/src/failover/ext.ts`); `FO_EXT_ORDER` (e.g. `neon,turso`) reorders them, `FO_EXT_MS` changes the 900 ms deadline.

| Tier | How it connects (why) | Secrets (Worker secrets + `/home/box/.safqa/failover.env`, never committed) | Signup |
|------|-----------------------|-----------------------------------------------------------------------------|--------|
| Turso | libSQL HTTP `/v2/pipeline`, plain `fetch` (an MCP server is for humans/agents, not for a Worker's hot path) | `TURSO_URL`, `TURSO_TOKEN` | browser: GitHub login (`turso auth signup`), no card |
| Neon | serverless HTTP SQL endpoint `https://<host>/sql` with `Neon-Connection-String` (no driver, no Hyperdrive) | `NEON_DATABASE_URL` | **wired now** via `https://neon.new/api/v1/database` (no signup, 72 h, 100 MB, claim URL in `failover.env`); claim = browser sign-in |
| Supabase | PostgREST `/rest/v1/fo_blob` (REST, no driver) | `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` + one-time SQL below | browser: email or GitHub, no card |
| Upstash Redis | REST pipeline (`["SET",…]`) | `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | **wired now** via `POST https://upstash.com/start-redis` (no signup, 3 days, claim URL in `failover.env`); claim = browser sign-in |
| Mirrors | read-only static files, same layout as `/fb/v5` | `FO_MIRRORS` (comma list of base URLs); the browser also tries them (`VITE_FB_MIRRORS`) | needs a public GitHub repo and/or HF dataset (owner approval), see `deploy/fallback/publish-mirrors.mjs` |

Supabase one-time SQL (SQL editor): `create table if not exists fo_blob (k text primary key, v text not null, at bigint not null); alter table fo_blob enable row level security;` (the service key bypasses RLS, anon gets nothing).

**Blob layout** (same in every provider): `meta` · `d:<cat>:<sort>` (deals, 24 items, ≈33 KB) · `p:<xx>` (product pages of id bucket `xx`, ≈190–240 KB). 321 blobs ≈ 49 MB. Served routes: product, meta, drops, deals/feed. Search with a query is served by the replica, KV and the browser's own static search; the external tiers don't search.

**Per-provider guarantees:** own circuit breaker (3 failures in 30 s → open 30 s, one half-open probe every 10 s), a health ping on every sync, hash-based incremental push (only changed blobs, batched ≤ 700 KB, one request per batch), 32 product buckets + meta + deals per `*/10` tick (a full sweep every ≈80 min, no D1 reads — the data comes from the replica DO). Status: `GET /api/v6/failover` → `ext[]`; Hub → «الربط والمفاتيح» → «طبقات الطوارئ للداتابيز» (health, order, simulate-outage button, sync-now button).

**Measured locally (sandbox egress; D1 forced to quota, replica/KV/static switched off so the tier under test answers; 60 mixed reads):**

| Tier | first request (cold, includes TLS) | p50 | p95 |
|------|-----------------------------------|-----|-----|
| neon | 290 ms | 31 ms | 39–44 ms |
| upstash | 1,309 ms | 274 ms | 332 ms |
| mirror (static files) | 95 ms | 19 ms | 52 ms |
| neon dead → upstash | 1,320 ms (breaker opens after 3 fails) | 261 ms | 292 ms |
Upstash is slow from this sandbox (TLS ≈0.5 s); the real numbers from a Cloudflare PoP are measured in prod after the post-reset sync and are listed in the report.

**Evaluated and not wired**
- CockroachDB Cloud: free is a 30-day $400 trial; the lasting free allowance needs a payment method → excluded.
- MongoDB Atlas M0: the HTTP Data API is gone, drivers need raw TCP → no Worker-friendly path.
- Firebase/Firestore: needs a Google account and OAuth service-account JWT signing; Spark limits (50k reads, 20k writes/day) are fine, so it is a candidate slot but not wired.
- Cloudflare R2: needs a payment method to enable. Xata: no free tier. PlanetScale: no free tier.
- MCP servers (Turso/Neon/Supabase/Upstash/Cockroach/Mongo) exist for provisioning and ad-hoc querying from an agent; the Worker uses each provider's plain HTTP API instead.

## Daily static refresh
Static JSON refreshes on every Pages deploy.
A scheduled GitHub Action would need repo secrets (`CLOUDFLARE_API_TOKEN`, ops secret), which aren't set. The owner has to add them.
