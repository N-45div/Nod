// Telegram source. A bot (made with @BotFather) that:
//  - pairs the user's glasses: `/pair 123456`, `/unpair`
//  - turns join requests in groups the user admins into decisions on the lens
//  - reports everything it does to the user in the bot chat (nothing happens silently)
//
// The bot uses the Bot API only. It never logs in as the user, so it can't read their private chats.

import { Bot, GrammyError, type Context } from 'grammy'
import type { ChatJoinRequest, User } from 'grammy/types'
import type { Pairing } from './pairing.ts'
import type { DecisionQueue } from './queue.ts'
import type { Store } from './store.ts'

export interface TelegramDeps {
  token: string
  ownerId?: number
  /** Enables /testjoin, which sends a join request "from you" through the real pipeline. */
  dev?: boolean
  queue: DecisionQueue
  store: Store
  pairing: Pairing
  /** Called after /unpair so the server can drop connected glasses. */
  onUnpair: () => void
}

export interface TelegramSource {
  /** e.g. "@NodDecisionsBot", shown on the pairing screen. */
  botName: string
  notifyOwner(text: string): Promise<void>
}

/** "@ahmed_eth", or the person's name when they have no username. */
export function handle(user: User): string {
  if (user.username) return `@${user.username}`
  return [user.first_name, user.last_name].filter(Boolean).join(' ')
}

/** Turns Telegram API errors into one short line for the lens. */
export function friendlyError(err: unknown): string {
  const text = err instanceof GrammyError ? err.description : err instanceof Error ? err.message : String(err)
  if (/HIDE_REQUESTER_MISSING/i.test(text)) return 'Already handled in Telegram.'
  if (/USER_ALREADY_PARTICIPANT/i.test(text)) return 'Already a member.'
  if (/not enough rights|CHAT_ADMIN_REQUIRED|need administrator rights/i.test(text)) {
    return 'The bot needs admin rights with "Add members" in that group.'
  }
  if (/bot was kicked|chat not found/i.test(text)) return 'The bot is no longer in that group.'
  return text.replace(/^Bad Request:\s*/i, '').slice(0, 80)
}

/** Join request details that fit in ~3 lens lines. */
export function joinDetail(req: ChatJoinRequest): string {
  const parts: string[] = []
  const bio = req.bio?.trim()
  parts.push(bio ? `Bio: ${/[.!?]$/.test(bio) ? bio : `${bio}.`}` : 'No bio.')
  if (req.from.is_premium) parts.push('Premium account.')
  if (req.invite_link?.name) parts.push(`Applied via link "${req.invite_link.name}".`)
  else if (req.invite_link) parts.push('Applied via an invite link.')
  return parts.join(' ')
}

export async function startTelegram(deps: TelegramDeps): Promise<TelegramSource> {
  const { queue, store, pairing } = deps
  const bot = new Bot(deps.token)
  await bot.init()
  const botName = `@${bot.botInfo.username}`

  const notifyOwner = async (text: string) => {
    const owner = store.owner
    if (!owner) return
    try {
      await bot.api.sendMessage(owner.id, text, { link_preview_options: { is_disabled: true } })
    } catch (err) {
      console.warn('[telegram] could not message the owner:', friendlyError(err))
    }
  }

  // Only groups where the paired user is an admin may put decisions on their glasses.
  const adminCache = new Map<string, { ok: boolean; at: number }>()
  const ownerIsAdmin = async (chatId: number): Promise<boolean> => {
    const owner = store.owner
    if (!owner) return false
    const key = `${chatId}:${owner.id}`
    const hit = adminCache.get(key)
    if (hit && Date.now() - hit.at < 5 * 60_000) return hit.ok
    let ok = false
    try {
      const member = await bot.api.getChatMember(chatId, owner.id)
      ok = member.status === 'creator' || member.status === 'administrator'
    } catch {
      ok = false
    }
    adminCache.set(key, { ok, at: Date.now() })
    return ok
  }

  const privateOnly = async (ctx: Context) => {
    if (ctx.chat?.type === 'private') return true
    await ctx.reply(`Send me that in a private chat: ${botName}`)
    return false
  }

  bot.command('start', async ctx => {
    if (!(await privateOnly(ctx))) return
    await ctx.reply(
      [
        'Nod puts your Telegram decisions on your Even G2 glasses.',
        '',
        '1. Open Nod on your glasses. It shows a 6-digit code.',
        '2. Send it here: /pair 123456',
        '3. Add me to your group as an admin with "Add members" rights, and turn on "Approve new members".',
        '',
        'Join requests then appear on your lens: tap to approve, swipe down to decline.',
        '/unpair forgets your glasses.',
      ].join('\n'),
    )
  })

  bot.command('pair', async ctx => {
    if (!(await privateOnly(ctx)) || !ctx.from) return
    const user = ctx.from
    const owner = store.owner
    if ((deps.ownerId && user.id !== deps.ownerId) || (owner && owner.id !== user.id)) {
      await ctx.reply('This Nod server is already paired with another Telegram account.')
      return
    }
    if (!ctx.match.trim()) {
      await ctx.reply('Send the code shown on your glasses, like this: /pair 123456')
      return
    }
    const result = pairing.claim(ctx.match, user.id, handle(user))
    if (!result.ok) {
      await ctx.reply(result.reason)
      return
    }
    await ctx.reply(
      'Paired. Your glasses will show join requests from groups where you and I are both admins.\n' +
        'Everything I do from your glasses is reported here.',
    )
  })

  bot.command('unpair', async ctx => {
    if (!(await privateOnly(ctx)) || !ctx.from) return
    if (store.owner?.id !== ctx.from.id) {
      await ctx.reply('Nothing to unpair.')
      return
    }
    store.reset()
    deps.onUnpair()
    await ctx.reply('Done. Your glasses are no longer paired. Open Nod on them to pair again.')
  })

  const onJoinRequest = async (req: ChatJoinRequest) => {
    const chatTitle = req.chat.title ?? 'a group'
    console.log(`[telegram] join request from ${handle(req.from)} in "${chatTitle}"`)
    if (!(await ownerIsAdmin(req.chat.id))) {
      console.log(`[telegram] join request in "${chatTitle}" ignored: the paired user is not an admin there`)
      return
    }
    const who = handle(req.from)
    queue.add(
      {
        kind: 'join_request',
        source: chatTitle,
        title: `${who} wants to join`,
        detail: joinDetail(req),
        yesLabel: 'APPROVE',
        noLabel: 'DECLINE',
        key: `join:${req.chat.id}:${req.from.id}`,
      },
      async choice => {
        try {
          if (choice === 'yes') await bot.api.approveChatJoinRequest(req.chat.id, req.from.id)
          else await bot.api.declineChatJoinRequest(req.chat.id, req.from.id)
        } catch (err) {
          const reason = friendlyError(err)
          void notifyOwner(`Could not ${choice === 'yes' ? 'approve' : 'decline'} ${who} in ${chatTitle}: ${reason}`)
          throw new Error(reason)
        }
        const done = choice === 'yes' ? `Approved ${who}` : `Declined ${who}`
        void notifyOwner(`${choice === 'yes' ? '✅' : '❌'} ${done} in ${chatTitle} (from your glasses)`)
        return done
      },
    )
  }

  bot.on('chat_join_request', ctx => onJoinRequest(ctx.chatJoinRequest))

  // Dev only: `/testjoin` inside a group puts a join request "from you" on the lens, so the
  // whole path (admin check, card, real approve/decline call, activity log) can be tried
  // without a second Telegram account. Telegram rejects the call because you are already
  // a member, which exercises the error path.
  if (deps.dev) {
    bot.command('testjoin', async ctx => {
      const chat = ctx.chat
      if (!ctx.from || store.owner?.id !== ctx.from.id) return
      if (chat.type !== 'supergroup') {
        // Telegram turns a group into a supergroup when "Approve new members" is switched on.
        await ctx.reply('Send /testjoin inside a group with "Approve new members" on, where we are both admins.')
        return
      }
      console.log(`[telegram] /testjoin in "${chat.title}"`)
      await onJoinRequest({
        chat,
        from: ctx.from,
        user_chat_id: ctx.from.id,
        date: Math.floor(Date.now() / 1000),
        bio: 'Test request from /testjoin',
      })
    })
  }

  // Tell the user when the bot is added to a group, and whether it has the rights it needs.
  bot.on('my_chat_member', async ctx => {
    const update = ctx.myChatMember
    const title = update.chat.title ?? 'a chat'
    const now = update.new_chat_member
    const rights = now.status === 'administrator' ? ` (add members: ${now.can_invite_users ? 'yes' : 'no'})` : ''
    console.log(`[telegram] bot is now ${now.status} in "${title}"${rights}`)
    if (now.status === 'administrator') {
      const canInvite = now.can_invite_users
      void notifyOwner(
        canInvite
          ? `I'm an admin in ${title}. Join requests there will appear on your glasses.`
          : `I'm an admin in ${title}, but without "Add members" rights, so I can't approve join requests yet.`,
      )
    } else if (now.status === 'member') {
      void notifyOwner(`I was added to ${title}. Make me an admin with "Add members" rights to handle join requests.`)
    } else if (now.status === 'left' || now.status === 'kicked') {
      void notifyOwner(`I was removed from ${title}.`)
    }
  })

  bot.catch(err => console.error('[telegram] update failed:', friendlyError(err.error)))

  await bot.api.setMyCommands([
    { command: 'pair', description: 'Pair your glasses with the code they show' },
    { command: 'unpair', description: 'Forget your paired glasses' },
    { command: 'start', description: 'How Nod works' },
  ])

  void bot.start({
    allowed_updates: ['message', 'chat_join_request', 'my_chat_member'],
    onStart: info => console.log(`[telegram] bot @${info.username} is listening`),
  })

  return { botName, notifyOwner }
}
