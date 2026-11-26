// Who administers a group, cached for a few minutes so busy groups don't hit Telegram on every message.

import type { Api } from 'grammy'

const TTL_MS = 5 * 60_000

export class Admins {
  private cache = new Map<number, { ids: Set<number>; at: number }>()

  constructor(private api: Api) {}

  async ids(chatId: number): Promise<Set<number>> {
    const hit = this.cache.get(chatId)
    if (hit && Date.now() - hit.at < TTL_MS) return hit.ids
    let ids = new Set<number>()
    try {
      const admins = await this.api.getChatAdministrators(chatId)
      ids = new Set(admins.map(member => member.user.id))
    } catch {
      // Not in the chat any more, or no rights to look: treat as "nobody we know".
    }
    this.cache.set(chatId, { ids, at: Date.now() })
    return ids
  }

  async has(chatId: number, userId: number): Promise<boolean> {
    return (await this.ids(chatId)).has(userId)
  }

  /** Call when admin rights change, e.g. the bot was promoted. */
  forget(chatId: number): void {
    this.cache.delete(chatId)
  }
}
