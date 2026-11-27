# Nod — build plan

Hackathon: Heads Up (Even Realities × TVM Ventures × Daos Hub).
Build week Nov 23–29, 2026. **Deadline: Nov 29, 23:59 Dubai time** (Nov 30, 01:29 IST).
Track: 01 Messaging & News, plus the Best Telegram integration prize.

**Pitch:** Nod is a Telegram decision inbox for Even G2. Messages are noise; decisions are what matter.
Every yes/no decision (join requests, scam messages, bots asking for your OK) lands on the lens as one
card. Tap = yes, swipe down = no, swipe up = later. A 3-second countdown, cancelled by a tap, makes sure
nothing goes out by accident.

**Constraint:** simulator only (no physical G2), so every feature must work with tap and swipe.

## Day by day

### Day 2 — Mon Nov 24: foundations
- [x] Project layout: `glasses/` (Vite + TS + Even Hub SDK 0.0.16), `server/` (Node), `shared/protocol.ts`
- [x] Glasses app: three text containers (header, card, footer), card / countdown / done / idle / offline / pairing screens
- [x] Input: tap = yes, swipe down = no, swipe up = later, long press = full text, double tap = exit
- [x] Server skeleton: HTTP + WebSocket, in-memory decision queue, demo decisions (no Telegram yet)
- [x] End-to-end in the browser preview: card → tap → countdown → server result → next card; tap cancels
- [x] README: how to run today's build
- [x] Official simulator via WSL (`scripts/sim-wsl.ps1`); the Windows exe is blocked by Smart App Control
- [x] Fixed from simulator testing: symbols missing from the lens font, header wrapping, blank lens after a reload

### Day 3 — Tue Nov 25: Telegram, part 1
- [x] Create the bot with @BotFather; bot token in `.env` (never committed)
- [x] Pairing: glasses show a code, user sends `/pair 123456` to the bot, server links the Telegram account
  (single-use 6-digit codes, 10-minute expiry, lockout after 5 wrong tries, only token hashes stored)
- [x] Join requests: `chat_join_request` → card; yes = `approveChatJoinRequest`, no = `declineChatJoinRequest`
- [x] Activity log sent to the owner in a bot DM (what Nod did, so nothing is silent)
- [x] Tested with a real group (`nod_test`, "Approve new members" on): bot admin notice, pairing, card on the
  simulator lens, tap → real Bot API call → Telegram's answer on the lens. Without a second account the
  dev-only `/testjoin` (`NOD_DEV=1`) sent the request, so Telegram answered "Already a member"
- [ ] A successful approval from a second account (do it while recording the demo on Day 7)
- [x] Fixed from live testing: the lens said "paired with demo mode" on first pairing

### Day 4 — Wed Nov 26: Telegram, part 2
- [x] Scam and spam cards: bot watches messages in groups where you and it are admins
  - [x] Heuristics (wallet-key requests, crypto and money bait, "DM me", wallet addresses, invite/short/hidden
    links; being new or forwarded only adds to already suspicious messages), with tests for normal chat too
  - [ ] Optional Claude check (off by default): moved to the cut list, heuristics are enough for the demo
  - [x] yes = delete the flagged messages + ban the sender, no = keep and stop flagging them
- [x] Nod Approval API: `POST /api/ask` lets any bot or AI agent put a yes/no card on your glasses and waits for
  the answer (bearer key, input limits, max 20 open, card removed if the caller gives up)
  - [x] Example script `examples/report-agent.mjs`: "Send the weekly report to 42 people?"
- [x] Live test in `nod_test` + simulator: a posted scam was flagged (score 7), BAN deleted it and reported that
  Telegram can't ban the owner; the report agent got "SEND" back after a tap on the lens
- Note: the simulator forgets its pairing token when restarted; pair again with `/pair`

### Day 5 — Thu Nov 27: product polish and safety (today)
- [x] Persistence (JSON file): waiting join requests and spam cards survive a restart with the same ids; actions
  are saved as data and rebuilt by a handler per type. API cards stay in memory (their caller is gone)
- [x] Error states: when the bot is removed, demoted or loses a right, that group's cards leave the lens and the
  bot chat says how many; `/unpair` clears Telegram cards. Telegram errors already show as short lens lines
- [x] Reconnect and queue replay: the glasses get the full queue on every (re)connect (since Day 2)
- [x] Idle screen lists the last three actions with their age
- [x] Checked in the simulator: card, expanded view (long press), countdown, result flash, idle with history
- [x] `NOD_DEMO_EVERY_SEC` paces demo decisions for filming
- [ ] Optional: friends' yes/no questions through a Telegram Business bot: on the cut list, not started

### Day 6 — Fri Nov 28: ship it
- Deploy the server over HTTPS (Render, Fly.io or Railway, since WebSockets need a long-running server)
- Put the server origin in the `app.json` whitelist; `npm run pack` → `.ehpk`
- README: setup, architecture, privacy, what existed before Nov 23, limits
- Dry-run the full demo flow

### Day 7 — Sat Nov 29: demo and submit (deadline 23:59 Dubai)
- Record the ≤3-minute demo video: simulator window next to a phone running Telegram
- DoraHacks submission: description (problem, who it's for, how it works, track), repo link, video, `.ehpk`
- Optional: up to 5 feature requests for Telegram and Even Hub APIs
- Submit with a buffer of several hours

## Cut list (if time runs short, drop in this order)
1. Friends' yes/no questions (Business bot)
2. Claude spam check (keep heuristics)
3. Persistence (keep in-memory)
