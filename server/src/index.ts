// Nod server: one HTTP server that also accepts the glasses app's WebSocket at /ws.
// With TELEGRAM_BOT_TOKEN set, glasses must pair through the bot before they see anything.
// Without it, the server runs in demo mode and every connection is treated as paired.

import { createServer } from 'node:http'
import { join } from 'node:path'
import { WebSocketServer, type WebSocket } from 'ws'
import type { ClientMessage, ServerMessage } from '../../shared/protocol.ts'
import { createApi } from './api.ts'
import { config } from './config.ts'
import { startDemo } from './demo.ts'
import { Pairing } from './pairing.ts'
import { DecisionQueue } from './queue.ts'
import { Store } from './store.ts'
import { startTelegram, type TelegramSource } from './telegram.ts'

const queue = new DecisionQueue()
const store = new Store(config.dataDir)
const pairing = new Pairing()

interface Client {
  paired: boolean
  cancelPairing?: () => void
}
const clients = new Map<WebSocket, Client>()
let telegram: TelegramSource | null = null

function send(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg))
}

/** Decisions only ever go to paired glasses. */
function broadcast(msg: ServerMessage): void {
  for (const [ws, client] of clients) if (client.paired) send(ws, msg)
}

queue.onChange(() => broadcast({ t: 'queue', items: queue.list() }))

function markPaired(ws: WebSocket, client: Client, token: string): void {
  client.paired = true
  client.cancelPairing?.()
  client.cancelPairing = undefined
  send(ws, { t: 'paired', token, owner: store.owner?.name ?? 'demo mode' })
  send(ws, { t: 'queue', items: queue.list() })
}

function onHello(ws: WebSocket, client: Client, token: string | undefined): void {
  if (!telegram) {
    markPaired(ws, client, 'demo')
    return
  }
  if (store.hasDevice(token)) {
    markPaired(ws, client, token as string)
    return
  }
  // Unknown glasses: show a one-time code and wait for `/pair <code>` in Telegram.
  client.paired = false
  client.cancelPairing?.()
  const { code, cancel } = pairing.issue(claim => {
    // The first account to pair becomes the owner; record it before telling the glasses who paired.
    if (!store.owner) store.setOwner({ id: claim.telegramId, name: claim.name })
    const newToken = store.addDevice()
    markPaired(ws, client, newToken)
    console.log('[pair] glasses paired')
  })
  client.cancelPairing = cancel
  send(ws, { t: 'pair', code, bot: telegram.botName })
}

const handleApi = createApi({
  queue,
  apiKey: config.apiKey,
  // With a bot, someone must have paired glasses to answer; demo mode always can.
  canAsk: () => !telegram || Boolean(store.owner),
  log: text => void telegram?.notifyOwner(text),
})

const http = createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  if (await handleApi(req, res)) return
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(
      JSON.stringify({
        ok: true,
        telegram: Boolean(telegram),
        paired: Boolean(store.owner),
        api: Boolean(config.apiKey),
        clients: clients.size,
        queued: queue.list().length,
      }),
    )
    return
  }
  res.writeHead(404, { 'Content-Type': 'text/plain' })
  res.end('Not found')
})

const wss = new WebSocketServer({ server: http, path: '/ws' })

wss.on('connection', ws => {
  const client: Client = { paired: false }
  clients.set(ws, client)
  console.log(`[ws] glasses connected (${clients.size} open)`)

  ws.on('message', async raw => {
    let msg: ClientMessage
    try {
      msg = JSON.parse(String(raw)) as ClientMessage
    } catch {
      send(ws, { t: 'error', text: 'Bad message.' })
      return
    }
    if (msg.t === 'hello') {
      onHello(ws, client, msg.token)
      return
    }
    if (!client.paired) {
      send(ws, { t: 'error', text: 'Pair your glasses first.' })
      return
    }
    if (msg.t === 'skip') {
      queue.skip(msg.id)
    } else if (msg.t === 'decide') {
      console.log(`[ws] decide ${msg.id} -> ${msg.choice}`)
      const outcome = await queue.decide(msg.id, msg.choice)
      broadcast({ t: 'result', ...outcome })
    }
  })

  ws.on('close', () => {
    client.cancelPairing?.()
    clients.delete(ws)
    console.log(`[ws] glasses disconnected (${clients.size} open)`)
  })
})

if (config.botToken) {
  try {
    telegram = await startTelegram({
      token: config.botToken,
      ownerId: config.ownerId,
      dev: config.dev,
      queue,
      store,
      pairing,
      // After /unpair, drop every connection; the glasses reconnect and show a new code.
      onUnpair: () => {
        for (const ws of clients.keys()) ws.close()
      },
    })
  } catch (err) {
    console.error('[telegram] could not start the bot. Check TELEGRAM_BOT_TOKEN in server/.env.')
    console.error(err instanceof Error ? err.message : err)
    process.exit(1)
  }
}
if (telegram) {
  // Join requests and spam cards that were waiting when the server stopped.
  const restored = queue.load(join(config.dataDir, 'queue.json'))
  if (restored) console.log(`[queue] restored ${restored} waiting decision${restored === 1 ? '' : 's'}`)
}
if (config.demo) startDemo(queue, config.demoEverySec * 1000)

http.listen(config.port, () => {
  const mode = [telegram ? `Telegram ${telegram.botName}` : null, config.demo ? 'demo decisions' : null, config.apiKey ? 'approval API' : null]
    .filter(Boolean)
    .join(' + ')
  console.log(`[nod] server on http://localhost:${config.port} (WebSocket at /ws, ${mode})`)
})
