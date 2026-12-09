# Safqa master roadmap — waves (from 2026-12-09)

Source of ideas: [`upgrade-catalog.md`](upgrade-catalog.md). Older plans: `upgrade-plan.md`, `roadmap-v5.md`,
`roadmap-30.md`. Rules for every wave: free tiers only · no fake data · honest SafqaBot crawler · defensive
security only · every user-visible wave ends with a «الجديد» release (`docs/whats-new.md`) · visual changes
need before/after screenshots at 360×800 and 768×1024 on the live site · no deploys 02:10–02:45 Cairo.

Order inside a wave = impact first.

## Wave 1 — Fortress + What's New (shipped 2026-12-09)

| Area | Item | Status |
|---|---|---|
| All | What's New v2: one versioned changelog (audiences, kinds, recap, art heroes), site player + `/whats-new`, **Hub overlay**, app API contract (`/api/v2/changelog?audience=`), validator test, draft + art scripts | ✅ live |
| App | 5.4.0 release notes (crash fix, phoenix splash) served to the app with real images | ✅ live |
| Web/Hub | 6.0.0 release notes (10 designs, news, speed, fair bans, security, ops team) | ✅ live |
| Security | gitleaks (full history), OSV-Scanner (all lockfiles), zizmor, OpenSSF Scorecard → code scanning | ✅ CI green |
| Security | Every GitHub Action pinned to a commit SHA, `persist-credentials: false`, zg-smoke ignores PR-originated `workflow_run` | ✅ |
| Security | Trusted Types **report-only** on site + Hub (sampled reports) | ✅ live |
| Security | GitHub private vulnerability reporting on (SECURITY.md / security.txt link now works) | ✅ |
| A11y | What's New: focus trap/restore, live region, no auto-advance with reduced motion | ✅ |

## Wave 2 — Protect the money paths, see real errors, faster feel (next)

| Area | Item | Why first |
|---|---|---|
| Security | **Turnstile** (free) on gatekeeper chat, appeal, sign-up — monitor → enforce via Hub flag | the only forms that spend LLM money |
| Security | **Trusted Types enforce** with a DOMPurify default policy after 7 days of reports | blocks DOM-XSS class |
| Security | **valibot** schemas on every edge write body (gate, access, chat, admin) + size caps | input validation in one place |
| Observability | **Sentry free** (web + app + Hub), release = changelog version; source maps uploaded from CI | we only see errors users report |
| Perf | **web-vitals** RUM (sampled, existing telemetry) + Lighthouse CI budget on PRs | measure before optimising |
| Web | **uPlot** price-history chart on `/p/:id` (zoom, min/max, "lowest in 90 days" badge) | core value of a deals site |
| Search | Arabic folding in FTS5 (أ/إ/آ→ا, ى→ي, ة→ه, ٠-٩→0-9) + uFuzzy re-rank | typos and spelling variants miss today |
| AI | **promptfoo** red-team suite for gatekeeper/ops prompts in CI (DeepSeek key as secret, capped) | T-28 phase 2 |
| A11y | axe-core per route in zg-smoke; same dialog pattern for gate, tour, news story | |
| UI | sonner toasts, vaul sheets, auto-animate lists, dotlottie gate welcome | polish Omar asked for |
| SEO | schema-dts typed JSON-LD | |
| Hub | T-29 fine-grained controls (hunter → AI keys → designs → news → security), plus a «الجديد» editor that writes a draft PR | Omar's open request |
| Hunter | `price-parser` + `extruct` (honest JSON-LD reading) in safqa-hunter; fix hunt workflow schedules | data quality |

## Wave 3 — Offline, push, app feel

| Area | Item |
|---|---|
| Web | vite-plugin-pwa/Workbox migration; "new version ready" prompt that opens What's New |
| Notify | Web Push (VAPID on WebCrypto) + Expo push for opted-in price drops |
| App | FlashList, MMKV, Reanimated stories, Lottie; call `?audience=app`; T-24 APK with phoenix icon |
| Search | Orama hybrid (text + e5 vectors) for the offline index; FlexSearch in the static failover |
| Tests | MSW-mocked UI tests for failover tiers; Playwright visual snapshots at Omar's sizes |
| Security | jose for JWT, argon2id (noble) password hashes with rehash-on-login, blind indexes for emails (security.md phase 2) |
| Hub | TanStack Table for offers/codes/audit |

## Wave 4 — Intelligence and scale

| Area | Item |
|---|---|
| Data | Splink offline product matching; data-quality asserts in the brain; Ragas evals for the assistant |
| AI | Agent loops with guardrails (OpenAI Agents JS on the DeepSeek-compatible endpoint), approval gates kept |
| Analytics | Cloudflare Web Analytics (owner click) → Umami later if a free Postgres appears |
| Partners | Official feeds only (Amazon Creators API, Admitad, ArabClicks, Noon if it grants access) |

## Owner steps (nothing silent)

1. Wave 2 Sentry: create a free Sentry account (no card) and share the DSN (DSNs are public by design).
2. Wave 2 Turnstile: none — widget can be created on the existing Cloudflare account's free plan.
3. Optional: Cloudflare Web Analytics one click.
