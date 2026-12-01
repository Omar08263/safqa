# صفقة — خطة المجتمع والدردشات والمناسبات (Community plan)

Status as of 2026-12-01. Everything below is built on the free tier: Cloudflare Workers + Durable Objects (SQLite storage)
+ KV + D1 (D1 only for low-volume metadata — never per-message writes or polling; see the D1 budget section).

## Phase 1 — shipped (this release)

| Area | What exists | Where |
|---|---|---|
| 🎉 Occasions | Events with start/end, theme accent + tint, 10 original SVG effects (lanterns, crescent, confetti, stars, sparkles, balloons, flags, books, tags, snow), 9 original banner artworks, featured deals (ids or query, resolved from the KV snapshot), countdown, preview link, auto activate/deactivate on the 10-min cron, opt-in-only campaign (in-app alerts to `notif_prefs.opted_in=1`, once per event, no email / no Telegram auto-post), presets: Ramadan, Eid al-Fitr, Eid al-Adha, الجمعة البيضا, 11.11, back-to-school, national days, new year, custom | `apps/edge/src/events/events.ts`, `apps/web/src/events/*`, Hub `community.js` → «🎉 المناسبات» |
| 🔒 E2E DMs + support | ECDH P-256 device keys (non-extractable, IndexedDB), per-message AES-256-GCM, key wrapped per device via HKDF; ciphertext only in one `ChatDO` per conversation (DO SQLite); websockets with hibernation for live delivery, typing, read receipts (✓✓, persisted in DO storage); replies and reactions inside the encrypted envelope; safety numbers; message franking for verifiable abuse reports | `apps/edge/src/chat/e2e.ts`, `apps/web/src/lib/e2e.ts` (Hub copy generated → `apps/admin/public/e2e.js`), `apps/web/src/pages/messages.tsx` (`/messages`) |
| 🛡️ Strict moderator agents | Auto: warn, mute ≤ 24h, hide, remove spam/scam links, slow-mode ≤ 24h. Owner approval: permanent ban, suspension > 24h, deleting a member's data (`mod_proposals`). Every penalty: reason, evidence, appeal (Judge Salma + owner), `mod_log` audit. Existing escalation table capped: its 24h/7-day "ban" steps now become a 24h mute + an owner proposal | `apps/edge/src/moderation.ts`, `community.ts#enforce`, `chat/reports.ts` |
| 🧭 Hub | «💬 الدردشات والإشراف»: overview (KV-cached 5 min), reports queue (verified/unverified), proposals waiting for approval, moderation log, public rooms (create, last messages, hide), E2E support inbox (support device key in the Hub browser) | `apps/admin/public/community.js` |

Honest limits (also shown to members in `/messages`): static keys → no forward secrecy; server sees metadata (who/when/size);
messages sent before a device existed can't be opened on it; trust-on-first-use unless safety numbers are compared;
public rooms are not E2E (AI-moderated instead); moderators cannot read DMs — moderation there is report-based only.

## Phase 2 — Telegram-like chats (next)
1. **Groups / supergroups** — one `GroupDO` per group: members + roles (owner/admin/mod/member), permissions matrix, invite links, slow-mode, join requests. Public groups: server-readable + AI moderation. Private groups: E2E with sender keys (one wrapped group key per member device, rotated on leave) — up to ~200 members on the free tier.
2. **Channels (broadcast)** — `ChannelDO`: only admins post; subscribers get an unread counter; Safqa's official deal channel fed by the verified-deals pipeline (Telegram auto-post stays off unless the owner enables it).
3. **Pins, polls, threads** — pins/polls as DO rows; polls one-vote-per-member enforced in the DO; threads = `reply_to` + thread view.
4. **Bots** — Safqa Deal Bot and Alert Bot as first-class chat members (`agent:` authors) answering from real catalog data, using the existing AI budget/fallback chain.
5. **Media** — images/files/voice notes through the moderated upload pipeline (T-18): public rooms → scanned + resized; E2E → encrypted client-side before upload (server stores an opaque blob in R2-free alternatives / KV ≤ 25 MB or DO), voice via MediaRecorder (Opus).
6. **Stickers** — original Safqa sticker packs (SVG/WebP, generated in-house), no third-party packs.
7. **Search** — public rooms: D1 FTS on a rolling 30-day window; E2E: on-device search only (IndexedDB index), server can't search ciphertext.
8. **Mute / notifications** — per-conversation mute stored in the DO; push via ntfy (opt-in) — no email.
9. **Mobile** — the Expo app gets native E2E once a JS crypto stack is in the binary (react-native-quick-crypto requires a new APK, not OTA); until then the app opens `/messages` in the browser.

## Phase 3 — Discussions (elevated forum)
Topics with tags, upvotes (one per member, DO-counted then flushed hourly), accepted/best answer, expert badges (earned from accepted answers + verified purchases), AI thread summaries (cached per thread revision, Workers AI within the daily budget), related deals linked from the catalog, moderation identical to public rooms.

## Phase 4 — scale & trust
Message franking for group E2E, key transparency log (append-only, published hashes), multi-device linking via QR, encrypted backups with a member passphrase (PBKDF2 → AES-GCM), Signal-style double ratchet for DMs (forward secrecy), anti-spam reputation scores shared across rooms.

## D1 budget rules (do not break)
- No per-message D1 writes: chat content lives in Durable Object storage; `e2e_convs.last_at` is flushed at most every 10 min per conversation.
- No polling D1 from clients: live delivery is websockets; the fallback poll (20 s, only while the socket is down) reads the DO, not D1.
- No scheduled full scans: the events cron reads one KV doc and touches D1 only on transitions.
- Public endpoints that every visitor hits (`/api/v2/events/active`) serve KV behind the edge cache.
- Hub overview counts are cached in KV for 5 minutes.
