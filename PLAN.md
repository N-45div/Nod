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

### Day 3 — Tue Nov 25: Telegram, part 1 (today)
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
- Scam and spam cards: bot watches messages in groups it admins
  - Heuristics first (links, "airdrop", "DM me", wallet addresses from new members)
  - Optional Claude check (off by default; consent and Telegram terms noted in README)
  - yes = delete message + ban user, no = keep
- Nod Approval API: `POST /api/ask` lets any bot or AI agent put a yes/no card on your glasses and get the answer back
  - Example script: an "agent" asking "Send the weekly report to 42 people?"

### Day 5 — Thu Nov 27: product polish and safety
- Persistence (SQLite or a JSON file) so the queue survives restarts
- Error states on the lens (bot lost admin rights, Telegram errors), reconnect and queue replay
- Optional: friends' yes/no questions through a Telegram Business connected bot, with AI-drafted yes/no replies
- Tune text sizes and the countdown in the simulator; record lens screenshots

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
