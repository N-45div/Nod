import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Pairing } from './pairing.ts'
import { Store } from './store.ts'

test('a code pairs once and only once', () => {
  const pairing = new Pairing()
  const claimed: string[] = []
  const { code } = pairing.issue(c => claimed.push(c.name))
  assert.match(code, /^\d{6}$/)
  assert.deepEqual(pairing.claim(code, 1, '@me'), { ok: true })
  assert.equal(pairing.claim(code, 1, '@me').ok, false)
  assert.deepEqual(claimed, ['@me'])
})

test('codes tolerate spaces and dashes', () => {
  const pairing = new Pairing()
  const { code } = pairing.issue(() => {})
  const spaced = `${code.slice(0, 3)} - ${code.slice(3)}`
  assert.equal(pairing.claim(spaced, 1, '@me').ok, true)
})

test('a cancelled code no longer works', () => {
  const pairing = new Pairing()
  const { code, cancel } = pairing.issue(() => {})
  cancel()
  assert.equal(pairing.claim(code, 1, '@me').ok, false)
})

test('too many wrong codes lock the user out', () => {
  const pairing = new Pairing()
  const { code } = pairing.issue(() => {})
  const wrong = code === '000000' ? '111111' : '000000'
  for (let i = 0; i < 5; i++) assert.equal(pairing.claim(wrong, 7, '@x').ok, false)
  const locked = pairing.claim(code, 7, '@x')
  assert.equal(locked.ok, false)
  assert.match(locked.ok ? '' : locked.reason, /Too many/)
  // Another user is not affected.
  assert.equal(pairing.claim(code, 8, '@y').ok, true)
})

test('store keeps only token hashes and survives a restart', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nod-store-'))
  const store = new Store(dir)
  store.setOwner({ id: 42, name: '@me' })
  const token = store.addDevice()
  assert.equal(store.hasDevice(token), true)
  assert.equal(store.hasDevice('nope'), false)
  assert.equal(store.hasDevice(undefined), false)

  const reloaded = new Store(dir)
  assert.equal(reloaded.owner?.id, 42)
  assert.equal(reloaded.hasDevice(token), true)

  reloaded.reset()
  assert.equal(new Store(dir).hasDevice(token), false)
  assert.equal(new Store(dir).owner, undefined)
})
