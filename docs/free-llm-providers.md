# Free open-model providers for «🤖 فريق الذكاء الاصطناعي»

Checked **1 Dec 2026** on each provider's own page (links below). Rule: **one account + one key per provider**, inside its
published free limits. No key pools, no extra accounts, no limit evasion — that breaks every provider's terms and gets the
account banned. Anything that needs a card, or has no free API, is listed under *Dropped*.

The router (`apps/edge/src/org/providers.ts`) builds a fallback chain per call:

1. **Your own server** (Ollama / vLLM / llama.cpp / LM Studio, see `docs/self-host-qwen.md`) — no quota, always first.
2. Hub 🔌 «الربط والمفاتيح» connections that have the owner's own base URL (T-11).
3. **Cloudflare Workers AI** — the org's share (`ORG_NEURON_BUDGET`, 3,500 of the 10,000 free neurons/day). Past 60 % the
   «smart» tier steps down to the MoE «fast» models.
4. **Keyed free tiers**, sorted by *share of today's cap still left* (so load spreads instead of draining one), ties in the
   order Groq → Gemini → OpenRouter → SambaNova → NVIDIA → HF.
5. Key-only Hub connections, then the cheapest Workers AI models.
6. Nothing left → the run is **queued until the quota resets** (Hub shows «⏸️ اتأجل … لأن الحصص خلصت»); nothing crashes.

Per provider: daily request counter + RPM window in the OrgDO (Durable Object storage — 0 D1/KV writes; KV's free tier
is only 1,000 writes/day, so counters there would starve the site), **circuit breaker** (3 failures in a row → skip for
2, 4, 8 … 60 min; a 429 `Retry-After` is honoured exactly; Workers AI has one breaker *per model*, and a retired /
not-on-plan model is dropped for the day), and **task routing**: each provider's models are listed strongest → lightest;
«smart» (plans, critic, council decision) takes the first, «fast» the second, «cheap» the last.

## Ranked table

| # | Provider | Open models we use | Free limit (official) | Card? | Our cap | Source |
|---|---|---|---|---|---|---|
| 1 | **Your own Ollama/vLLM** | qwen3:8b / 4b, llama3.x, gemma3 … | none (your hardware) | no | none | docs/self-host-qwen.md |
| 2 | **Cloudflare Workers AI** | Qwen3.8-27B, gpt-oss-120b/20b, Llama 3.3 70B, Llama 4 Scout, Llama 3.1 70B/8B, Llama 3.2 3B, Gemma 4 26B, Mistral Small 3.1, GLM-4.7-flash, Granite 4 | 10,000 neurons/day (Free plan) | no | 3,500 neurons | https://developers.cloudflare.com/workers-ai/platform/pricing/ |
| 3 | **Groq** | qwen/qwen3.8-27b, openai/gpt-oss-120b, gpt-oss-20b | per model: 30 RPM, 1,000 RPD, 8K TPM, 200K TPD | no | 900/day, 25 RPM | https://console.groq.com/docs/rate-limits |
| 4 | **Google AI Studio (Gemma)** | Gemma models (names fetched by «🧪 اختبار») | Free tier per project, per model; exact RPM/RPD shown in AI Studio; RPD resets midnight PT | no | 400/day, 10 RPM | https://ai.google.dev/gemini-api/docs/rate-limits |
| 5 | **OpenRouter `:free`** | gemma-4-31b-it:free, gemma-4-26b-a4b-it:free, nemotron-3-ultra:free | 20 RPM; 50 RPD (<10 credits ever bought) / 1,000 RPD (≥10) | no | 45/day | https://openrouter.ai/docs/api/reference/limits |
| 6 | **SambaNova Cloud** | gpt-oss-120b, gemma-4-31B-it | Free Tier (no payment method): 20 RPM, 20 RPD, 200K TPD *per model*; models are "Preview / evaluation" | no | 36/day | https://docs.sambanova.ai/docs/en/models/rate-limits |
| 7 | **NVIDIA NIM (build.nvidia.com)** | nemotron-3.5, deepseek-v4.1-flash, … ("Free Endpoint") | free serverless APIs *for development* | no | 300/day | https://build.nvidia.com/explore/discover |
| 8 | **Hugging Face Inference Providers** | Qwen3.8-27B, DeepSeek-V4.1-Flash, Gemma 4 | free accounts have no included monthly credit now (checked 1 Dec); works only while you have credit | no | 50/day | https://huggingface.co/docs/inference-providers/pricing |

NVIDIA and SambaNova say *development / evaluation*: they sit at the back of the chain as a last resort for internal
drafts, and can be switched off per provider in the Hub.

## Dropped (checked the same day)

| Provider | Why |
|---|---|
| Cerebras | Free Trial needs a verified payment method; "no permanently free tier" — https://inference-docs.cerebras.ai/support/rate-limits |
| GitHub Models | Retired 30 Jul 2026 — https://docs.github.com/en/github-models |
| Mistral La Plateforme | Free mode has no API usage (HTTP 402 until pay-as-you-go) — https://docs.mistral.ai/deployment/laplateforme/tier/ |
| Together AI | $15 minimum credit purchase before you can even create a key — https://docs.together.ai/docs/billing-credits |
| Chutes | "We do not offer a free tier" — https://chutes.ai/pricing |
| Cohere | Trial keys: 1,000 calls/month, *not for production*; Command models are CC-BY-NC — https://docs.cohere.com/docs/rate-limits |
| Workers AI DeepSeek-R1-distill-32B, QwQ-32B | deprecated 20 Nov 2026 (HTTP 410 on our account) |
| Workers AI DeepSeek V4.1 Flash, Gemma 3 12B | not available on the Workers Free plan (403/5018 on our account) |

## Projects looked at

| Project | Take-away for us |
|---|---|
| LiteLLM Router — https://github.com/BerriAI/litellm | Ordered fallbacks, cooldown after N failures, usage-based routing. We copied the *cooldown + usage-based* ideas into ~80 lines in the Worker instead of running a Python proxy (no server on the free plan). |
| Portkey AI Gateway — https://github.com/Portkey-AI/gateway | Config-driven fallback / retry / circuit breaker. Same pattern; too heavy to host for free. |
| Cloudflare AI Gateway — https://developers.cloudflare.com/ai-gateway/ | Free caching, logs, rate limits and dynamic routing in front of Workers AI and many providers. Good optional next step: point `baseUrl` of keyed providers at the gateway's OpenAI-compatible endpoint to get caching + dashboards for free. Not required for the router to work. |
| OpenRouter model fallbacks — https://openrouter.ai/docs | `models: [...]` fallback inside one call; we keep our own chain so free limits stay per provider. |
| free-llm-api-resources lists (e.g. https://github.com/jtig37/free-llm-api-resources) | Starting list only — every limit above was re-read on the provider's own page. |

## Proof (1 Dec 2026, local `wrangler dev` with the real Workers AI binding)

* A self-hosted provider pointing at a URL that returns **502** was first in the chain. Every agent run still finished:
  `mudir → workers-ai|@cf/openai/gpt-oss-120b`, `hunter → workers-ai|@cf/meta/llama-4-scout-17b-16e-instruct`.
* After **3** failures the self-host circuit opened (`trips: 1`, skipped for ~2 min) — later runs no longer waited on it.
* Qwen3.8-27B answered empty on long agent prompts (all tokens spent thinking). With `enable_thinking: false` it answers
  and costs **29 instead of 143 neurons** for the same prompt.
* Unit tests: `apps/edge/src/org/org.test.ts` (rotation by quota left, per-tier model, breaker, deprecated model, Retry-After).
