import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { DecisionQueue, type NewDecision } from './queue.ts'

const card = (title: string, key?: string): NewDecision => ({
  kind: 'join_request',
  source: 'nod_test',
  title,
  detail: '',
  yesLabel: 'APPROVE',
  noLabel: 'DECLINE',
  key,
})

const greeter = (done: string[]) => (data: unknown) => async (choice: string) => {
  const { who } = data as { who: string }
  done.push(`${choice} ${who}`)
  return `Approved ${who}`
}

test('saved decisions survive a restart and still carry out the answer', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'nod-queue-')), 'queue.json')
  const first = new DecisionQueue()
  first.handle('join', greeter([]))
  first.load(file)
  const saved = first.addSaved(card('@sara wants to join', 'join:1:2'), { type: 'join', data: { who: '@sara' } })
  first.add(card('in memory only'), async () => 'gone after a restart')
  first.skip(saved.id) // order changes are saved too

  const done: string[] = []
  const second = new DecisionQueue()
  second.handle('join', greeter(done))
  assert.equal(second.load(file), 1)
  assert.deepEqual(second.list().map(d => d.title), ['@sara wants to join'])
  assert.equal(second.list()[0].id, saved.id) // same id, so glasses mid-countdown still match

  assert.deepEqual(await second.decide(saved.id, 'yes'), { id: saved.id, ok: true, text: 'Approved @sara' })
  assert.deepEqual(done, ['yes @sara'])

  const third = new DecisionQueue()
  third.handle('join', greeter([]))
  assert.equal(third.load(file), 0) // answered decisions are not restored
})

test('saved decisions without a handler are dropped on load', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'nod-queue-')), 'queue.json')
  const first = new DecisionQueue()
  first.handle('spam', greeter([]))
  first.load(file)
  first.addSaved(card('spam card'), { type: 'spam', data: { who: '@x' } })

  const demoOnly = new DecisionQueue() // e.g. restarted without a bot token
  assert.equal(demoOnly.load(file), 0)
  assert.equal(demoOnly.list().length, 0)
})

test('an unreadable file starts an empty queue', () => {
  const queue = new DecisionQueue()
  assert.equal(queue.load(join(tmpdir(), 'nod-missing', 'nope.json')), 0)
})

test('removeByPrefix clears one group and leaves the rest', () => {
  const queue = new DecisionQueue()
  queue.add(card('a', 'join:-100:1'), async () => '')
  queue.add(card('b', 'spam:-100:2'), async () => '')
  queue.add(card('c', 'join:-200:1'), async () => '')
  assert.equal(queue.removeByPrefix('join:-100:'), 1)
  assert.deepEqual(queue.list().map(d => d.title), ['b', 'c'])
})
