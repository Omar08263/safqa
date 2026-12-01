# Run Qwen (or any open model) yourself — free, no daily quota

The AI team always tries **your own server first** (no limits except your hardware). One script sets it up:
`scripts/selfhost-qwen.sh` → Ollama + the model + Caddy (token check, because Ollama has no auth) + a Cloudflare Tunnel
(https URL, no open ports). It prints *Base URL / Key / Model* to paste in Hub → 🤖 فريق الذكاء الاصطناعي → ➕ ضيف سيرفر.

## Where to run it (checked 1 Dec 2026)

| Option | Free? | Card? | Realistic model | Notes |
|---|---|---|---|---|
| **Your PC / old laptop (best)** | yes | no | 8–16 GB RAM: `qwen3:4b`–`qwen3:8b`; GPU 8 GB+: `qwen3:14b` | Fastest free option; only works while the PC is on (the team falls back to Workers AI otherwise). |
| **Oracle Cloud Always Free – Ampere A1** | yes, for life of the account | **yes, card required at sign-up for identity checks** — owner said no cards, so this is *optional* | now **2 OCPU + 12 GB RAM** (A1: 1,500 OCPU-h + 9,000 GB-h/month) → `qwen3:8b` Q4 at roughly a few tokens/s, `qwen3:4b` faster | Source: https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm. Older "4 OCPU / 24 GB" guides are out of date. "Out of capacity" errors are common — retry another AD. |
| Hugging Face Spaces (CPU basic, free) | yes | no | ≤ 3B models, slow, sleeps when idle | Not good for 24/7 agents. ZeroGPU needs PRO to host. |
| Kaggle / Colab | free GPU hours | no | 8–14B on GPU | Notebooks time out and their terms forbid running as a permanent API server — don't use as a backend. |

Recommended models (Ollama names; check https://ollama.com/library for newer tags): `qwen3:8b` (best Arabic/Egyptian for
the size), `qwen3:4b`, `gemma3:12b`, `llama3.1:8b`. Hermes (NousResearch) Ollama builds work too.

## Steps
1. On the machine: `git clone` the repo (or copy the script) and run `MODEL=qwen3:8b bash scripts/selfhost-qwen.sh`.
2. Hub → فريق الذكاء الاصطناعي → «➕ ضيف سيرفر أو مفتاح» → نوع «سيرفرك الخاص» → paste URL + Key + Model → «🧪 اختبار».
3. For a URL that doesn't change after reboot, create a named Cloudflare tunnel on your own domain (instructions printed).

Security: the Worker only calls https URLs with a real hostname (SSRF guard: no IPs, no localhost/internal names), the key
is encrypted with FIELD_KEYS and never shown again, and Caddy rejects anything without the token.
