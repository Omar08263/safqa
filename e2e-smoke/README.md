# Safqa Zero Gate smoke (ZG)

Playwright @smoke suite that checks the live site **as a real user sees it**
(https://safqaeg.pages.dev): invite gate for normal visitors, live homepage
counter matched against the API, every store's search rendering products
(incl. amazon-eg), product pages opening with prices, homepage deals.

## Run

```bash
npm ci && npx playwright install chromium   # first time
npm run smoke                                # @smoke suite
node notify.mjs                              # ntfy alert if results.json has failures
```

Env: `BASE_URL` (default https://safqaeg.pages.dev), `SMOKE_STORES` (comma
subset), `CHROME_PATH`, `SMOKE_PROXY`, `NTFY_TOPIC` / `NTFY_TOPIC_FILE`.

## How the invite gate is handled

Content tests use UA `SafqaSmokeBot/1.0` — the site's Gate.tsx deliberately
skips the invite overlay for bot UAs, so tests see the same rendered app an
unlocked user sees. A separate test with a normal Android UA asserts the
invite gate («صفقة بالدعوة بس») is shown. No invite codes are used or needed.

First-visit overlays (welcome tour, What's New) are marked seen via
localStorage presets (`safqa.welcome.v4`, `safqa.whatsnew.seen.v1`) and any
remaining modal is dismissed (Escape / اقفل) before clicks.

## Scheduling (GitHub Actions: `.github/workflows/zg-smoke.yml`)

- Every 30 min + after `edge-tests` completes (proxy for deploys — this repo
  has no deploy workflow) + manual dispatch.
- Failure: job fails, artifacts (screenshots/traces/report) kept 14 days, and
  `notify.mjs` posts an urgent ntfy alert **if** the `NTFY_TOPIC` repo secret
  is set. Without it, alerts still go out from the local VM cron (below).

## D1 read budget (ZG rule 4)

One run loads ~23 store search pages + homepage + 2 product pages. At the
measured cost this is ≈330k D1 row-reads/day at 30-min cadence ≈ 6.6% of the
5M/day free cap — acceptable; do not raise cadence without re-measuring.

## Local VM

The VM reaches the internet through an egress proxy whose credentials rotate
per shell session, so local runs start `proxy-shim.mjs` (local CONNECT
forwarder on 127.0.0.1:18080) in the same session:

```bash
node proxy-shim.mjs &   # same session as the test run
SMOKE_PROXY=http://127.0.0.1:18080 CHROME_PATH=~/workspace/craft_test/chrome-linux64/chrome TMPDIR=~/workspace/.chrome-tmp npm run smoke
NTFY_TOPIC_FILE=~/workspace/deals-radar/ntfy-topic.txt node notify.mjs
```

ntfy.sh is blocked from the VM directly; `notify.mjs` falls back to the
proven InstaBox poster (`~/workspace/deals-radar/alert.py`) which verifies
delivery. In GitHub Actions the direct POST works.

## Ops companions (../ops)

- `ops/quota-guard/quota_guard.py` — Cloudflare D1 usage vs free caps
  (GraphQL Analytics), ntfy at 50/80/95%. Runs on the VM (needs the
  surrogate token; Actions has no Cloudflare token).
- `ops/watchdog/watchdog.py` — dead man's switch for hunter workflows and
  local silent jobs; ntfy once per stale episode.
