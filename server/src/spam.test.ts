import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isSpam, quote, scoreMessage, type MessageFacts } from './spam.ts'

const facts = (text: string, over: Partial<MessageFacts> = {}): MessageFacts => ({
  text,
  hiddenLinks: 0,
  newMember: false,
  forwarded: false,
  ...over,
})

test('typical crypto scams are flagged with readable reasons', () => {
  const airdrop = scoreMessage(facts('🚀 Claim your free airdrop now! Connect wallet here: https://ton-gift.xyz', { newMember: true }))
  assert.ok(isSpam(airdrop))
  assert.deepEqual(airdrop.reasons, ['asks for wallet keys', 'crypto bait', 'link', 'new member'])

  assert.ok(isSpam(scoreMessage(facts('Earn $500 per day with my investment plan, DM me'))))
  assert.ok(isSpam(scoreMessage(facts('Send 100 USDT to 0x52908400098527886E0F7030069857D2E4169EE7 and get 200 back'))))
  assert.ok(isSpam(scoreMessage(facts('Join the VIP pump signal group t.me/+AbCdEf123', { forwarded: true }))))
})

test('normal group chat is not flagged', () => {
  for (const text of [
    'gm everyone, excited for demo day!',
    'Here are the slides: https://docs.google.com/presentation/d/abc',
    'Can someone review my PR? github.com/N-45div/Nod/pull/1',
    'The airdrop question is answered in the FAQ',
    'Welcome Sara 👋',
  ]) {
    assert.equal(isSpam(scoreMessage(facts(text, { newMember: true }))), false, text)
  }
})

test('context alone never flags a message', () => {
  const hello = scoreMessage(facts('hi all', { newMember: true, forwarded: true }))
  assert.equal(hello.score, 0)
})

test('hidden links count even when the text looks innocent', () => {
  const verdict = scoreMessage(facts('Claim your reward here', { hiddenLinks: 1, newMember: true }))
  assert.ok(isSpam(verdict))
  assert.ok(verdict.reasons.includes('hidden link'))
})

test('quote flattens and shortens the message for the lens', () => {
  assert.equal(quote('a\n\nb   c'), '"a b c"')
  const long = quote('x'.repeat(200), 20)
  assert.equal(long.length, 22)
  assert.ok(long.endsWith('…"'))
})
