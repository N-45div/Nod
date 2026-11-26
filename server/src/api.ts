// Nod Approval API: lets any bot, script or AI agent ask you a yes/no question on your glasses.
//
//   POST /api/ask
//   Authorization: Bearer <NOD_API_KEY>
//   { "title": "Send the weekly report to 42 people?", "detail": "...", "source": "Report Agent",
//     "yes": "SEND", "no": "HOLD", "timeoutSec": 120 }
//
// The response waits until you answer: { "id": "...", "answer": "yes" | "no" | "timeout", "label": "SEND" }
// If the caller gives up (closes the connection), the card disappears from the lens.

import { randomUUID, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Choice } from '../../shared/protocol.ts'
import type { DecisionQueue } from './queue.ts'

export const LIMITS = {
  title: 120,
  detail: 400,
  source: 40,
  label: 12,
  timeoutSec: { min: 10, max: 300, default: 120 },
  bodyBytes: 16 * 1024,
  /** Open questions at once, so a runaway agent can't flood the lens. */
  pending: 20,
}

export interface Ask {
  title: string
  detail: string
  source: string
  yes: string
  no: string
  timeoutSec: number
}

export type Parsed = { ok: true; ask: Ask } | { ok: false; error: string }

const clean = (value: unknown) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : undefined)

export function parseAsk(body: unknown): Parsed {
  if (!body || typeof body !== 'object') return { ok: false, error: 'Send a JSON object.' }
  const input = body as Record<string, unknown>
  const title = clean(input.title)
  if (!title) return { ok: false, error: '"title" is required: the yes/no question, e.g. "Send the report?".' }
  if (title.length > LIMITS.title) return { ok: false, error: `"title" must be at most ${LIMITS.title} characters.` }

  const detail = clean(input.detail) ?? ''
  if (detail.length > LIMITS.detail) return { ok: false, error: `"detail" must be at most ${LIMITS.detail} characters.` }
  const source = clean(input.source) || 'API'
  if (source.length > LIMITS.source) return { ok: false, error: `"source" must be at most ${LIMITS.source} characters.` }

  const label = (value: unknown, fallback: string, name: string): string | Parsed => {
    const text = (clean(value) || fallback).toUpperCase()
    return text.length > LIMITS.label ? { ok: false, error: `"${name}" must be at most ${LIMITS.label} characters.` } : text
  }
  const yes = label(input.yes, 'YES', 'yes')
  if (typeof yes !== 'string') return yes
  const no = label(input.no, 'NO', 'no')
  if (typeof no !== 'string') return no

  const { min, max, default: fallback } = LIMITS.timeoutSec
  const requested = input.timeoutSec === undefined ? fallback : Number(input.timeoutSec)
  if (!Number.isFinite(requested)) return { ok: false, error: '"timeoutSec" must be a number.' }
  const timeoutSec = Math.min(max, Math.max(min, Math.round(requested)))

  return { ok: true, ask: { title, detail, source, yes, no, timeoutSec } }
}

export interface ApiDeps {
  queue: DecisionQueue
  /** NOD_API_KEY. Without it the API is switched off. */
  apiKey?: string
  /** False while no glasses are paired, so nobody could answer. */
  canAsk: () => boolean
  /** Activity log, e.g. a Telegram message to the owner. */
  log?: (text: string) => void
}

export type AskAnswer = { id: string; answer: Choice | 'timeout'; label?: string }

/** Returns true when it handled the request. */
export function createApi(deps: ApiDeps) {
  let pending = 0

  return async function handleApi(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const path = (req.url ?? '').split('?')[0]
    if (path !== '/api/ask') return false

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      })
      res.end()
      return true
    }
    if (req.method !== 'POST') return reply(res, 405, { error: 'Use POST.' })
    if (!deps.apiKey) return reply(res, 503, { error: 'The approval API is off. Set NOD_API_KEY on the server.' })
    if (!authorized(req.headers.authorization, deps.apiKey)) {
      return reply(res, 401, { error: 'Missing or wrong API key. Send "Authorization: Bearer <NOD_API_KEY>".' })
    }
    if (!deps.canAsk()) return reply(res, 409, { error: 'No glasses are paired yet, so nobody could answer.' })
    if (pending >= LIMITS.pending) return reply(res, 429, { error: 'Too many open questions. Wait for answers first.' })

    let body: unknown
    try {
      body = JSON.parse(await readBody(req, LIMITS.bodyBytes))
    } catch (err) {
      return reply(res, 400, { error: err instanceof BodyTooLarge ? 'Body is too large.' : 'Body must be JSON.' })
    }
    const parsed = parseAsk(body)
    if (!parsed.ok) return reply(res, 400, { error: parsed.error })
    const { ask } = parsed

    pending += 1
    const key = `api:${randomUUID()}`
    let settle: (answer: AskAnswer) => void = () => {}
    const answered = new Promise<AskAnswer>(resolve => (settle = resolve))

    const decision = deps.queue.add(
      {
        kind: 'approval',
        source: ask.source,
        title: ask.title,
        detail: ask.detail,
        yesLabel: ask.yes,
        noLabel: ask.no,
        key,
      },
      async choice => {
        const label = choice === 'yes' ? ask.yes : ask.no
        settle({ id: decision.id, answer: choice, label })
        deps.log?.(`🤖 ${ask.source} asked "${ask.title}". You answered ${label} (from your glasses)`)
        return `${ask.source}: ${label}`
      },
    )
    console.log(`[api] ${ask.source} asked "${ask.title}"`)

    const timer = setTimeout(() => {
      deps.queue.removeByKey(key)
      settle({ id: decision.id, answer: 'timeout' })
    }, ask.timeoutSec * 1000)
    // The caller gave up: take the card off the lens.
    res.on('close', () => {
      if (!res.writableFinished) {
        deps.queue.removeByKey(key)
        settle({ id: decision.id, answer: 'timeout' })
      }
    })

    const result = await answered
    clearTimeout(timer)
    pending -= 1
    if (!res.destroyed) reply(res, 200, result)
    return true
  }
}

function authorized(header: string | undefined, apiKey: string): boolean {
  const given = Buffer.from(header?.replace(/^Bearer\s+/i, '') ?? '')
  const expected = Buffer.from(apiKey)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

class BodyTooLarge extends Error {}

function readBody(req: IncomingMessage, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > limit) {
        reject(new BodyTooLarge())
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function reply(res: ServerResponse, status: number, body: unknown): true {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(body))
  return true
}
