// The decision queue. Sources (demo data, Telegram, the approval API) add decisions
// together with the action that carries out the answer. The glasses only ever see
// the Decision; the action stays on the server.
//
// Actions come in two forms:
//  - a closure (add): lives in memory only, e.g. an API caller waiting on an HTTP response
//  - saved data (addSaved): `{ type, data }` plus a handler registered for that type; these
//    decisions are written to disk and rebuilt after a restart (see load)

import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Choice, Decision, DecisionKind } from '../../shared/protocol.ts'

/** Carries out the user's answer and returns a short line for the lens, e.g. "Approved @ahmed". */
export type Execute = (choice: Choice) => Promise<string>

/** An action stored as plain data, so it can be saved and carried out after a restart. */
export interface SavedAction {
  type: string
  data: unknown
}

/** Turns saved data back into an action. Registered once per type, e.g. "join". */
export type Handler = (data: unknown) => Execute

interface SavedItem {
  decision: Decision
  key?: string
  action: SavedAction
}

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
  private items = new Map<string, { decision: Decision; execute: Execute; key?: string; action?: SavedAction }>()
  private running = new Set<string>()
  private listeners = new Set<Listener>()
  private handlers = new Map<string, Handler>()
  private file?: string

  add(input: NewDecision, execute: Execute): Decision {
    return this.insert(input, execute)
  }

  /** Adds a decision whose action is saved to disk and survives a restart. */
  addSaved(input: NewDecision, action: SavedAction): Decision {
    const handler = this.handlers.get(action.type)
    if (!handler) throw new Error(`No handler registered for "${action.type}"`)
    return this.insert(input, handler(action.data), action)
  }

  /** Registers how to carry out saved actions of one type. */
  handle(type: string, handler: Handler): void {
    this.handlers.set(type, handler)
  }

  /**
   * Starts saving to `file` and brings back decisions saved there before. Call after every
   * handler is registered; saved decisions whose type has no handler (e.g. Telegram is off) are dropped.
   */
  load(file: string): number {
    this.file = file
    let saved: SavedItem[] = []
    try {
      saved = JSON.parse(readFileSync(file, 'utf8')) as SavedItem[]
    } catch {
      // First run or unreadable file: nothing to restore.
    }
    let restored = 0
    for (const item of saved) {
      const handler = this.handlers.get(item.action?.type)
      if (!handler || !item.decision?.id || this.items.has(item.decision.id)) continue
      this.items.set(item.decision.id, {
        decision: item.decision,
        execute: handler(item.action.data),
        key: item.key,
        action: item.action,
      })
      this.order.push(item.decision.id)
      restored += 1
    }
    this.changed()
    return restored
  }

  removeByKey(key: string): void {
    for (const [id, item] of this.items) {
      if (item.key === key && !this.running.has(id)) this.remove(id)
    }
  }

  /** Removes every waiting decision whose key starts with `prefix`, e.g. all cards from one group. */
  removeByPrefix(prefix: string): number {
    let removed = 0
    for (const [id, item] of this.items) {
      if (item.key?.startsWith(prefix) && !this.running.has(id)) {
        this.remove(id)
        removed += 1
      }
    }
    return removed
  }

  private insert(input: NewDecision, execute: Execute, action?: SavedAction): Decision {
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
    this.items.set(decision.id, { decision, execute, key: input.key, action })
    this.order.push(decision.id)
    this.changed()
    return decision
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
    this.save()
    for (const listener of this.listeners) listener()
  }

  /** Writes decisions with saved actions, in queue order. Small file, written atomically. */
  private save(): void {
    if (!this.file) return
    const saved: SavedItem[] = this.order.flatMap(id => {
      const item = this.items.get(id)
      return item?.action ? [{ decision: item.decision, key: item.key, action: item.action }] : []
    })
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      const tmp = `${this.file}.tmp`
      writeFileSync(tmp, JSON.stringify(saved, null, 2))
      renameSync(tmp, this.file)
    } catch (err) {
      console.warn('[queue] could not save:', err instanceof Error ? err.message : err)
    }
  }
}
