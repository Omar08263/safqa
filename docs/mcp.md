# Safqa as an MCP server

Any MCP client can drive Safqa with the **same tools, caps and approval gates** as the AI organisation: Claude Desktop /
Claude Code, Cursor, a local Ollama agent (NousResearch Hermes-Agent, Open WebUI, Jan), n8n's MCP Client node, OpenHands.

* Endpoint: `https://safqa-api.safqaeg.workers.dev/mcp` — MCP *Streamable HTTP* transport, JSON responses, stateless
  (protocol `2025-06-18`; methods `initialize`, `tools/list`, `tools/call`, `ping`).
* Auth: `Authorization: Bearer sfq_mcp_…`. Make a token in **Hub → 🤖 فريق الذكاء الاصطناعي → 🔌 عملاء MCP** (owner only,
  2FA). The token is shown **once**; the server keeps only its SHA-256. Revoke it there any time (takes effect at once).
  Up to 10 clients.
* Credentials: every new token is bound to one Safqa role. It can call only that role's tool set, after the owner's per-tool denials
  (`perms`) are applied. Disabling a role in Hub immediately makes its MCP token read-only; re-enabling restores only the scopes the token already had.
  Legacy unbound tokens fail closed to read-only tools; revoke and recreate them with a role to restore actions.
* Scopes: **قراءة** (default); **أدوات الدور** unlocks that role's auto and approval-proposal tools; **تحكم بالوكلاء** is a separate
  opt-in available only for the `mudir` and `deputy` roles (`agents_run`, `agents_configure`, and sending `team_chat`). `team_chat` read and `agents_status`
  remain read-only. Sensitive actions still create owner proposals.
* Deputy role **نائب بلاك ميوز** (`deputy`, owner's grant 2026-12-04): an MCP-only role (never scheduled by the org engine) holding
  **every** tool — all reads, all auto tools, agent control, room chat, and the `board_task` delegation tool (exposed to no other
  role-bound token). Fateful decisions (`money_action`, `user_delete`, `user_ban`, `security_change`, `github_merge`, sensitive
  `site_announce`) remain approval-tier: they only ever create an owner proposal. The owner can still revoke single tools
  (`perms`) or disable the role in Hub, which drops its tokens to read-only.

## What a client can do

| Tier | Tools (MCP names) | What happens |
|---|---|---|
| 👁️ read | أدوات القراءة الموجودة ضمن الدور المختار؛ دور `mudir` يضيف `agents_status` وقراءة `team_chat` | runs; indexed + `LIMIT` queries only |
| ⚡ auto (token needs «أدوات الدور») | أدوات `auto` التابعة للدور المختار، مثل `deal_feature`, `notify_optin`, `banner_image`, `content_draft`, `github_pr` (content PR, never merge) | runs inside the same per-day caps as the agents; critic-marked tools require the critic |
| 🛡️ control (اختياري للمدير ونائب بلاك ميوز فقط) | `agents_run`, `agents_configure`, وإرسال رسائل عبر `team_chat` | لا يفتح أدوات الكتابة الأخرى؛ يحترم الإيقاف وحدود التشغيل |
| ✋ approval (token needs «أدوات الدور») | أدوات الموافقة التابعة للدور المختار فقط | **never executes** — creates a proposal in the Hub; only the owner can approve |

Every call is logged in `org_actions` as agent `mcp:<client name>` (Hub shows the client's calls and last use), counts
against the org's D1 read share (200k rows/day) and shared per-tool daily caps, and is limited to **20 calls/min per client**.
The MCP surface does not expose the free-form `board_task` delegation tool to role-bound tokens — except the owner's `deputy`
role, which holds it under the same daily caps. The global
kill switch blocks agent runs and other write tools; read tools and `team_chat` remain available so the owner and connected
agents can coordinate safely while execution is paused. D1 quota exhaustion pauses work that depends on the database.

## رِواق الوكلاء (shared room and controls)

The owner and authorized MCP clients share one persistent room in Safqa Hub. For the `mudir` role, `team_chat` accepts
`{"action":"read"}` with read scope; `{"action":"send","message":"..."}` needs the separate agent-control scope.
Messages are capped at 1,500 characters and the room keeps the latest 120. `agents_run` and `agents_configure` are available only
when that control scope is granted. Each client is checked against its bound role and current owner tool permissions on every call,
not only in `tools/list`. Sensitive proposal actions require the role-tools scope and still need the owner's approval.

### DM threads, team rooms, and the Chief (Agents' Hall upgrade, 2026-12-06)

- `team_dm` — private 1:1 threads between agents: `open {to}`, `send {to|threadId, message}`, `read {to|threadId, limit}`,
  `list {}`. One thread per pair; only the two parties can send; owner/deputy may read for oversight. Stored in OrgDO
  storage (no Turso cost), max 40 threads × 60 messages.
- `team_room` — task team rooms with a leader: `create {title, leader, members[], taskId?}`, `post {teamId, message}`,
  `read {teamId, limit}`, `list {}`, `close {teamId, summary}` (leader only; the summary is posted to the main room and
  the linked board task is closed). Max 20 teams × 8 members × 80 messages.
- `chief` (الشيف) — a lead org agent (reports to `mudir`) that coordinates team rooms: distributes board tasks to teams,
  follows execution, and aggregates results back to the main room.
- Scope rules mirror `team_chat`: `read`/`list` work with read scope; writes need agent-control scope; reads stay
  available while the kill switch is on.
Tools marked for critic review (`deal_feature`, `notify_optin`, `github_pr`) run only after the critic approves. A veto, unclear response,
disabled critic, or unavailable model creates a pending owner proposal instead of executing the tool.

## Development requests

The Hub's agent center saves a development request as a `request` item on the task board for owner triage. It is not queued for an agent
and is excluded from scheduled task pickup until the owner explicitly triages it. This intake does not edit source code or deploy changes.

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
* Tokens are random 192-bit, hashed at rest, per client and bound to one role, revocable; no OAuth flow yet (bearer tokens are what Claude,
  Cursor, n8n and Hermes all support today). OAuth 2.1 (MCP auth spec) can be added later with `@cloudflare/workers-oauth-provider`.
* The token never sees provider keys, user PII tools, or the ops secret. Money/bans/deletion/security are proposal-only.
* Previous `wrangler dev` smoke test (1 Dec 2026): no token → 401; read-only token calling `deal_feature` → refused;
  `user_ban` → proposal `op_…` in the Hub; revoked token → 401. Unit tests now cover role scopes, disabled roles, blocked free-form delegation,
  critic fail-closed behavior, and per-tool MCP caps in `apps/edge/src/org/org.test.ts`. These changes remain local and have not been deployed.

## Related projects (ideas only)
Magnitude (vision browser agent — https://github.com/magnitudedev/magnitude) can sit next to a local model to read store
pages a crawler can't; OpenHands (https://github.com/All-Hands-AI/OpenHands) and Jan (https://jan.ai) speak MCP and can
use this endpoint directly; an offline Ollama "council" (several local models debating) can call `deals_verify` for
evidence the same way our Hub council does.
