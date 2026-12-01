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

## Daily static refresh
Static JSON refreshes on every Pages deploy.
A scheduled GitHub Action would need repo secrets (`CLOUDFLARE_API_TOKEN`, ops secret), which aren't set. The owner has to add them.
