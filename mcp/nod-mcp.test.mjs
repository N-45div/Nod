// Drives nod-mcp.mjs the way an MCP client does (JSON-RPC over stdio) against a fake Nod approval API.

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { createInterface } from 'node:readline'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const KEY = 'test-key'
let api
let apiUrl
let respond // how the fake Nod answers the next /api/ask
const seen = [] // requests the fake Nod received

before(async () => {
  api = createServer((req, res) => {
    let raw = ''
    req.on('data', c => (raw += c))
    req.on('end', () => {
      const entry = { auth: req.headers.authorization, body: JSON.parse(raw || '{}'), closed: false }
      seen.push(entry)
      res.on('close', () => (entry.closed = !res.writableFinished))
      respond(res, entry)
    })
  })
  await new Promise(resolve => api.listen(0, '127.0.0.1', resolve))
  apiUrl = `http://127.0.0.1:${api.address().port}`
})

after(() => api.close())

/** Starts the MCP server and returns helpers to talk to it. */
function startMcp(env = {}) {
  const child = spawn(process.execPath, [fileURLToPath(new URL('./nod-mcp.mjs', import.meta.url))], {
    env: { ...process.env, NOD_URL: apiUrl, NOD_API_KEY: KEY, ...env },
    stdio: ['pipe', 'pipe', 'ignore'],
  })
  const waiting = new Map()
  const notes = []
  createInterface({ input: child.stdout }).on('line', line => {
    const msg = JSON.parse(line)
    if (msg.id !== undefined && waiting.has(msg.id)) {
      waiting.get(msg.id)(msg)
      waiting.delete(msg.id)
    } else notes.push(msg)
  })
  let next = 1
  const send = msg => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`)
  const request = (method, params) => {
    const id = next++
    send({ id, method, params })
    return { id, done: new Promise(resolve => waiting.set(id, resolve)) }
  }
  return { child, send, request, notes, stop: () => child.stdin.end() }
}

const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}

test('initialize and tools/list describe one ask_on_glasses tool', async () => {
  const mcp = startMcp()
  const init = await mcp.request('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'test', version: '1' },
  }).done
  assert.equal(init.result.protocolVersion, '2025-06-18')
  assert.ok(init.result.capabilities.tools)
  assert.match(init.result.instructions, /ask_on_glasses/)
  mcp.send({ method: 'notifications/initialized' })

  const list = await mcp.request('tools/list', {}).done
  assert.deepEqual(list.result.tools.map(t => t.name), ['ask_on_glasses'])
  assert.deepEqual(list.result.tools[0].inputSchema.required, ['title'])

  const older = await mcp.request('initialize', { protocolVersion: '1999-01-01' }).done
  assert.equal(older.result.protocolVersion, '2025-06-18', 'unknown versions get the newest one')
  const unknown = await mcp.request('resources/list', {}).done
  assert.equal(unknown.error.code, -32601)
  mcp.stop()
})

test('a yes on the glasses comes back as the tool result', async () => {
  respond = (res, entry) => json(res, 200, { id: 'd1', answer: 'yes', label: entry.body.yes })
  const mcp = startMcp({ NOD_SOURCE: 'Claude' })
  const call = await mcp.request('tools/call', {
    name: 'ask_on_glasses',
    arguments: { title: 'Deploy v2.3 to production?', detail: 'All checks green.', yes: 'DEPLOY', no: 'WAIT' },
  }).done
  const sent = seen.at(-1)
  assert.equal(sent.auth, `Bearer ${KEY}`)
  assert.equal(sent.body.title, 'Deploy v2.3 to production?')
  assert.equal(sent.body.source, 'Claude')
  assert.equal(call.result.isError, undefined)
  assert.deepEqual(call.result.structuredContent, { answer: 'yes', label: 'DEPLOY', id: 'd1' })
  assert.match(call.result.content[0].text, /YES \(DEPLOY\)\. Go ahead\./)
  mcp.stop()
})

test('a timeout reads as no', async () => {
  respond = res => json(res, 200, { id: 'd2', answer: 'timeout' })
  const mcp = startMcp()
  const call = await mcp.request('tools/call', { name: 'ask_on_glasses', arguments: { title: 'Send it?' } }).done
  assert.equal(call.result.structuredContent.answer, 'timeout')
  assert.match(call.result.content[0].text, /Treat it as no/)
  mcp.stop()
})

test('Nod errors become tool errors the agent can read', async () => {
  respond = res => json(res, 409, { error: 'No glasses are paired yet, so nobody could answer.' })
  const mcp = startMcp()
  const call = await mcp.request('tools/call', { name: 'ask_on_glasses', arguments: { title: 'Send it?' } }).done
  assert.equal(call.result.isError, true)
  assert.match(call.result.content[0].text, /409.*No glasses are paired/)

  const missing = await mcp.request('tools/call', { name: 'ask_on_glasses', arguments: {} }).done
  assert.equal(missing.result.isError, true)
  const wrongTool = await mcp.request('tools/call', { name: 'nope', arguments: {} }).done
  assert.equal(wrongTool.error.code, -32602)
  mcp.stop()

  const unconfigured = startMcp({ NOD_API_KEY: '' })
  const off = await unconfigured.request('tools/call', { name: 'ask_on_glasses', arguments: { title: 'Hi?' } }).done
  assert.match(off.result.content[0].text, /NOD_API_KEY/)
  unconfigured.stop()
})

test('cancelling the call takes the question off the glasses', async () => {
  let arrived
  const asked = new Promise(resolve => (arrived = resolve))
  respond = (_res, entry) => arrived(entry) // never answers
  const mcp = startMcp()
  const { id } = mcp.request('tools/call', { name: 'ask_on_glasses', arguments: { title: 'Wait for me?' } })
  const entry = await asked
  mcp.send({ method: 'notifications/cancelled', params: { requestId: id, reason: 'user stopped' } })
  for (let i = 0; i < 50 && !entry.closed; i++) await new Promise(r => setTimeout(r, 20))
  assert.equal(entry.closed, true, 'the HTTP request to Nod was closed, so Nod removes the card')
  mcp.stop()
})

test('progress notifications keep long waits alive', async () => {
  let answerNow
  respond = res => (answerNow = () => json(res, 200, { id: 'd3', answer: 'no', label: 'HOLD' }))
  const mcp = startMcp()
  const pending = mcp.request('tools/call', {
    name: 'ask_on_glasses',
    arguments: { title: 'Send it?' },
    _meta: { progressToken: 'p1' },
  })
  await new Promise(r => setTimeout(r, 5600))
  answerNow()
  const call = await pending.done
  assert.match(call.result.content[0].text, /NO \(HOLD\)/)
  const progress = mcp.notes.filter(n => n.method === 'notifications/progress')
  assert.ok(progress.length >= 1)
  assert.equal(progress[0].params.progressToken, 'p1')
  mcp.stop()
})
