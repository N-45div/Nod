// Messages exchanged between the Nod server and the glasses app over one WebSocket.
// Keep this file dependency-free: both the Vite app and the Node server import it.

export type DecisionKind =
  | 'join_request' // someone asked to join a group you admin
  | 'spam' // a message in your group that looks like spam or a scam
  | 'approval' // a bot or AI agent asking for your OK through the Nod API
  | 'question' // a yes/no question addressed to you

export type Choice = 'yes' | 'no'

export interface Decision {
  id: string
  kind: DecisionKind
  /** Where it came from, e.g. the group title or the bot name. */
  source: string
  /** One short line: who or what needs a decision. */
  title: string
  /** Up to ~3 lines of context. */
  detail: string
  /** Button labels, e.g. APPROVE / DECLINE, BAN / KEEP, YES / NO. */
  yesLabel: string
  noLabel: string
  createdAt: number
}

export type ClientMessage =
  | { t: 'hello'; token?: string }
  | { t: 'decide'; id: string; choice: Choice }
  | { t: 'skip'; id: string }

export type ServerMessage =
  | { t: 'pair'; code: string; bot: string }
  | { t: 'paired'; token: string; owner: string }
  | { t: 'queue'; items: Decision[] }
  | { t: 'result'; id: string; ok: boolean; text: string }
  | { t: 'error'; text: string }
