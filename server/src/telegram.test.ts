import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GrammyError } from 'grammy'
import type { ChatJoinRequest, User } from 'grammy/types'
import { friendlyError, handle, joinDetail } from './telegram.ts'

const user = (over: Partial<User> = {}): User => ({ id: 1, is_bot: false, first_name: 'Sara', ...over })

test('handle prefers the username', () => {
  assert.equal(handle(user({ username: 'sara_builds' })), '@sara_builds')
  assert.equal(handle(user({ last_name: 'K' })), 'Sara K')
})

test('join request detail shows bio, premium and the invite link name', () => {
  const req = {
    chat: { id: -100, type: 'supergroup', title: 'TON Builders' },
    from: user({ is_premium: true }),
    user_chat_id: 1,
    date: 0,
    bio: 'Designer in Dubai',
    invite_link: { invite_link: 'https://t.me/+x', name: 'Demo Day', creator: user(), creates_join_request: true, is_primary: false, is_revoked: false },
  } as ChatJoinRequest
  assert.equal(joinDetail(req), 'Bio: Designer in Dubai. Premium account. Applied via link "Demo Day".')
  assert.equal(joinDetail({ ...req, bio: 'Hi there!', invite_link: undefined, from: user() }), 'Bio: Hi there!')
  assert.equal(joinDetail({ ...req, bio: undefined, invite_link: undefined, from: user() }), 'No bio.')
})

test('Telegram errors become short lens lines', () => {
  const err = (description: string) =>
    new GrammyError('call failed', { ok: false, error_code: 400, description }, 'approveChatJoinRequest', {})
  assert.equal(friendlyError(err('Bad Request: HIDE_REQUESTER_MISSING')), 'Already handled in Telegram.')
  assert.equal(friendlyError(err('Bad Request: USER_ALREADY_PARTICIPANT')), 'Already a member.')
  assert.match(friendlyError(err('Bad Request: not enough rights to manage join requests')), /admin rights/)
  assert.equal(friendlyError(err("Bad Request: can't remove chat owner")), "Can't ban a group admin.")
  assert.equal(friendlyError(err('Bad Request: user is an administrator of the chat')), "Can't ban a group admin.")
  assert.match(friendlyError(err('Bad Request: not enough rights to restrict/unrestrict chat member')), /Ban users/)
  assert.equal(friendlyError(err("Bad Request: message can't be deleted")), "Telegram won't let me delete that message.")
  assert.equal(friendlyError(err('Bad Request: something new')), 'something new')
})
