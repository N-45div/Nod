// Watches messages in groups where the paired user and the bot are admins, and turns
// likely spam or scams into a card: BAN (delete their messages and ban them) or KEEP.
//
// Messages are scored in memory and never stored. Only a short quote of a flagged
// message is shown on the user's own glasses.

import type { Bot } from 'grammy'
import type { Message } from 'grammy/types'
import type { Admins } from './admins.ts'
import type { DecisionQueue } from './queue.ts'
import { isSpam, quote, scoreMessage } from './spam.ts'
import type { Store } from './store.ts'
import { friendlyError, handle } from './telegram.ts'

const NEW_MEMBER_MS = 24 * 60 * 60_000
const FIRST_MESSAGES = 3
const MAX_TRACKED = 10_000

export interface SpamWatchDeps {
  bot: Bot
  queue: DecisionQueue
  store: Store
  admins: Admins
  notifyOwner: (text: string) => Promise<void>
  /** Dev: also score the owner's own messages, so one account can test the whole flow. */
  dev?: boolean
}

/** What BAN needs, saved with the card. */
interface SpamAction {
  chatId: number
  userId: number
  who: string
  chatTitle: string
  messageIds: number[]
}

/** Flagged messages from one sender, collected on one card until it is answered. */
interface Flagged extends SpamAction {
  reasons: Set<string>
  last: string
}

export function watchSpam(deps: SpamWatchDeps): void {
  const { bot, queue, store, admins, notifyOwner } = deps
  const members = new Map<string, { joinedAt?: number; seen: number }>()
  const kept = new Set<string>() // users the owner chose to keep; not flagged again
  const flagged = new Map<string, Flagged>()

  const member = (chatId: number, userId: number) => {
    const key = `${chatId}:${userId}`
    let entry = members.get(key)
    if (!entry) {
      if (members.size >= MAX_TRACKED) members.clear()
      entry = { seen: 0 }
      members.set(key, entry)
    }
    return entry
  }

  bot.on('message:new_chat_members', ctx => {
    for (const user of ctx.message.new_chat_members) member(ctx.chat.id, user.id).joinedAt = Date.now()
  })

  bot.on('message', async ctx => {
    const msg = ctx.message
    const chat = ctx.chat
    const from = msg.from
    if (chat.type !== 'group' && chat.type !== 'supergroup') return
    if (!from || from.is_bot || msg.sender_chat || msg.is_automatic_forward) return
    const text = msg.text ?? msg.caption ?? ''
    if (!text.trim()) return

    const owner = store.owner
    if (!owner) return
    const userKey = `${chat.id}:${from.id}`
    const info = member(chat.id, from.id)
    const isNew = (info.joinedAt !== undefined && Date.now() - info.joinedAt < NEW_MEMBER_MS) || info.seen < FIRST_MESSAGES
    info.seen += 1
    if (kept.has(userKey)) return

    const adminIds = await admins.ids(chat.id)
    if (!adminIds.has(owner.id)) return // not the user's group
    const testingAsOwner = deps.dev && from.id === owner.id
    if (adminIds.has(from.id) && !testingAsOwner) return // admins are trusted

    const verdict = scoreMessage({
      text,
      hiddenLinks: countHiddenLinks(msg),
      newMember: isNew,
      forwarded: Boolean(msg.forward_origin),
    })
    if (!isSpam(verdict)) return
    console.log(`[spam] flagged ${handle(from)} in "${chat.title}": ${verdict.reasons.join(', ')} (score ${verdict.score})`)

    const key = `spam:${userKey}`
    const entry: Flagged = flagged.get(key) ?? {
      chatId: chat.id,
      userId: from.id,
      who: handle(from),
      chatTitle: chat.title ?? 'a group',
      messageIds: [],
      reasons: new Set(),
      last: '',
    }
    entry.messageIds.push(msg.message_id)
    for (const reason of verdict.reasons) entry.reasons.add(reason)
    entry.last = text
    flagged.set(key, entry)

    const count = entry.messageIds.length
    const action: SpamAction = {
      chatId: entry.chatId,
      userId: entry.userId,
      who: entry.who,
      chatTitle: entry.chatTitle,
      messageIds: [...entry.messageIds],
    }
    queue.addSaved(
      {
        kind: 'spam',
        source: entry.chatTitle,
        title: count > 1 ? `Spam from ${entry.who}? (${count} messages)` : `Spam from ${entry.who}?`,
        detail: `${quote(entry.last)} Why: ${[...entry.reasons].join(', ')}.`,
        yesLabel: 'BAN',
        noLabel: 'KEEP',
        key,
      },
      { type: 'spam', data: action },
    )
  })

  // Saved as data so a waiting spam card survives a server restart.
  queue.handle('spam', data => async choice => {
    const action = data as SpamAction
    flagged.delete(`spam:${action.chatId}:${action.userId}`)
    if (choice === 'no') {
      kept.add(`${action.chatId}:${action.userId}`)
      void notifyOwner(`👍 Kept ${action.who}'s message in ${action.chatTitle}. I won't flag them again. (from your glasses)`)
      return `Kept ${action.who}`
    }
    return ban(action)
  })

  async function ban(entry: SpamAction): Promise<string> {
    const { chatId, userId, who, chatTitle, messageIds } = entry
    let deleted = false
    try {
      await bot.api.deleteMessages(chatId, messageIds)
      deleted = true
    } catch (err) {
      console.warn('[spam] could not delete messages:', friendlyError(err))
    }
    try {
      // revoke_messages also removes anything else they posted in the group.
      await bot.api.banChatMember(chatId, userId, { revoke_messages: true })
    } catch (err) {
      const reason = friendlyError(err)
      const text = deleted ? `Deleted, but could not ban: ${reason}` : reason
      void notifyOwner(`Could not ban ${who} in ${chatTitle}: ${reason}${deleted ? ' (their flagged messages were deleted)' : ''}`)
      throw new Error(text)
    }
    void notifyOwner(`🚫 Banned ${who} in ${chatTitle} and deleted their messages (from your glasses)`)
    return `Banned ${who}`
  }
}

function countHiddenLinks(msg: Message): number {
  const entities = msg.entities ?? msg.caption_entities ?? []
  return entities.filter(entity => entity.type === 'text_link').length
}
