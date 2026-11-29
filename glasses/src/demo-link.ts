// In-browser demo (`?demo`): stands in for the server so anyone can try Nod from a web page,
// with no server, no Telegram and no glasses. Same cards and result lines as server/src/demo.ts,
// plus an AI agent asking through the MCP server. Nothing leaves the browser.

import type { ClientMessage, Decision, DecisionKind, ServerMessage } from '../../shared/protocol'
import type { LinkHandlers } from './link'

interface Sample {
  kind: DecisionKind
  source: string
  title: string
  detail: string
  yesLabel: string
  noLabel: string
  yesText: string
  noText: string
}

const SAMPLES: Sample[] = [
  {
    kind: 'join_request',
    source: 'TON Builders',
    title: '@ahmed_eth wants to join',
    detail: 'Bio: Building payments on TON since 2023. Premium account. Applied via link "Website".',
    yesLabel: 'APPROVE',
    noLabel: 'DECLINE',
    yesText: 'Approved @ahmed_eth',
    noText: 'Declined @ahmed_eth',
  },
  {
    kind: 'spam',
    source: 'TON Builders',
    title: 'Spam from @crypto_gains_99?',
    detail: '"Guaranteed profit 300% weekly, DM me for the investment plan" Why: money bait, asks to DM, new member.',
    yesLabel: 'BAN',
    noLabel: 'KEEP',
    yesText: 'Banned @crypto_gains_99',
    noText: 'Kept @crypto_gains_99',
  },
  {
    kind: 'approval',
    source: 'Claude',
    title: 'Merge PR #42 into main?',
    detail: 'Adds the MCP server. 29 tests pass. Asked through the Nod MCP tool ask_on_glasses.',
    yesLabel: 'MERGE',
    noLabel: 'WAIT',
    yesText: 'Claude: MERGE',
    noText: 'Claude: WAIT',
  },
  {
    kind: 'approval',
    source: 'Report Agent',
    title: 'Send the weekly report to 42 people?',
    detail: 'Draft is ready. Recipients: the investors list. Scheduled for 09:00.',
    yesLabel: 'SEND',
    noLabel: 'HOLD',
    yesText: 'Report Agent: SEND',
    noText: 'Report Agent: HOLD',
  },
  {
    kind: 'join_request',
    source: 'Daos Hub Events',
    title: '@sara_builds wants to join',
    detail: 'Bio: Product designer, Dubai. Premium account. Applied via an invite link.',
    yesLabel: 'APPROVE',
    noLabel: 'DECLINE',
    yesText: 'Approved @sara_builds',
    noText: 'Declined @sara_builds',
  },
]

const NEW_CARD_MS = 8000

export function isDemo(): boolean {
  return new URLSearchParams(location.search).has('demo')
}

/** Same surface as Link, answered locally. */
export class DemoLink {
  private queue: (Decision & { yesText: string; noText: string })[] = []
  private next = 0
  private timer: ReturnType<typeof setInterval> | null = null

  constructor(private readonly handlers: LinkHandlers) {}

  start(): void {
    this.handlers.onStatus(true, '')
    this.emit({ t: 'paired', token: 'demo', owner: 'browser demo' })
    for (let i = 0; i < 3; i++) this.add()
    this.emitQueue()
    this.timer = setInterval(() => {
      if (this.queue.length < 3) {
        this.add()
        this.emitQueue()
      }
    }, NEW_CARD_MS)
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
  }

  setToken(): void {}

  nudge(): void {}

  send(msg: ClientMessage): boolean {
    if (msg.t === 'skip') {
      const item = this.queue.find(d => d.id === msg.id)
      if (item) this.queue = [...this.queue.filter(d => d !== item), item]
      this.emitQueue()
    } else if (msg.t === 'decide') {
      const item = this.queue.find(d => d.id === msg.id)
      setTimeout(() => {
        this.queue = this.queue.filter(d => d.id !== msg.id)
        this.emitQueue()
        this.emit(
          item
            ? { t: 'result', id: msg.id, ok: true, text: msg.choice === 'yes' ? item.yesText : item.noText }
            : { t: 'result', id: msg.id, ok: false, text: 'Already handled.' },
        )
      }, 400) // the feel of a real Telegram call
    }
    return true
  }

  private add(): void {
    const sample = SAMPLES[this.next % SAMPLES.length]
    this.next += 1
    this.queue.push({ ...sample, id: `demo-${this.next}`, createdAt: Date.now() })
  }

  private emitQueue(): void {
    const items: Decision[] = this.queue.map(({ yesText: _y, noText: _n, ...decision }) => decision)
    this.emit({ t: 'queue', items })
  }

  private emit(msg: ServerMessage): void {
    // Async like a socket, so main.ts handles messages the same way.
    queueMicrotask(() => this.handlers.onMessage(msg))
  }
}
