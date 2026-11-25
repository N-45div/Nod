# Nod

**Your Telegram decisions, on your glasses.** Nod is an app for Even Realities G2 smart glasses. Instead of a
stream of messages, it shows only the things that need a yes or a no: someone asking to join your group, a scam
message in your community, a bot or AI agent asking for your OK. One card at a time, answered with one action.

| Action on the glasses (or the R1 ring) | What it does |
|---|---|
| Tap | Yes (approve, ban, send…) |
| Swipe down | No (decline, keep, hold…) |
| Swipe up | Later: moves the card to the back |
| Long press | Shows the full text of the card |
| Double tap | Exits the app |

Every answer waits for a **3-second countdown** on the lens. A tap during the countdown cancels it, so nothing
goes out by accident.

Built for the *Heads Up* hackathon (Even Realities × TVM Ventures × Daos Hub), Track 01 Messaging & News.
Build status and the day-by-day plan: [PLAN.md](PLAN.md).

## Status (Nov 25)

- Glasses app: cards, countdown, confirmation, idle, offline and pairing screens; all inputs wired.
- Server: WebSocket at `/ws`, decision queue, demo decisions without a bot token.
- Telegram bot: pairing (`/pair 123456`), join requests from groups where you and the bot are admins
  (tap = approve, swipe down = decline), and an activity log of everything Nod does in your bot chat.
  Tested live against a real group ([lens screenshot](docs/screens/04-telegram-join.png)).
- Next: spam and scam cards, and an approval API for bots and AI agents (Day 4).

## Layout

```
glasses/   Even Hub web app (Vite + TypeScript + @evenrealities/even_hub_sdk)
  src/main.ts     app state and input handling
  src/screens.ts  what each screen shows (pure functions, measured with @evenrealities/pretext)
  src/lens.ts     the three text containers on the glasses; only changed text is sent
  src/host.ts     runs inside the Even app, or as a browser preview (?preview)
  src/link.ts     WebSocket client with reconnect
server/    Node server
  src/index.ts    HTTP + WebSocket
  src/queue.ts    decision queue; each decision carries the action that carries out the answer
  src/demo.ts     sample decisions for development and the demo
shared/protocol.ts  messages between glasses and server
```

## Run it

Requires Node.js 20 or later.

```bash
# 1. Server (port 8787)
cd server
npm install
npm start

# 2. Glasses app (port 5173; Vite picks the next free port if it is taken)
cd glasses
npm install
npm run dev
```

Then open the app one of these ways:

- **Browser preview (any machine):** `http://localhost:5173/?preview`. It draws the 576×288 lens and takes keyboard
  input: Enter = tap, ↓ = swipe down, ↑ = swipe up, L = long press, Esc = double tap. Fonts are approximate; the
  official simulator or real glasses are the reference.
- **Official simulator:** `npm run simulate` (or `npx evenhub-simulator http://localhost:5173`).
  - **Windows with Smart App Control on** blocks the simulator's unsigned `.exe`. Run the Linux build in WSL instead
    (needs WSL 2 with WSLg; installs itself on first run): `powershell -File scripts\sim-wsl.ps1 -Port 5173`.
    Add `-Query glyphs` to open the font check screen.
- **Real G2:** `npx evenhub qr --url http://<your-computer-ip>:5173`, then scan with the Even Realities App.

### Lens font

The glasses font draws ■ □ ● ○ ◆ ◇ ▲ ▼ ▶ ◀ → ← ↑ ↓ • · — … but **not** ▸ ▾ ▮ ▯ ▪ ► ◄ ✓ ✗ ░ (they show as blank
space). See [docs/screens/glyphs.png](docs/screens/glyphs.png); reference screenshots of each screen are in
[docs/screens](docs/screens).

In development the glasses app reaches the server through Vite's proxy (`/ws`), so no network whitelist or CORS
setup is needed. For production, set `VITE_NOD_SERVER=wss://your-server/ws` and add that origin to the `network`
whitelist in `glasses/app.json`.

## What existed before Nov 23

Built during the hackathon. Third-party pieces used as-is: the Even Hub SDK, CLI, simulator and `pretext`
(Even Realities), the official minimal template's structure, `ws`, Vite and TypeScript.
