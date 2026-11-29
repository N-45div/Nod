<p align="center">
  <img src="site/public/logo.png" alt="Nod" width="148" />
</p>

<h1 align="center">Nod for Telegram Admins</h1>

<p align="center">
  <b>Telegram asks. You nod.</b><br />
  The yes/no layer for Telegram on Even Realities G2 glasses.
</p>

<p align="center">
  <a href="https://nod-glasses.vercel.app"><b>▶ Try it in your browser</b></a> ·
  <a href="https://nod-glasses.vercel.app/nod-demo.mp4">Demo video (2 min)</a> ·
  <a href="https://nod-glasses.vercel.app/telegram-proof.mp4">Real Telegram run (40 s)</a> ·
  <a href="https://nod-glasses.vercel.app/nod.ehpk">Download nod.ehpk</a> ·
  <a href="ARCHITECTURE.md">Architecture</a>
</p>

<p align="center">
  <img alt="Even G2" src="https://img.shields.io/badge/Even%20Realities-G2-00ff00?style=flat-square&labelColor=050805" />
  <img alt="Telegram Bot API" src="https://img.shields.io/badge/Telegram-Bot%20API-26A5E4?style=flat-square&logo=telegram&logoColor=white&labelColor=050805" />
  <img alt="MCP" src="https://img.shields.io/badge/MCP-ask__on__glasses-00ff00?style=flat-square&labelColor=050805" />
  <img alt="Tests" src="https://img.shields.io/badge/tests-29%20passing-00ff00?style=flat-square&labelColor=050805" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-Node%20%2B%20Vite-3178C6?style=flat-square&logo=typescript&logoColor=white&labelColor=050805" />
</p>

<p align="center">
  <img src="docs/screens/04-telegram-join.png" width="32%" alt="A real join request on the lens" />
  <img src="docs/screens/05-spam.png" width="32%" alt="A scam flagged with its reasons" />
  <img src="docs/screens/06-agent.png" width="32%" alt="An AI agent asking before it sends" />
</p>
<p align="center"><sub>Real lens screens from the Even Hub simulator. The join request and the scam came from a real Telegram group.</sub></p>

---

If you run anything on Telegram (a community, a project, a few bots or AI agents), your day is full of tiny
decisions buried in a stream of messages: *let this person in? is this a scam? can my agent send this?* Each one
means phone out, unlock, find it, decide. Reading long threads on a 576×288 lens is hard. **Deciding is easy.**

So Nod never shows your inbox. It brings **only the decision** to your eyes: one card, one gesture, and your phone
stays in your pocket.

## What lands on your lens

| Source | The card shows | Tap = yes | Swipe down = no |
|---|---|---|---|
| 🚪 **Join requests** in groups you admin | who, bio, Premium, which invite link | approve | decline |
| 🚫 **Spam and scams** in those groups | a short quote and *why* it was flagged | delete their messages + ban | keep, stop flagging them |
| 🤖 **Any bot or AI agent** (HTTP or MCP) | the question and its context | the agent's yes (SEND, DEPLOY, MERGE…) | its no |

| Gesture (temple or R1 ring) | Does |
|---|---|
| **Tap** | Yes |
| **Swipe down** | No |
| **Swipe up** | Later: the card goes to the back |
| **Long press** | Read the whole card |
| **Double tap** | Exit |

Every answer waits for a **3-second countdown**; a tap cancels it, so nothing goes out by accident. Everything Nod
does is reported in your Telegram bot chat, so there is always a written record.

## Try it now

| How | What you need | |
|---|---|---|
| **In your browser** | nothing | [nod-glasses.vercel.app](https://nod-glasses.vercel.app): the real app with sample cards; keys = gestures |
| **On G2 or the Even Hub simulator** | the Even Realities app | install [nod.ehpk](https://nod-glasses.vercel.app/nod.ehpk); it connects to the live demo server |
| **With your own Telegram** | a bot token from @BotFather | [run the server](#run-it), pair with `/pair <code>`, add the bot to your group |

The demo server ([status](https://nod-server-tau.vercel.app/health)) runs in demo mode: no Telegram account is
attached, so `"telegram": false` there is expected, and everyone connected sees the same sample cards. It may take
a few seconds to wake up on the first request.

## 🤖 For AI agents: a human yes before side effects

AI agents are starting to send, deploy, spend and delete on their own. Nod gives them a way to ask you first.

- **MCP:** `mcp/nod-mcp.mjs` gives Claude, Cursor or any MCP client one tool, `ask_on_glasses`. The question
  appears on your lens; the agent gets `"The user answered YES (DEPLOY). Go ahead."` or a no.
- **Plain HTTP:** `POST /api/ask` holds the request open until you answer: `yes`, `no` or `timeout` (= no).

```bash
claude mcp add nod --env NOD_URL=http://localhost:8787 --env NOD_API_KEY=<key> -- node Nod/mcp/nod-mcp.mjs
```

Setup for every client is in [MCP server](#mcp-server-for-ai-agents) below.

## ✈️ Built on Telegram

**See it for real:** a [40-second live screen capture](https://nod-glasses.vercel.app/telegram-proof.mp4) from Nov 29: `/pair` in Telegram pairs the glasses, a
scam posted in a test group lands on the lens and BAN deletes it in Telegram, and a report agent gets its SEND. Pauses
are trimmed and personal details blurred; nothing else is edited.

<p align="center">
  <img src="docs/screens/09-real-run.png" width="64%" alt="Telegram and the lens side by side during the real run" />
  <img src="docs/screens/08-telegram-bot-log.png" width="30%" alt="The bot's log of every action taken from the glasses" />
</p>
<p align="center"><sub>Left: the scam card on the lens next to the message in Telegram. Right: the bot's activity log in Telegram.</sub></p>

- **Pairing in Telegram:** the glasses show a one-time code; send `/pair 086952` to your bot. Done.
- `chat_join_request` → card → `approveChatJoinRequest` / `declineChatJoinRequest`.
- Group messages scored as the bot admin → `deleteMessages` + `banChatMember` with `revoke_messages`.
- `my_chat_member`: the bot tells you which admin rights it is missing, and takes cards it can no longer act on off
  the lens.
- Activity log: *"✅ Approved @ahmed_eth in TON Builders (from your glasses)"*.

## 🔒 Safe by design

- **Bot API only:** Nod never logs in as you and can't read your private chats.
- **Only your groups:** it acts where both you and the bot are admins, and never flags admins.
- **Minimal data:** group messages are scored in memory and dropped. Only a flagged message's short quote is kept,
  on your own server and only until you answer, so it can be shown on your lens.
- **Pairing:** one-time codes, 10-minute expiry, lockout after 5 wrong tries, device tokens kept only as hashes.
- **Agents can't flood you:** API key compared in constant time, input limits, at most 20 open questions.

## How it works

```mermaid
flowchart LR
  TG["Telegram groups"] --> S["Nod server<br/>decision queue"]
  AG["AI agents<br/>(MCP / HTTP)"] --> S
  S <-- "WebSocket" --> A["Nod app<br/>(Even Realities app)"]
  A <-- "BLE" --> G["G2 lens"]
  S -- "approve / ban / answer" --> TG
  S -- "yes / no" --> AG
```

Each card carries the action that carries out your answer, and that action stays on the server. The glasses only
ever send "yes", "no" or "later". Details, sequence diagrams and the trust model are in
[ARCHITECTURE.md](ARCHITECTURE.md).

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

### Connect Telegram

Without a bot token the server shows sample decisions (demo mode). To use your own Telegram:

1. In Telegram, ask **@BotFather** for a bot (`/newbot`).
2. Copy `server/.env.example` to `server/.env` and set `TELEGRAM_BOT_TOKEN`. `.env` is never committed.
3. Restart the server. The glasses show a 6-digit code; send `/pair <code>` to your bot.
4. Add the bot to your group as an admin with **Add members**, **Delete messages** and **Ban users**. Turn on
   **Approve new members** to get join requests. The bot tells you in its chat if a right is missing.

Nod only acts in groups where **you** are an admin too, and never flags messages from admins. It uses the Bot API
only, so it never logs in as you and can't read your private chats. Group messages are scored in memory and not
stored; only a short quote of a flagged message is shown on your own glasses.

Waiting join requests and spam cards are saved in `server/data/queue.json` (on your server only, never committed)
so they survive a restart; a card leaves the file as soon as it is answered. If the bot loses its admin rights in a
group, that group's cards are removed from your glasses and the bot tells you.

For testing with one account, `NOD_DEV=1` enables `/testjoin` (a join request "from you") and also checks your own
messages for spam. Telegram then refuses to ban you as the owner, which tests the error path.

### Approval API

Any bot, script or AI agent can ask you a yes/no question on your glasses. Set `NOD_API_KEY` in `server/.env`
(make one with `node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"`), then:

```bash
curl -X POST http://localhost:8787/api/ask \
  -H "Authorization: Bearer $NOD_API_KEY" -H "Content-Type: application/json" \
  -d '{"source":"Deploy Bot","title":"Deploy v2.3 to production?","yes":"DEPLOY","no":"WAIT","timeoutSec":120}'
# waits for your answer: {"id":"…","answer":"yes","label":"DEPLOY"}   (or "no", or "timeout")
```

| Field | | |
|---|---|---|
| `title` | required | the question, up to 120 characters |
| `detail` | optional | context, up to 400 characters |
| `source` | optional | who is asking, e.g. "Report Agent" (default "API") |
| `yes`, `no` | optional | button labels, up to 12 characters (default YES / NO) |
| `timeoutSec` | optional | 10–300, default 120. No answer in time = `"timeout"`; treat it as no |

If the caller disconnects, its card disappears. At most 20 questions can be open at once. Every answer is
reported in your bot chat. Example: `node --env-file=server/.env examples/report-agent.mjs`.

### MCP server (for AI agents)

`mcp/nod-mcp.mjs` gives any MCP client one tool, `ask_on_glasses`: the agent asks a yes/no question, it appears on
your lens, and the tool returns `yes`, `no` or `timeout` (treat it as no). No dependencies; Node 20+.

Claude Code:

```bash
claude mcp add nod --env NOD_URL=http://localhost:8787 --env NOD_API_KEY=<your key> -- node /path/to/Nod/mcp/nod-mcp.mjs
```

Claude Desktop, Cursor and other clients (`mcpServers` in their config file):

```json
{
  "mcpServers": {
    "nod": {
      "command": "node",
      "args": ["/path/to/Nod/mcp/nod-mcp.mjs"],
      "env": { "NOD_URL": "http://localhost:8787", "NOD_API_KEY": "<your key>", "NOD_SOURCE": "Claude" }
    }
  }
}
```

Then ask the agent to do something with side effects ("deploy it", "send the report"); it checks with you first.
`NOD_SOURCE` is the name shown on the card.
`mcp/e2e-live.mjs` checks the whole path against a server in demo mode: a scripted pair of glasses connects, the MCP
server asks, the glasses tap yes, and the tool result must say YES. While it waits, the tool sends progress updates every 5 seconds so
clients don't give up; if yours still stops waiting early, ask with a shorter `timeoutSec`. If the agent cancels the
call, the card leaves your lens. Tests: `cd mcp && npm test`.

### Deploy

The server is one long-running Node process (WebSocket for the glasses, long polling for Telegram), so it needs a host
that runs a container, not serverless functions. The live demo runs the `Dockerfile` as a **Vercel** container
(import the repo and Vercel detects the Dockerfile). Render works the same way:

**Render (Blueprint):** New → Blueprint → pick this repo. `render.yaml` builds the `Dockerfile`, checks `/health`
and creates `NOD_API_KEY` for you; fill in `TELEGRAM_BOT_TOKEN` (and optionally `NOD_OWNER_ID`). Any Docker host
works the same way:

```bash
docker build -t nod-server .
docker run -p 8787:8787 -e TELEGRAM_BOT_TOKEN=... -e NOD_API_KEY=... -v nod-data:/app/server/data nod-server
```

Then build the glasses package pointed at it:

```bash
cd glasses
npm run pack:prod -- https://your-nod-server.onrender.com
# nod.ehpk -> wss://your-nod-server.onrender.com/ws (that origin is added to the network whitelist)
```

Notes:
- Telegram allows one long-polling connection per bot token: stop your local server while the deployed one runs.
- Pairing and waiting cards live in `server/data`. On a host without a persistent disk (Render's free plan) they are
  lost on every restart or redeploy, so you pair again. Mount a disk or volume at `/app/server/data` to keep them.
- Render's free plan sleeps after a while without incoming requests; a paid instance (or any always-on host) keeps
  the bot listening.

### Lens font

The glasses font draws ■ □ ● ○ ◆ ◇ ▲ ▼ ▶ ◀ → ← ↑ ↓ • · — … but **not** ▸ ▾ ▮ ▯ ▪ ► ◄ ✓ ✗ ░ (they show as blank
space). See [docs/screens/glyphs.png](docs/screens/glyphs.png); reference screenshots of each screen are in
[docs/screens](docs/screens).

In development the glasses app reaches the server through Vite's proxy (`/ws`), so no network whitelist or CORS
setup is needed. For production, `npm run pack:prod` (see Deploy) sets the server address and the whitelist.

## Repo layout

How the pieces fit (decision queue, wire protocol, pairing and trust, the lens): [ARCHITECTURE.md](ARCHITECTURE.md).

```
glasses/   Even Hub web app (Vite + TypeScript + @evenrealities/even_hub_sdk)
  src/main.ts     app state and input handling
  src/screens.ts  what each screen shows (pure functions, measured with @evenrealities/pretext)
  src/lens.ts     the three text containers on the glasses; only changed text is sent
  src/host.ts     runs inside the Even app, or as a browser preview (?preview)
  src/link.ts     WebSocket client with reconnect
  src/demo-link.ts  in-browser stand-in for the server (?demo), used by the landing page
server/    Node server
  src/index.ts    HTTP + WebSocket
  src/queue.ts    decision queue; each decision carries the action that carries out the answer
  src/telegram.ts the bot: pairing, join requests, activity log
  src/spam.ts     spam and scam scoring (heuristics, no network)
  src/spamwatch.ts  turns flagged group messages into BAN / KEEP cards
  src/api.ts      approval API (POST /api/ask)
  src/pairing.ts, store.ts  one-time pairing codes; owner and paired-glasses tokens (hashed) on disk
  src/demo.ts     sample decisions for development and the demo
shared/protocol.ts  messages between glasses and server
mcp/nod-mcp.mjs  MCP server: the ask_on_glasses tool for AI agents (no dependencies)
examples/report-agent.mjs  an "AI agent" that asks before sending a report
site/      landing page (nod-glasses.vercel.app); the app runs at /try/?demo
```

## Built for Heads Up

Built for the *Heads Up* hackathon (Even Realities × TVM Ventures × Daos Hub), Nov 23–29, 2026, for the
Messaging & News and AI Assistants & Work tracks.

## What existed before Nov 23

Built during the hackathon. Third-party pieces used as-is: the Even Hub SDK, CLI, simulator and `pretext`
(Even Realities), the official minimal template's structure, grammY (Telegram Bot API), `ws`, tsx, Vite and
TypeScript.
