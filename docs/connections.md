# 🔌 الربط والمفاتيح (Hub → Connections)

Owner-only page in the Hub (`apps/admin/public/connections.js`) backed by `apps/edge/src/connections.ts` + `connections-api.ts`.

* **Two modes** – API key only (OpenAI, Gemini, Groq, OpenRouter, Hugging Face, Telegram bot, ntfy, Resend: official endpoint built in) or API key + real base URL (OpenAI-compatible, REST, feed, webhook).
* **Keys** are sealed with the AES-256-GCM field keyring (`FIELD_KEYS`, bound to the connection id), write-only (`••••last4`), never returned. Custom header values are sealed too.
* **SSRF** – `connUrl()` = https only, port 443, no credentials/query, no IP literals / internal / our own hosts / wildcard-DNS names; re-checked on every call; redirects are never followed.
* **Controls** – enabled, where used (site/app/hub/brain/agents), purpose (ai/prices/notify/email/translate), priority (= fallback order), daily cap, per-minute limit, timeout, allowed paths, global kill switch, «Workers AI fallback» switch.
* **Wiring** – `llm()` (ai.ts) tries enabled `ai` connections by priority, then Workers AI; `notifyOwner()` and security alerts try enabled `notify` connections (Telegram/ntfy/webhook) first. Everything else: `getConnection(env, purpose, use?)` → `{ conn, call(), secret() }`.
* **Storage / D1 budget** – one JSON row `conn:v1` in `kstate` (written only when the owner changes something) + one counters row `conn:use` (flushed ≤ every 2 min and only if something changed). Reads are cached 30 s per isolate; a failed read never looks like an empty config.
* **Limits** – daily cap / per-minute limit are enforced per Worker isolate on top of persisted counters, so they are a safety net, not an exact quota.
* API: `GET/POST /api/v2/hub/connections`, `PUT/DELETE …/:id`, `POST …/:id/test`, `POST …/kill`. Every change → `admin_audit` (`connection.*`, names only, never values).
