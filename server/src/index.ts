// Nod server: one HTTP server that also accepts the glasses app's WebSocket at /ws.
// Today it runs in demo mode only; the Telegram source is added on Day 3 (see PLAN.md).

import { createServer } from 'node:http'
import { WebSocketServer, type WebSocket } from 'ws'
import type { ClientMessage, ServerMessage } from '../../shared/protocol.ts'
import { startDemo } from './demo.ts'
import { DecisionQueue } from './queue.ts'

const PORT = Number(process.env.PORT ?? 8787)

const queue = new DecisionQueue()
const clients = new Set<WebSocket>()

function send(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg))
}

function broadcast(msg: ServerMessage): void {
  for (const ws of clients) send(ws, msg)
}

queue.onChange(() => broadcast({ t: 'queue', items: queue.list() }))

const http = createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ ok: true, clients: clients.size, queued: queue.list().length }))
    return
  }
  res.writeHead(404, { 'Content-Type': 'text/plain' })
  res.end('Not found')
})

const wss = new WebSocketServer({ server: http, path: '/ws' })

wss.on('connection', ws => {
  clients.add(ws)
  console.log(`[ws] glasses connected (${clients.size} open)`)

  ws.on('message', async raw => {
    let msg: ClientMessage
    try {
      msg = JSON.parse(String(raw)) as ClientMessage
    } catch {
      send(ws, { t: 'error', text: 'Bad message.' })
      return
    }
    switch (msg.t) {
      case 'hello':
        // Pairing with Telegram arrives on Day 3; demo mode treats every client as paired.
        send(ws, { t: 'paired', token: 'demo', owner: 'demo mode' })
        send(ws, { t: 'queue', items: queue.list() })
        break
      case 'skip':
        queue.skip(msg.id)
        break
      case 'decide': {
        console.log(`[ws] decide ${msg.id} → ${msg.choice}`)
        const outcome = await queue.decide(msg.id, msg.choice)
        broadcast({ t: 'result', ...outcome })
        break
      }
    }
  })

  ws.on('close', () => {
    clients.delete(ws)
    console.log(`[ws] glasses disconnected (${clients.size} open)`)
  })
})

startDemo(queue)

http.listen(PORT, () => {
  console.log(`[nod] server on http://localhost:${PORT} (WebSocket at /ws, demo mode)`)
})
