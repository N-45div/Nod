// End-to-end check of the MCP server against a real Nod server in demo mode:
// a scripted pair of glasses connects over WebSocket, the MCP server asks through
// ask_on_glasses, the "glasses" tap yes, and the tool result must say YES.
//
//   NOD_URL=https://nod-server-tau.vercel.app NOD_API_KEY=... node mcp/e2e-live.mjs
//
// Demo mode only: there every connection counts as paired. With a Telegram bot the
// glasses would need a device token first.

import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const url = (process.env.NOD_URL ?? 'http://localhost:8787').replace(/\/+$/, '')
if (!process.env.NOD_API_KEY) {
  console.error('Set NOD_API_KEY (the server\'s key) and NOD_URL.')
  process.exit(1)
}
const title = `E2E check ${new Date().toISOString().slice(11, 19)}: ship it?`
const fail = why => {
  console.error(`FAIL: ${why}`)
  process.exit(1)
}
setTimeout(() => fail('no answer within 60 s'), 60_000).unref()

// 1. The glasses: connect, wait for our card, tap yes.
const glasses = new WebSocket(`${url.replace(/^http/, 'ws')}/ws`)
let card
glasses.onmessage = ev => {
  const msg = JSON.parse(String(ev.data))
  const found = msg.t === 'queue' && msg.items.find(item => item.title === title)
  if (found && !card) {
    card = found
    console.log(`lens   : [${card.source}] ${card.title}  (${card.yesLabel} / ${card.noLabel})`)
    setTimeout(() => glasses.send(JSON.stringify({ t: 'decide', id: card.id, choice: 'yes' })), 500)
  }
  if (msg.t === 'result' && card && msg.id === card.id) console.log(`lens   : ${msg.text}`)
}
await new Promise((resolve, reject) => {
  glasses.onopen = resolve
  glasses.onerror = () => reject(new Error(`could not open ${url}/ws`))
}).catch(err => fail(err.message))
glasses.send(JSON.stringify({ t: 'hello' }))

// 2. The agent side: run the MCP server and call the tool like a client would.
const mcp = spawn(process.execPath, [fileURLToPath(new URL('./nod-mcp.mjs', import.meta.url))], {
  env: { ...process.env, NOD_URL: url, NOD_SOURCE: 'E2E agent' },
  stdio: ['pipe', 'pipe', 'inherit'],
})
const send = msg => mcp.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`)
send({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '1' } } })
send({ method: 'notifications/initialized' })
send({ id: 2, method: 'tools/call', params: { name: 'ask_on_glasses', arguments: { title, yes: 'SHIP', no: 'WAIT', timeoutSec: 30 } } })

for await (const line of createInterface({ input: mcp.stdout })) {
  const msg = JSON.parse(line)
  if (msg.id !== 2) continue
  const text = msg.result?.content?.[0]?.text ?? JSON.stringify(msg)
  console.log(`agent  : ${text}`)
  mcp.stdin.end()
  glasses.close()
  if (msg.result?.structuredContent?.answer !== 'yes') fail('expected a yes')
  console.log('PASS')
  process.exit(0)
}
