// One-time pairing codes. The glasses show a 6-digit code; the user sends `/pair <code>`
// to the bot from their own Telegram account, which proves who is wearing the glasses.

import { randomInt } from 'node:crypto'

const CODE_TTL_MS = 10 * 60_000
const MAX_FAILURES = 5 // per Telegram user, per window
const FAILURE_WINDOW_MS = 10 * 60_000

type OnClaim = (claim: { telegramId: number; name: string }) => void

export class Pairing {
  private codes = new Map<string, { onClaim: OnClaim; expires: number }>()
  private failures = new Map<number, { count: number; since: number }>()

  /** Issues a new code for one waiting glasses connection. */
  issue(onClaim: OnClaim): { code: string; cancel: () => void } {
    this.sweep()
    let code: string
    do code = String(randomInt(0, 1_000_000)).padStart(6, '0')
    while (this.codes.has(code))
    this.codes.set(code, { onClaim, expires: Date.now() + CODE_TTL_MS })
    return { code, cancel: () => this.codes.delete(code) }
  }

  /** Redeems a code sent to the bot. Returns a reason when it fails. */
  claim(input: string, telegramId: number, name: string): { ok: true } | { ok: false; reason: string } {
    this.sweep()
    const f = this.failures.get(telegramId)
    if (f && f.count >= MAX_FAILURES && Date.now() - f.since < FAILURE_WINDOW_MS) {
      return { ok: false, reason: 'Too many wrong codes. Try again in 10 minutes.' }
    }
    const code = input.replace(/\D/g, '')
    const entry = this.codes.get(code)
    if (!entry) {
      const next = f && Date.now() - f.since < FAILURE_WINDOW_MS ? { ...f, count: f.count + 1 } : { count: 1, since: Date.now() }
      this.failures.set(telegramId, next)
      return { ok: false, reason: 'That code is wrong or expired. Check the code on your glasses.' }
    }
    this.codes.delete(code)
    this.failures.delete(telegramId)
    entry.onClaim({ telegramId, name })
    return { ok: true }
  }

  private sweep(): void {
    const now = Date.now()
    for (const [code, entry] of this.codes) if (entry.expires < now) this.codes.delete(code)
  }
}
