# Safqa as an MCP server

Any MCP client can drive Safqa with the **same tools, caps and approval gates** as the AI organisation: Claude Desktop /
Claude Code, Cursor, a local Ollama agent (NousResearch Hermes-Agent, Open WebUI, Jan), n8n's MCP Client node, OpenHands.

* Endpoint: `https://safqa-api.safqaeg.workers.dev/mcp` — MCP *Streamable HTTP* transport, JSON responses, stateless
  (protocol `2025-06-18`; methods `initialize`, `tools/list`, `tools/call`, `ping`).
* Auth: `Authorization: Bearer sfq_mcp_…`. Make a token in **Hub → 🤖 فريق الذكاء الاصطناعي → 🔌 عملاء MCP** (owner only,
  2FA). The token is shown **once**; the server keeps only its SHA-256. Revoke it there any time (takes effect at once).
  Up to 10 clients.
* Scopes: **قراءة بس** (default) or **قراءة + تنفيذ**.

## What a client can do

| Tier | Tools (MCP names) | What happens |
|---|---|---|
| 👁️ read | `deals_hot`, `deals_search`, `deals_verify` (price history), `deals_suspicious`, `stats_overview`, `stores_list`, `store_fetch` (robots.txt-respecting), `board_read`, `faq_gaps`, `community_recent`, `events_recent`, `proposals_list` | runs; indexed + `LIMIT` queries only |
| ⚡ auto (token needs «تنفيذ») | `board_task`, `deal_feature` (server re-verifies the discount), `notify_optin` (opted-in members only, capped), `banner_image`, `content_draft`, `github_pr` (content PR, never merge) | runs inside the same per-day caps as the agents; reversible |
| ✋ approval | `site_banner`, `site_announce`, `site_flag`, `user_ban`, `telegram_post`, `github_merge`, `money_action`, `user_delete`, `security_change` | **never executes** — creates a proposal in the Hub; only the owner can approve |

Every call is logged in `org_actions` as agent `mcp:<client name>` (Hub shows the client's calls and last use), counts
against the org's D1 read share (200k rows/day) and tool caps, is limited to **20 calls/min per client**, and stops
when the Hub kill switch is on or the account's D1 quota is spent (the error says when it resets).

## Connect

### Claude Desktop / Claude Code / Cursor
```json
{
  "mcpServers": {
    "safqa": {
      "url": "https://safqa-api.safqaeg.workers.dev/mcp",
      "headers": { "Authorization": "Bearer sfq_mcp_PASTE_TOKEN" }
    }
  }
}
```
Claude Code: `claude mcp add --transport http safqa https://safqa-api.safqaeg.workers.dev/mcp --header "Authorization: Bearer sfq_mcp_…"`.
Older clients that only speak stdio: `npx mcp-remote https://safqa-api.safqaeg.workers.dev/mcp --header "Authorization: Bearer sfq_mcp_…"`.

### Local Ollama + Hermes-Agent (NousResearch) / any local agent
Run Qwen3 or Hermes in Ollama (`docs/self-host-qwen.md`), then add Safqa as an HTTP MCP server in the agent's config
(`mcp_servers:` → `url` + `headers` as above). The model plans locally; Safqa enforces every limit server-side, so a
small local model can't do anything a read-only token doesn't allow.

### n8n (self-hosted)
Add the **MCP Client Tool** node to an AI Agent → Endpoint `https://safqa-api.safqaeg.workers.dev/mcp`, transport
*HTTP Streamable*, auth *Header* `Authorization: Bearer sfq_mcp_…`. Example flow: every morning → `deals_hot` →
format → send to your own channel.

### Quick test with curl
```bash
T=sfq_mcp_…; U=https://safqa-api.safqaeg.workers.dev/mcp
curl -s $U -H "authorization: Bearer $T" -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
curl -s $U -H "authorization: Bearer $T" -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"deals_hot","arguments":{"limit":5}}}'
```

## Security notes
* Tokens are random 192-bit, hashed at rest, per client, revocable; no OAuth flow yet (bearer tokens are what Claude,
  Cursor, n8n and Hermes all support today). OAuth 2.1 (MCP auth spec) can be added later with `@cloudflare/workers-oauth-provider`.
* The token never sees provider keys, user PII tools, or the ops secret. Money/bans/deletion/security are proposal-only.
* Tested on `wrangler dev` (1 Dec 2026): no token → 401; read-only token calling `deal_feature` → refused;
  `user_ban` → proposal `op_…` in the Hub; revoked token → 401.

## Related projects (ideas only)
Magnitude (vision browser agent — https://github.com/magnitudedev/magnitude) can sit next to a local model to read store
pages a crawler can't; OpenHands (https://github.com/All-Hands-AI/OpenHands) and Jan (https://jan.ai) speak MCP and can
use this endpoint directly; an offline Ollama "council" (several local models debating) can call `deals_verify` for
evidence the same way our Hub council does.
