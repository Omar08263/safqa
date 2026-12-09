# Safqa upgrade catalog — free open-source tools, ranked (2026-12-09)

Scope: every repo/tool here is free (OSS or a free tier with no card), license-compatible with a public
MIT-style repo used as a service (MIT / Apache-2.0 / BSD / ISC / MPL-2.0; copyleft is flagged), and
legitimate (no crawler disguise, no block evasion, no offensive tooling). Licenses and stars were read
from the GitHub API on 2026-12-09 (`gh api repos/<repo>`); "NOASSERTION" repos are open-core — the
license of the part we would use is given.

**Legend** — Effort: S ≤ ½ day · M 1–3 days · L a week+. Verdict: ✅ adopt (Wave noted) · 🟡 later /
conditional · ⛔ skip (why). ✔ = already in Safqa.

## Top findings (short)

1. **Supply chain was the cheapest big win** → shipped in Wave 1: gitleaks, OSV-Scanner, zizmor,
   OpenSSF Scorecard, all Actions pinned to SHAs, private vulnerability reporting on.
2. **Trusted Types** is the next real XSS wall for a React site with `dompurify` already in: report-only
   is live (Wave 1); enforce in Wave 2 after a week of reports.
3. **Turnstile** (free, no card) fits the invite gate's AI gatekeeper + appeal form — the only
   abuse-prone forms that spend money (LLM calls). Wave 2, monitor mode first.
4. **Price history is Safqa's core value** and deserves a real chart: `uPlot` (45 KB, MIT) or
   TradingView `lightweight-charts` (Apache-2.0) beat recharts on phones. Wave 2.
5. **Error tracking**: Sentry's free Developer plan (5k errors/month) via `@sentry/react` + `@sentry/react-native`,
   or a self-run GlitchTip later. Wave 2 (needs Omar to create the free account).
6. **Search relevance**: Turso FTS5 is in; add Arabic normalisation (alef/yaa/taa-marbuta folding,
   Arabic-Indic digits) and `uFuzzy` for typo-tolerant client re-ranking. Wave 2.
7. **PWA**: `vite-plugin-pwa` + Workbox would replace hand-written SW logic with tested strategies and
   precache manifests. Wave 3 (site SW already works; migrate carefully).
8. **AI quality**: `promptfoo` (MIT) to red-team the gatekeeper/ops prompts in CI with Omar's DeepSeek
   key as a secret, budget-capped. Wave 2.
9. **Mobile**: `FlashList`, `react-native-mmkv`, `lottie-react-native` are the biggest app-feel wins.
   Wave 3 (app owner's lane).
10. Skip copyleft servers (Typesense GPL-3.0, k6 AGPL, Renovate AGPL self-host) and anything needing a
    paid plan or a VM we don't have.

## 1. UI / animation

| Tool | License | What it'd do for Safqa | Effort | Verdict |
|---|---|---|---|---|
| [motion](https://github.com/motiondivision/motion) | MIT | ✔ in web. Use `layout` + `AnimatePresence` for card→product shared transitions | S | ✅ W2 |
| [dotlottie-web](https://github.com/LottieFiles/dotlottie-web) | MIT | Tiny `.lottie` player for the gate welcome + empty states (Omar asked for Lottie) | S | ✅ W2 |
| [lottie-web](https://github.com/airbnb/lottie-web) | MIT | Heavier classic player — use dotlottie instead | — | ⛔ |
| [tsParticles](https://github.com/tsparticles/tsparticles) | MIT | Gate welcome particles (T-28 phase 2). Our canvas particles already cover What's New | S | 🟡 W2 (slim bundle only) |
| [canvas-confetti](https://github.com/catdad/canvas-confetti) | ISC | Own `fx/confetti` exists; swap only if ours janks | S | ⛔ |
| [sonner](https://github.com/emilkowalski/sonner) | MIT | Accessible stacked toasts (RTL ok) to replace ad-hoc toasts | S | ✅ W2 |
| [vaul](https://github.com/emilkowalski/vaul) | MIT | Native-feeling bottom sheets for filters/share on phones | S | ✅ W2 |
| [Radix primitives](https://github.com/radix-ui/primitives) | MIT | ✔ dialog/slot. Add Popover, Tabs, Tooltip for a11y-correct widgets | S | ✅ W2 |
| [shadcn/ui](https://github.com/shadcn-ui/ui) | MIT | Copy-in components on Radix+Tailwind; matches our stack | M | 🟡 per component |
| [@use-gesture](https://github.com/pmndrs/use-gesture) | MIT | Swipe/drag for story players and compare carousels | S | 🟡 |
| [auto-animate](https://github.com/formkit/auto-animate) | MIT | One-line list animations (watchlist, alerts) | S | ✅ W2 |
| [anime.js](https://github.com/juliangarnier/anime) | MIT | Overlaps with motion | — | ⛔ |

## 2. Search / relevance

| Tool | License | What it'd do | Effort | Verdict |
|---|---|---|---|---|
| Turso/SQLite FTS5 | public domain | ✔ live. Add Arabic folding table + bm25 weights per column | S | ✅ W2 |
| [uFuzzy](https://github.com/leeoniya/uFuzzy) | MIT | 7 KB typo-tolerant re-rank of the top 200 hits in the browser | S | ✅ W2 |
| [FlexSearch](https://github.com/nextapps-de/flexsearch) | Apache-2.0 | Fast offline index for the static failover snapshot | M | 🟡 W3 |
| [Fuse.js](https://github.com/krisk/Fuse) | Apache-2.0 | ✔ in web; keep for small lists | — | ✔ |
| [Orama](https://github.com/oramasearch/orama) | Apache-2.0 (OSS core) | In-browser hybrid (text+vector) search; could merge offline-AI e5 index + text | M | 🟡 W3 |
| [sqlite-vec](https://github.com/asg017/sqlite-vec) | Apache-2.0 | Vectors next to FTS if Turso exposes it; else Vectorize free tier | M | 🟡 |
| [Meilisearch](https://github.com/meilisearch/meilisearch) | MIT core | Excellent Arabic search but needs a server we don't have for free | L | ⛔ (no free host) |
| [Typesense](https://github.com/typesense/typesense) | GPL-3.0 | Server + copyleft | — | ⛔ |

## 3. Price history / charts

| Tool | License | What it'd do | Effort | Verdict |
|---|---|---|---|---|
| [uPlot](https://github.com/leeoniya/uPlot) | MIT | 45 KB, 60 fps on low-end Android, perfect for long price series | S | ✅ W2 |
| [lightweight-charts](https://github.com/tradingview/lightweight-charts) | Apache-2.0 | Finance-style price chart with crosshair; attribution required | S | 🟡 alt to uPlot |
| [recharts](https://github.com/recharts/recharts) | MIT | ✔ in web; keep for dashboards, not for long series | — | ✔ |
| [ECharts](https://github.com/apache/echarts) | Apache-2.0 | Powerful but ~1 MB; Hub-only if ever | M | 🟡 Hub |
| [changedetection.io](https://github.com/dgtlmoon/changedetection.io) | Apache-2.0 | Ideas for diff/price alerts; we already have our own hunter | — | ⛔ (reference only) |

## 4. Notifications

| Tool | License | What it'd do | Effort | Verdict |
|---|---|---|---|---|
| [ntfy](https://github.com/binwiederhier/ntfy) | Apache-2.0 | ✔ live (opt-in phone push) | — | ✔ |
| Web Push (VAPID) via [web-push](https://github.com/web-push-libs/web-push) | MPL-2.0 | Browser push for price drops; Workers need a WebCrypto VAPID signer (no Node) | M | ✅ W3 (opt-in only) |
| Expo push service | free | App price-drop pushes, opt-in | M | ✅ W3 (app lane) |
| [Novu](https://github.com/novuhq/novu) | MIT core | Workflow engine — overkill; ntfy+Telegram+in-app suffice | — | ⛔ |

## 5. PWA / offline

| Tool | License | What it'd do | Effort | Verdict |
|---|---|---|---|---|
| [vite-plugin-pwa](https://github.com/vite-pwa/vite-plugin-pwa) + [Workbox](https://github.com/GoogleChrome/workbox) | MIT | Generated precache manifest, versioned updates, "new version" prompt tied to What's New | M | ✅ W3 |
| [idb](https://github.com/jakearchibald/idb) | ISC | ✔ in web | — | ✔ |
| Background Sync / Periodic Sync | web std | Offline watchlist edits replay | M | 🟡 W3 |

## 6. i18n / RTL

| Tool | License | What it'd do | Effort | Verdict |
|---|---|---|---|---|
| `Intl.*` (NumberFormat ar-EG, RelativeTimeFormat, PluralRules) | built-in | Correct Arabic plurals ("3 عروض/11 عرض") everywhere; zero bundle | S | ✅ W2 |
| [i18next](https://github.com/i18next/i18next) | MIT | Only if the EN side grows; current ar/en maps are fine | M | 🟡 |
| [FormatJS](https://github.com/formatjs/formatjs) | MIT (per package) | ICU messages; same as above | M | 🟡 |
| Stylelint logical-properties / Tailwind `ms-/me-` lint | MIT | Catch `left/right` that break RTL | S | ✅ W2 |

## 7. Accessibility

| Tool | License | What it'd do | Effort | Verdict |
|---|---|---|---|---|
| [axe-core](https://github.com/dequelabs/axe-core) + `@axe-core/playwright` | MPL-2.0 | ✔ used in quality audit; add an axe check per route to e2e (fail on serious) | S | ✅ W2 |
| WCAG 2.2 pass on dialogs | — | What's New done in W1 (focus trap/restore, live region, no auto-advance on reduced motion); apply the same to gate, tour, news story | M | ✅ W2 |

## 8. Performance

| Tool | License | What it'd do | Effort | Verdict |
|---|---|---|---|---|
| [web-vitals](https://github.com/GoogleChrome/web-vitals) | Apache-2.0 | Real-user LCP/INP/CLS per route into existing telemetry (sampled) | S | ✅ W2 |
| [Lighthouse CI](https://github.com/GoogleChrome/lighthouse-ci) | Apache-2.0 | Budgets per PR (perf ≥ 70 mobile) — quality audit already daily | S | ✅ W2 |
| Route-level code splitting / `modulepreload` audit | — | Build warns of > 500 KB chunks (web-llm/transformers); keep them lazy-only | S | ✅ W2 |
| Cloudflare Web Analytics | free | Cookie-less RUM; needs one dashboard click by Omar | S | 🟡 owner step |

## 9. Observability / error tracking

| Tool | License / tier | What it'd do | Effort | Verdict |
|---|---|---|---|---|
| [Sentry SDKs](https://github.com/getsentry/sentry-javascript) + free Developer plan | MIT SDK; 5k errors/mo free | Source-mapped errors for web, app, Hub; release = changelog version | S | ✅ W2 (Omar creates free account; DSN is public, not a secret) |
| GlitchTip (self-host) | MIT | Sentry-compatible, but needs a host | M | 🟡 |
| [OpenTelemetry JS](https://github.com/open-telemetry/opentelemetry-js) | Apache-2.0 | Traces from the Worker; Workers' built-in Observability is enough today | M | 🟡 |
| [Uptime Kuma](https://github.com/louislam/uptime-kuma) / [Upptime](https://github.com/upptime/upptime) | MIT | ✔ Upptime-style probes live | — | ✔ |

## 10. Testing / e2e

| Tool | License | What it'd do | Effort | Verdict |
|---|---|---|---|---|
| [Playwright](https://github.com/microsoft/playwright) | Apache-2.0 | ✔ zg-smoke. Add visual snapshots at 360×800 / 768×1024 (Omar's sizes) | S | ✅ W2 |
| [Vitest](https://github.com/vitest-dev/vitest) | MIT | ✔ 660+ tests | — | ✔ |
| [MSW](https://github.com/mswjs/msw) | MIT | Mock the API for deterministic UI tests (failover tiers, empty states) | M | ✅ W3 |
| [lychee](https://github.com/lycheeverse/lychee) | Apache-2.0 | ✔ daily link check | — | ✔ |

## 11. Security hardening (defensive only)

| Tool | License | What it'd do | Effort | Verdict |
|---|---|---|---|---|
| [gitleaks](https://github.com/gitleaks/gitleaks) | MIT | Full-history secret scan in CI | S | ✅ **shipped W1** |
| [OSV-Scanner](https://github.com/google/osv-scanner) | Apache-2.0 | All lockfiles (pnpm + Expo npm) → code scanning | S | ✅ **shipped W1** |
| [zizmor](https://github.com/zizmorcore/zizmor) | MIT | Actions audit (pinning, credentials, triggers) | S | ✅ **shipped W1** (0 high left) |
| [OpenSSF Scorecard](https://github.com/ossf/scorecard) | Apache-2.0 | Posture score + SARIF | S | ✅ **shipped W1** |
| CodeQL default setup | free (public) | ✔ already on | — | ✔ |
| Trusted Types (W3C) | web std | Report-only shipped W1 → enforce W2 with a `dompurify` default policy | S/M | ✅ W1→W2 |
| Cloudflare Turnstile | free, no card | Gatekeeper chat, appeal, sign-up: invisible challenge, server verify | M | ✅ W2 |
| [Semgrep CE](https://github.com/semgrep/semgrep) | LGPL-2.1 (CLI only, not linked) | Custom rules: no `innerHTML`, no raw SQL concat in edge | S | 🟡 W2 |
| [zod](https://github.com/colinhacks/zod) / [valibot](https://github.com/open-circle/valibot) | MIT | Schema validation of every edge request body (valibot is ~1 KB/schema for Workers) | M | ✅ W2 |
| [jose](https://github.com/panva/jose) | MIT | Audited JWT lib to replace hand-rolled HS256 checks | M | 🟡 W3 |
| [noble-hashes](https://github.com/paulmillr/noble-hashes) | MIT | Audited hashes where WebCrypto lacks one (argon2id for passwords) | M | 🟡 W3 |
| [DOMPurify](https://github.com/cure53/DOMPurify) | Apache-2.0 | ✔ in web; becomes the TT default policy | — | ✔ |
| Renovate (hosted app) | free app | Dependabot already on — skip to avoid PR floods | — | ⛔ |

## 12. AI / LLM tooling

| Tool | License | What it'd do | Effort | Verdict |
|---|---|---|---|---|
| [promptfoo](https://github.com/promptfoo/promptfoo) | MIT | Red-team + regression tests for gatekeeper/ops prompts (T-28 phase 2) | M | ✅ W2 |
| [Vercel AI SDK](https://github.com/vercel/ai) | Apache-2.0 | Unified streaming + tool calls across DeepSeek/Workers AI | M | 🟡 (own router works) |
| [LiteLLM](https://github.com/BerriAI/litellm) | MIT core | Proxy server — needs hosting | — | ⛔ |
| [OpenAI Agents JS](https://github.com/openai/openai-agents-js) | MIT | Agent loops with guardrails; works with OpenAI-compatible DeepSeek | M | 🟡 |
| [transformers.js](https://github.com/huggingface/transformers.js) / [WebLLM](https://github.com/mlc-ai/web-llm) | Apache-2.0 | ✔ offline AI | — | ✔ |
| [Ragas](https://github.com/vibrantlabsai/ragas) | Apache-2.0 | Eval of the assistant's grounded answers | M | 🟡 W3 |

## 13. Data quality / catalog

| Tool | License | What it'd do | Effort | Verdict |
|---|---|---|---|---|
| [price-parser](https://github.com/scrapinghub/price-parser) | BSD-3 | Robust EGP price strings in the hunter (Arabic digits, "ج.م") | S | ✅ W2 (hunter repo) |
| [extruct](https://github.com/scrapinghub/extruct) | BSD-3 | Read schema.org Product/Offer JSON-LD that stores publish (honest SafqaBot, robots.txt) | S | ✅ W2 (hunter) |
| [Splink](https://github.com/moj-analytical-services/splink) | MIT | Probabilistic product matching at scale (offline job) | M | 🟡 W3 |
| [dedupe](https://github.com/dedupeio/dedupe) | MIT | ✔ approach used by twins | — | ✔ |
| [Great Expectations](https://github.com/fivetran/great_expectations) | Apache-2.0 | Data checks; a few SQL asserts in the brain do the same lighter | M | 🟡 |
| [Crawlee](https://github.com/apify/crawlee) / [Scrapy](https://github.com/scrapy/scrapy) | Apache-2.0 / BSD-3 | Honest crawling framework with robots.txt + polite rate; **never** with stealth/proxy plugins | M | 🟡 hunter |

## 14. SEO

| Tool | License | What it'd do | Effort | Verdict |
|---|---|---|---|---|
| [schema-dts](https://github.com/google/schema-dts) | Apache-2.0 | Typed JSON-LD (Product/Offer/BreadcrumbList) — catches invalid markup at build | S | ✅ W2 |
| [metascraper](https://github.com/microlinkhq/metascraper) | MIT | Better titles/images for pasted links (Amazon on-demand) | S | 🟡 |
| Product sitemap | — | ✔ shipped by the bug-fix lane today | — | ✔ |

## 15. Admin / dashboard (Hub)

| Tool | License | What it'd do | Effort | Verdict |
|---|---|---|---|---|
| [TanStack Table](https://github.com/TanStack/table) | MIT | Sortable/filterable tables (offers, codes, audit) — Hub is no-build, so via ESM vendored file | M | 🟡 W3 |
| [Tremor](https://github.com/tremorlabs/tremor) | Apache-2.0 | React dashboard blocks — Hub isn't React | — | ⛔ |
| [Refine](https://github.com/refinedev/refine) | MIT | Admin framework — would mean a Hub rewrite | L | ⛔ |
| [Umami](https://github.com/umami-software/umami) | MIT | Privacy analytics; needs Postgres host | M | 🟡 (CF Web Analytics first) |
| Metabase / Superset | AGPL / Apache-2.0 | BI servers — no free host | — | ⛔ |

## 16. Mobile (Expo)

| Tool | License | What it'd do | Effort | Verdict |
|---|---|---|---|---|
| [FlashList](https://github.com/Shopify/flash-list) | MIT | 5–10× smoother deal lists on low-end Android | S | ✅ W3 |
| [react-native-mmkv](https://github.com/margelo/react-native-mmkv) | MIT | Fast sync storage (seen versions, prefs) | S | ✅ W3 |
| [lottie-react-native](https://github.com/lottie-react-native/lottie-react-native) | Apache-2.0 | Same Lottie files as web | S | ✅ W3 |
| [Reanimated](https://github.com/software-mansion/react-native-reanimated) / [Gesture Handler](https://github.com/software-mansion/react-native-gesture-handler) | MIT | UI-thread animations (What's New stories, splash) | M | ✅ W3 |
| Expo Updates (EAS free tier) | MIT | ✔ OTA live | — | ✔ |
