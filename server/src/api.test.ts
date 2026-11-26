import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, before, test } from 'node:test'
import { createApi, parseAsk } from './api.ts'
import { DecisionQueue } from './queue.ts'

test('parseAsk fills defaults and cleans input', () => {
  const parsed = parseAsk({ title: '  Send the\nreport? ', yes: 'send' })
  assert.deepEqual(parsed, {
    ok: true,
    ask: { title: 'Send the report?', detail: '', source: 'API', yes: 'SEND', no: 'NO', timeoutSec: 120 },
  })
})

test('parseAsk rejects bad input with a helpful message', () => {
  assert.match(errorOf(parseAsk({})), /"title" is required/)
  assert.match(errorOf(parseAsk({ title: 'x'.repeat(121) })), /at most 120/)
  assert.match(errorOf(parseAsk({ title: 'ok', yes: 'A VERY LONG LABEL' })), /"yes" must be at most 12/)
  assert.match(errorOf(parseAsk({ title: 'ok', timeoutSec: 'soon' })), /must be a number/)
  assert.match(errorOf(parseAsk('nope')), /JSON object/)
})

test('parseAsk clamps the timeout', () => {
  const short = parseAsk({ title: 'ok', timeoutSec: 1 })
  const long = parseAsk({ title: 'ok', timeoutSec: 99999 })
  assert.equal(short.ok && short.ask.timeoutSec, 10)
  assert.equal(long.ok && long.ask.timeoutSec, 300)
})

const KEY = 'test-key-123'
const queue = new DecisionQueue()
const logged: string[] = []
let server: Server
let base = ''

before(async () => {
  const handle = createApi({ queue, apiKey: KEY, canAsk: () => true, log: text => logged.push(text) })
  server = createServer(async (req, res) => {
    if (!(await handle(req, res))) res.writeHead(404).end()
  })
  await new Promise<void>(resolve => server.listen(0, resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
after(() => server.close())

const ask = (body: unknown, key = KEY, signal?: AbortSignal) =>
  fetch(`${base}/api/ask`, {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })

test('a wrong key is refused', async () => {
  const res = await ask({ title: 'hi' }, 'wrong')
  assert.equal(res.status, 401)
  assert.equal(queue.list().length, 0)
})

test('the answer from the glasses comes back to the caller', async () => {
  const pending = ask({ title: 'Send the weekly report to 42 people?', source: 'Report Agent', yes: 'send', no: 'hold' })
  const card = await waitForCard()
  assert.equal(card.kind, 'approval')
  assert.equal(card.yesLabel, 'SEND')

  const outcome = await queue.decide(card.id, 'yes')
  assert.deepEqual(outcome, { id: card.id, ok: true, text: 'Report Agent: SEND' })

  const res = await pending
  assert.equal(res.status, 200)
  assert.deepEqual(await res.json(), { id: card.id, answer: 'yes', label: 'SEND' })
  assert.match(logged.at(-1) ?? '', /Report Agent asked "Send the weekly report to 42 people\?"\. You answered SEND/)
})

test('the card disappears when the caller gives up', async () => {
  const controller = new AbortController()
  const pending = ask({ title: 'Deploy now?' }, KEY, controller.signal).catch(() => null)
  await waitForCard()
  controller.abort()
  await pending
  for (let i = 0; i < 50 && queue.list().length > 0; i++) await new Promise(r => setTimeout(r, 10))
  assert.equal(queue.list().length, 0)
})

async function waitForCard() {
  for (let i = 0; i < 100; i++) {
    const card = queue.list()[0]
    if (card) return card
    await new Promise(r => setTimeout(r, 10))
  }
  throw new Error('no card appeared')
}

function errorOf(parsed: ReturnType<typeof parseAsk>): string {
  return parsed.ok ? '' : parsed.error
}
