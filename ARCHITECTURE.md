# Nod architecture

Nod has two parts: a small **server** that holds a queue of yes/no decisions, and a **glasses app** that shows one
decision at a time on the Even G2 lens and sends back the answer. Telegram and other bots only ever talk to the
server; the glasses only ever talk to the server. Everything the glasses send is "yes", "no" or "later" for a card
id. The action that carries out the answer stays on the server.

```mermaid
flowchart LR
  subgraph Sources
    TG["Telegram groups<br/>(join requests, messages)"]
    AG["Bots and AI agents<br/>(POST /api/ask, or the MCP tool)"]
    DM["Demo samples<br/>(no bot token)"]
  end

  subgraph Server["Nod server (Node, one process)"]
    BOT["telegram.ts<br/>grammY bot, long polling"]
    SW["spamwatch.ts + spam.ts<br/>score group messages"]
    API["api.ts<br/>approval API"]
    Q["queue.ts<br/>DecisionQueue"]
    WS["index.ts<br/>HTTP + WebSocket /ws"]
    ST[("data/<br/>state.json, queue.json")]
  end

  subgraph Phone["Phone: Even Realities app"]
    APP["Nod web app (WebView)<br/>main.ts, screens.ts, link.ts"]
  end

  G2["Even G2 lens<br/>576×288, 3 text containers"]

  TG -- updates --> BOT
  BOT --> SW
  BOT -- join cards --> Q
  SW -- spam cards --> Q
  AG --> API -- approval cards --> Q
  DM --> Q
  Q <--> ST
  Q -- queue --> WS
  WS <-- "WebSocket (shared/protocol.ts)" --> APP
  APP -- "text upgrades (BLE via Even app)" --> G2
  G2 -- "tap, swipe, hold" --> APP
  Q -- "approve / ban / answer" --> BOT
  BOT -- "Bot API calls + activity log" --> TG
  API -- "HTTP response" --> AG
```

## Components

| Part | Files | Job |
| --- | --- | --- |
| Wire protocol | `shared/protocol.ts` | The only types both sides share: `Decision`, `ClientMessage`, `ServerMessage`. No dependencies, imported by Vite and Node. |
| HTTP + WebSocket | `server/src/index.ts` | One `http` server: `/ws` for glasses, `/api/ask` for agents, `/health`. Tracks connected glasses and broadcasts the queue to paired ones only. |
| Decision queue | `server/src/queue.ts` | Ordered list of decisions, each with the action that carries out the answer. Runs each answer exactly once. Saves restorable cards to `queue.json`. |
| Telegram source | `server/src/telegram.ts`, `admins.ts` | The bot: `/start`, `/pair`, `/unpair`; join requests; bot rights changes; the activity log sent to the owner. |
| Spam source | `server/src/spamwatch.ts`, `spam.ts` | Scores group messages with local heuristics and groups a sender's flagged messages into one BAN / KEEP card. |
| Approval API | `server/src/api.ts` | `POST /api/ask` puts a card on the lens and holds the HTTP response open until you answer or it times out. |
| MCP server | `mcp/nod-mcp.mjs` | A separate stdio process that AI agents run as a tool (`ask_on_glasses`). It calls `/api/ask` and returns the answer as the tool result. |
| Pairing and state | `server/src/pairing.ts`, `store.ts` | One-time 6-digit codes; the owner and hashed device tokens in `state.json`. |
| Demo source | `server/src/demo.ts` | Sample cards in the exact formats of the real ones, so the app runs without a bot. |
| App logic | `glasses/src/main.ts` | State, input handling, the 3-second countdown, the idle history. |
| Screens | `glasses/src/screens.ts` | Pure functions from state to `{ header, body, footer }`, measured in lens pixels. |
| Lens driver | `glasses/src/lens.ts` | Creates the three text containers and sends only the parts that changed. |
| Host | `glasses/src/host.ts` | The Even Hub SDK bridge, or a browser preview (`?preview`) with keyboard input. |
| Link | `glasses/src/link.ts` | WebSocket client with backoff reconnect; resends `hello` with the saved token on every connect. |

## The decision lifecycle

A source creates a decision together with its action. The glasses never see the action.

```ts
queue.add(newDecision, async choice => 'Approved @ahmed')            // in memory only (API callers)
queue.addSaved(newDecision, { type: 'join', data: { chatId, userId } }) // saved, rebuilt after a restart
queue.handle('join', data => async choice => { /* Bot API call */ })    // how saved actions run
```

```mermaid
sequenceDiagram
  participant S as Source (Telegram / API)
  participant Q as DecisionQueue
  participant W as WebSocket
  participant A as Glasses app
  participant U as Wearer

  S->>Q: add / addSaved (decision + action)
  Q->>W: onChange
  W->>A: { t: "queue", items }
  A->>U: card on the lens
  U->>A: tap (yes) or swipe down (no)
  Note over A: 3 s countdown, a tap cancels
  A->>W: { t: "decide", id, choice }
  W->>Q: decide(id, choice)
  Q->>S: run the action (approve, ban, answer the HTTP call)
  S-->>Q: one line, e.g. "Approved @ahmed_eth"
  Q->>W: queue changed (card removed)
  W->>A: { t: "result", id, ok, text }
  A->>U: confirmation, then the next card
```

Rules the queue keeps:

- **Exactly once.** `decide` marks a card as running before the action starts; a second `decide` for the same id gets
  "Already in progress" or "Already handled". The card is removed whether the action succeeds or fails.
- **Keys replace and remove.** A source can give a card a key (`join:<chat>:<user>`, `spam:<chat>:<user>`,
  `api:<uuid>`). A new card with the same key replaces the old one (a spammer's third message updates the same
  card), and `removeByKey` / `removeByPrefix` take cards off the lens (an API caller gave up, the bot lost its rights
  in a group, the owner unpaired).
- **Later.** `skip` moves a card to the back of the queue.
- **Restart-safe.** Cards added with `addSaved` are written to `data/queue.json` (temp file, then rename) on every
  change and rebuilt on start once their handlers are registered. API cards are not saved: their caller's HTTP
  connection does not survive a restart either.

## Wire protocol

One WebSocket per pair of glasses, JSON messages from `shared/protocol.ts`:

| Direction | Message | Meaning |
| --- | --- | --- |
| glasses → server | `hello { token? }` | Sent on every connect, with the device token if the glasses have one. |
| glasses → server | `decide { id, choice }` | The answer, sent after the countdown ends. |
| glasses → server | `skip { id }` | Move the card to the back. |
| server → glasses | `pair { code, bot }` | Unknown glasses: show this code and the bot name. |
| server → glasses | `paired { token, owner }` | Pairing done; the glasses save the token. |
| server → glasses | `queue { items }` | The full queue, sent on connect and on every change. |
| server → glasses | `result { id, ok, text }` | What happened, shown as the confirmation line. |
| server → glasses | `error { text }` | Bad message or not paired. |

The server always sends the whole queue rather than diffs. The phone suspends the WebView when the app is in the
background, so the socket can drop at any time; a full resend on reconnect means the glasses never need to catch up.

## Pairing and trust

```mermaid
sequenceDiagram
  participant A as Glasses app
  participant N as Nod server
  participant B as Telegram bot
  participant P as Owner's phone (Telegram)

  A->>N: hello (no token)
  N->>A: pair { code: "086952", bot: "@NodBot" }
  P->>B: /pair 086952
  B->>N: claim(code, telegramId)
  N->>N: first account to pair becomes the owner
  N->>A: paired { token } + queue
  A->>A: save token (Even app local storage)
  Note over A,N: next launches: hello { token } and the queue arrives straight away
```

- **Who is wearing the glasses** is proven by sending the code from your own Telegram account. Codes expire after
  10 minutes; five wrong codes lock that Telegram account out for 10 minutes.
- **One owner per server.** The first account to pair owns it (or only `NOD_OWNER_ID`, if set). Other accounts are
  refused. `/unpair` forgets the owner and every device, clears their group cards and closes open connections.
- **Device tokens** are 24 random bytes, given to the glasses once and stored on the server only as SHA-256 hashes.
- **Only your groups.** Join and spam cards come only from groups where both the owner and the bot are admins
  (admin lists cached for 5 minutes). Group admins are never scored as spam.
- **Bot API only.** The bot never logs in as you, so it cannot read your private chats. Group messages are scored in
  memory and dropped; only a short quote of a flagged message is kept (in `queue.json`, until you answer) and shown
  on your lens.
- **Nothing happens silently.** Every action taken from the glasses, and every failure, is sent to the owner as a
  bot message ("✅ Approved @ahmed_eth in TON Builders (from your glasses)").
- **Approval API** requires `Authorization: Bearer <NOD_API_KEY>` (compared in constant time), refuses calls while
  no glasses are paired, caps open questions at 20 and bodies at 16 KB, and clamps timeouts to 10–300 s.

## Sources

**Join requests.** Telegram sends `chat_join_request` when "Approve new members" is on. The card shows the bio,
Premium status and the invite link's name. Yes calls `approveChatJoinRequest`, no calls `declineChatJoinRequest`.

**Spam and scams.** `spam.ts` scores a message with plain rules: wallet-key phishing (3 points), crypto and money
bait, "DM me", wallet addresses (2 each), links, short links, invite links, hidden links and emoji floods (1 each).
Being a new member or a forward adds a point only when something else already matched, so newcomers can say hello.
A message at 3 points or more becomes a card whose "Why:" line lists the matched reasons. BAN deletes the flagged
messages and bans with `revoke_messages`; KEEP marks the sender as trusted for the life of the process.

**Approval API.** Any script or agent can ask:

```
POST /api/ask   { "title": "Send the weekly report to 42 people?", "source": "Report Agent", "yes": "SEND", "no": "HOLD" }
→ (after you answer) { "id": "…", "answer": "yes", "label": "SEND" }   or "no", or "timeout"
```

If the caller disconnects or the timeout passes, the card leaves the lens. See `examples/report-agent.mjs`.

**AI agents over MCP.** `mcp/nod-mcp.mjs` speaks the Model Context Protocol over stdio (newline-delimited JSON-RPC,
no dependencies) and offers one tool, `ask_on_glasses`. A tool call becomes a `POST /api/ask`; the answer becomes the
tool result ("The user answered YES (DEPLOY). Go ahead."). While waiting it sends `notifications/progress` every
5 s, and a `notifications/cancelled` from the client aborts the HTTP request, which takes the card off the lens.

```mermaid
sequenceDiagram
  participant M as AI agent (MCP client)
  participant P as nod-mcp.mjs
  participant N as Nod server
  participant G as Glasses
  M->>P: tools/call ask_on_glasses { title, detail, yes, no }
  P->>N: POST /api/ask (Bearer NOD_API_KEY)
  N->>G: card on the lens
  G->>N: tap (yes)
  N-->>P: { answer: "yes", label: "DEPLOY" }
  P-->>M: "The user answered YES (DEPLOY). Go ahead."
```

**Bot rights.** When the bot is added, promoted or removed (`my_chat_member`), it tells the owner which rights are
missing and takes cards it can no longer carry out off the lens.

## The glasses app

The app is a web page that the Even Realities app runs in a WebView on the phone. The SDK bridge turns three text
containers into what the G2 shows; the app never draws pixels.

```
┌───────────────────────── 576 ─────────────────────────┐
│ header   40 px   NOD ◆ group · kind        3 left     │
├───────────────────────────────────────────────────────┤
│ body    196 px   title + detail (captures input)       │
│                  6 lines, measured with pretext        │
├───────────────────────────────────────────────────────┤
│ footer   48 px   tap ▶ APPROVE        swipe ▼ DECLINE │
└───────────────────────────────────────────────────────┘
```

- **Screens are pure functions** of state (`cardScreen`, `countdownScreen`, `doneScreen`, `idleScreen`,
  `pairScreen`, `offlineScreen`). Text is fitted to the lens with `@evenrealities/pretext` so lines never wrap
  unexpectedly.
- **Only changes go over Bluetooth.** `Lens.show` compares each container with what is already on the lens and
  sends `textContainerUpgrade` only for the ones that differ. Writes are serialized; if several renders arrive while
  one is in flight, only the newest is sent.
- **Input:**

  | Gesture | Card | Countdown |
  | --- | --- | --- |
  | Tap | start "yes" countdown | cancel |
  | Swipe down | start "no" countdown | — |
  | Swipe up | later (back of the queue) | — |
  | Hold | show the full detail | — |
  | Double tap | exit (the OS confirms) | exit |

- **The countdown** is 6 ticks of 500 ms on the glasses. Nothing is sent until it ends, so a mistaken tap costs
  nothing. If the card disappears from the queue meanwhile (handled in Telegram, the caller gave up), the countdown
  is cancelled.
- **Offline is safe.** If the socket is down when the countdown ends, the lens says "Offline. Nothing was sent." and
  the card stays.

## Deployment

```mermaid
flowchart LR
  subgraph Host["Render / any Docker host"]
    C["nod-server container<br/>PORT 8787, NOD_DATA_DIR"]
    V[("volume: state.json, queue.json")]
  end
  TGAPI["api.telegram.org"]
  EHPK["nod.ehpk<br/>whitelist: https:// + wss:// host"]

  C -- "long polling (outbound)" --> TGAPI
  EHPK -- "wss://host/ws" --> C
  AGENT["agents"] -- "https://host/api/ask" --> C
  C --- V
```

- **One process, one bot token.** Telegram allows one long-polling consumer per token, so run one server per bot.
  No public webhook URL is needed; the server only makes outbound calls to Telegram.
- **The glasses app is packed per server.** `npm run pack:prod -- https://host` builds the app with
  `VITE_NOD_SERVER=wss://host/ws` and writes the `.ehpk` with that origin in the network whitelist.
- **State is two small JSON files** in `NOD_DATA_DIR`. Without a persistent disk (Render's free plan), a restart
  forgets the pairing and waiting cards; pair again with `/pair`.
- **Settings** come from the environment: `TELEGRAM_BOT_TOKEN`, `NOD_OWNER_ID`, `NOD_API_KEY`, `NOD_DATA_DIR`,
  `NOD_DEMO`, `NOD_DEMO_EVERY_SEC`, `NOD_DEV`, `PORT` (see `server/.env.example`).

## Modes

| Mode | When | Behaviour |
| --- | --- | --- |
| Demo | no `TELEGRAM_BOT_TOKEN` | Every connection counts as paired; sample cards arrive every `NOD_DEMO_EVERY_SEC`. |
| Telegram | bot token set | Glasses must pair; real join and spam cards; saved queue restored on start. |
| Telegram + demo | bot token and `NOD_DEMO=1` | Both, for filming with a real bot. |
| Dev | `NOD_DEV=1` | `/testjoin` in a group and scoring of the owner's own messages, so one account can test every flow. |

## Tests

`cd server && npm test` runs the Node test runner over the queue (save and restore, dropping unknown types,
clearing one group), pairing (one-use codes, lockout, hashed tokens), the approval API (input checks, auth, the answer
reaching the caller, the card leaving when the caller gives up), spam scoring and the Telegram text helpers.
`cd mcp && npm test` drives the MCP server like a client does (initialize, tools/list, yes / timeout / errors,
cancellation, progress).
