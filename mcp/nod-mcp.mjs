#!/usr/bin/env node
// Nod MCP server: gives any AI agent (Claude, Cursor, any MCP client) one tool,
// `ask_on_glasses`, that puts a yes/no question on your Even G2 glasses and
// returns your answer. It wraps Nod's approval API (POST /api/ask).
//
//   NOD_URL=https://your-nod-server NOD_API_KEY=... node mcp/nod-mcp.mjs
//
// Speaks MCP over stdio (newline-delimited JSON-RPC 2.0). No dependencies: Node 20+ only.
// stdout carries protocol messages only; logs go to stderr.

import { createInterface } from 'node:readline'

const NOD_URL = (process.env.NOD_URL ?? 'http://localhost:8787').replace(/\/+$/, '')
const NOD_API_KEY = process.env.NOD_API_KEY?.trim() ?? ''
const DEFAULT_SOURCE = process.env.NOD_SOURCE?.trim() || 'AI agent'
const PROGRESS_EVERY_MS = 5_000

const SUPPORTED_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05']
const SERVER_INFO = { name: 'nod', title: 'Nod', version: '0.1.0' }

const INSTRUCTIONS =
  'Nod puts a yes/no question on the user\'s Even G2 smart glasses and waits for their answer. ' +
  'Call ask_on_glasses before any action the user should approve and that is hard to undo: sending ' +
  'messages or emails, deploying, publishing, spending, deleting. Ask one short question that a yes or no ' +
  'answers, give the key facts in detail, and only go ahead on "yes". Treat "no" and "timeout" as no.'

const ASK_TOOL = {
  name: 'ask_on_glasses',
  title: 'Ask on Nod glasses',
  description:
    'Ask the user a yes/no question on their Even G2 glasses (through Nod) and wait for the answer. ' +
    'The user reads the card on the lens and answers with a tap (yes) or a swipe (no). ' +
    'Use it to get approval before an action with side effects. Returns "yes", "no" or "timeout"; ' +
    'treat "timeout" as no. Lens space is small: keep the title to one short question and the detail to the facts ' +
    'needed to decide.',
  inputSchema: {
    type: 'object',
    properties: {
      title: {
        type: 'string',
        maxLength: 120,
        description: 'The yes/no question, e.g. "Send the weekly report to 42 people?"',
      },
      detail: {
        type: 'string',
        maxLength: 400,
        description: 'Facts needed to decide, e.g. "3 pages, metrics for Nov 17-23. To: investors list."',
      },
      yes: { type: 'string', maxLength: 12, description: 'Label for yes, e.g. SEND, DEPLOY. Default YES.' },
      no: { type: 'string', maxLength: 12, description: 'Label for no, e.g. HOLD, WAIT. Default NO.' },
      source: {
        type: 'string',
        maxLength: 40,
        description: `Who is asking, shown on the card. Default "${DEFAULT_SOURCE}".`,
      },
      timeoutSec: {
        type: 'integer',
        minimum: 10,
        maximum: 300,
        description: 'How long to wait for an answer, 10-300 seconds. Default 120.',
      },
    },
    required: ['title'],
    additionalProperties: false,
  },
  annotations: { title: 'Ask on Nod glasses', readOnlyHint: true, openWorldHint: true },
}

// ---- JSON-RPC over stdio ----------------------------------------------------

function write(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`)
}

const reply = (id, result) => write({ jsonrpc: '2.0', id, result })
const fail = (id, code, message) => write({ jsonrpc: '2.0', id, error: { code, message } })
const log = (...args) => console.error('[nod-mcp]', ...args)

/** Tool calls still waiting for an answer, by request id, so a cancellation can stop them. */
const running = new Map()

async function onMessage(msg) {
  const { id, method, params } = msg
  const isRequest = id !== undefined && id !== null

  switch (method) {
    case 'initialize': {
      const asked = params?.protocolVersion
      reply(id, {
        protocolVersion: SUPPORTED_VERSIONS.includes(asked) ? asked : SUPPORTED_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
      })
      return
    }
    case 'ping':
      reply(id, {})
      return
    case 'tools/list':
      reply(id, { tools: [ASK_TOOL] })
      return
    case 'tools/call':
      await onToolCall(id, params)
      return
    case 'notifications/cancelled': {
      const call = running.get(params?.requestId)
      if (call) {
        call.cancelled = true
        call.abort.abort()
      }
      return
    }
    default:
      // Notifications we don't need (initialized, roots changes...) need no answer.
      if (isRequest) fail(id, -32601, `Method not found: ${method}`)
  }
}

async function onToolCall(id, params) {
  if (params?.name !== ASK_TOOL.name) {
    fail(id, -32602, `Unknown tool: ${params?.name}`)
    return
  }
  const args = params.arguments ?? {}
  const progressToken = params._meta?.progressToken
  const call = { abort: new AbortController(), cancelled: false }
  running.set(id, call)

  // Some clients give up on a request after ~60 s unless they hear progress.
  let ticks = 0
  const progress =
    progressToken === undefined
      ? null
      : setInterval(() => {
          ticks += 1
          write({
            jsonrpc: '2.0',
            method: 'notifications/progress',
            params: { progressToken, progress: ticks, message: 'Waiting for the answer on the glasses…' },
          })
        }, PROGRESS_EVERY_MS)

  try {
    const result = await ask(args, call.abort.signal)
    if (!call.cancelled) reply(id, result)
  } catch (err) {
    if (!call.cancelled) reply(id, toolError(err instanceof Error ? err.message : String(err)))
  } finally {
    if (progress) clearInterval(progress)
    running.delete(id)
  }
}

// ---- The tool -------------------------------------------------------------

const toolError = text => ({ content: [{ type: 'text', text }], isError: true })

/** Calls Nod's approval API and turns the answer into a tool result. */
async function ask(args, signal) {
  if (!NOD_API_KEY) {
    return toolError('Nod is not configured: set NOD_API_KEY (and NOD_URL) for the Nod MCP server.')
  }
  if (typeof args.title !== 'string' || !args.title.trim()) {
    return toolError('"title" is required: one short yes/no question.')
  }
  const body = {
    title: args.title,
    detail: args.detail,
    yes: args.yes,
    no: args.no,
    source: args.source || DEFAULT_SOURCE,
    timeoutSec: args.timeoutSec,
  }

  let res
  try {
    res = await fetch(`${NOD_URL}/api/ask`, {
      method: 'POST',
      headers: { authorization: `Bearer ${NOD_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    })
  } catch (err) {
    if (signal.aborted) throw err
    return toolError(`Could not reach Nod at ${NOD_URL}: ${err instanceof Error ? err.message : err}`)
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) return toolError(`Nod refused the question (${res.status}): ${data.error ?? 'unknown error'}`)

  const answer = data.answer
  const text =
    answer === 'yes'
      ? `The user answered YES (${data.label}). Go ahead.`
      : answer === 'no'
        ? `The user answered NO (${data.label}). Do not go ahead.`
        : 'No answer in time (timeout). Treat it as no: do not go ahead.'
  return {
    content: [{ type: 'text', text }],
    structuredContent: { answer, label: data.label ?? null, id: data.id ?? null },
  }
}

// ---- Main loop -----------------------------------------------------------

const lines = createInterface({ input: process.stdin })
lines.on('line', line => {
  if (!line.trim()) return
  let msg
  try {
    msg = JSON.parse(line)
  } catch {
    write({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
    return
  }
  onMessage(msg).catch(err => {
    log('failed:', err)
    if (msg.id !== undefined && msg.id !== null) fail(msg.id, -32603, 'Internal error')
  })
})
lines.on('close', () => {
  // The client went away: take any open questions off the lens.
  for (const call of running.values()) call.abort.abort()
  process.exit(0)
})

log(`ready, asking through ${NOD_URL}${NOD_API_KEY ? '' : ' (NOD_API_KEY is not set)'}`)
