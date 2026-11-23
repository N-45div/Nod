// The decision queue. Sources (demo data today, Telegram tomorrow) add decisions
// together with the action that carries out the answer. The glasses only ever see
// the Decision; the action stays on the server.

import { randomUUID } from 'node:crypto'
import type { Choice, Decision, DecisionKind } from '../../shared/protocol.ts'

/** Carries out the user's answer and returns a short line for the lens, e.g. "Approved @ahmed". */
export type Execute = (choice: Choice) => Promise<string>

export interface NewDecision {
  kind: DecisionKind
  source: string
  title: string
  detail: string
  yesLabel: string
  noLabel: string
  /** Lets a source replace or remove a decision later (e.g. a join request withdrawn). */
  key?: string
}

export interface Outcome {
  id: string
  ok: boolean
  text: string
}

type Listener = () => void

export class DecisionQueue {
  private order: string[] = []
  private items = new Map<string, { decision: Decision; execute: Execute; key?: string }>()
  private running = new Set<string>()
  private listeners = new Set<Listener>()

  add(input: NewDecision, execute: Execute): Decision {
    if (input.key) this.removeByKey(input.key)
    const decision: Decision = {
      id: randomUUID(),
      kind: input.kind,
      source: input.source,
      title: input.title,
      detail: input.detail,
      yesLabel: input.yesLabel,
      noLabel: input.noLabel,
      createdAt: Date.now(),
    }
    this.items.set(decision.id, { decision, execute, key: input.key })
    this.order.push(decision.id)
    this.changed()
    return decision
  }

  removeByKey(key: string): void {
    for (const [id, item] of this.items) {
      if (item.key === key && !this.running.has(id)) this.remove(id)
    }
  }

  list(): Decision[] {
    return this.order.flatMap(id => {
      const item = this.items.get(id)
      return item && !this.running.has(id) ? [item.decision] : []
    })
  }

  /** Moves a decision to the back of the queue ("later"). */
  skip(id: string): void {
    if (!this.items.has(id)) return
    this.order = [...this.order.filter(x => x !== id), id]
    this.changed()
  }

  /** Carries out an answer exactly once, even if the glasses send it twice. */
  async decide(id: string, choice: Choice): Promise<Outcome> {
    const item = this.items.get(id)
    if (!item) return { id, ok: false, text: 'Already handled.' }
    if (this.running.has(id)) return { id, ok: false, text: 'Already in progress.' }
    this.running.add(id)
    this.changed()
    try {
      const text = await item.execute(choice)
      return { id, ok: true, text }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      console.error(`[queue] action failed for ${id}:`, message)
      return { id, ok: false, text: `Failed: ${message}` }
    } finally {
      this.running.delete(id)
      this.remove(id)
    }
  }

  onChange(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private remove(id: string): void {
    if (!this.items.delete(id)) return
    this.order = this.order.filter(x => x !== id)
    this.changed()
  }

  private changed(): void {
    for (const listener of this.listeners) listener()
  }
}
