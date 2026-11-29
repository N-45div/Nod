// Nod: your Telegram decision inbox on Even G2.
// One card at a time. Tap = yes, swipe down = no, swipe up = later.
// Every answer waits for a 3-second countdown that a tap cancels.

import { OsEventTypeList, type EvenHubEvent } from '@evenrealities/even_hub_sdk'
import type { Choice, Decision, ServerMessage } from '../../shared/protocol'
import { createHost } from './host'
import { Link, defaultServerUrl, type LinkHandlers } from './link'
import { DemoLink, isDemo } from './demo-link'
import {
  cardScreen,
  countdownScreen,
  doneScreen,
  glyphScreen,
  idleScreen,
  offlineScreen,
  pairScreen,
  type Recent,
  type Screen,
} from './screens'

const TOKEN_KEY = 'nod.token'
const COUNTDOWN_TICKS = 6 // 6 x 500 ms = 3 s
const TICK_MS = 500
const FLASH_MS = 1400

interface Pending {
  id: string
  choice: Choice
  ticksLeft: number
  timer: ReturnType<typeof setInterval>
}

const state = {
  online: false,
  offlineDetail: '',
  pair: null as { code: string; bot: string } | null,
  owner: '',
  queue: [] as Decision[],
  pending: null as Pending | null,
  awaiting: new Set<string>(), // ids sent to the server, waiting for a result
  flash: null as { text: string; ok: boolean; until: number } | null,
  expanded: false,
  frame: 0,
  recent: [] as Recent[], // newest first, shown on the idle screen
}

const companion = document.getElementById('app')

// Dev aid: open the app with ?glyphs to check which symbols the glasses font can draw.
const GLYPH_TEST = new URLSearchParams(location.search).has('glyphs')

function screenFor(): Screen {
  if (GLYPH_TEST) return glyphScreen()
  if (!state.online) return offlineScreen(state.frame, state.offlineDetail)
  if (state.pair) return pairScreen(state.pair.code, state.pair.bot)
  const visible = state.queue.filter(d => !state.awaiting.has(d.id))
  if (state.flash && Date.now() < state.flash.until) return doneScreen(state.flash.text, state.flash.ok, visible.length)
  const top = visible[0]
  if (!top) return idleScreen(state.frame, state.owner, state.recent)
  if (state.pending && state.pending.id === top.id) {
    return countdownScreen(top, visible.length, state.pending.choice, state.pending.ticksLeft, COUNTDOWN_TICKS)
  }
  return cardScreen(top, visible.length, state.expanded)
}

let ready = false

function render(): void {
  const screen = screenFor()
  if (ready) host.show(screen)
  if (companion) {
    companion.textContent = [screen.header, '', screen.body, '', screen.footer].join('\n')
  }
}

function topDecision(): Decision | undefined {
  return state.queue.find(d => !state.awaiting.has(d.id))
}

function cancelPending(): void {
  if (!state.pending) return
  clearInterval(state.pending.timer)
  state.pending = null
}

function startCountdown(choice: Choice): void {
  const top = topDecision()
  if (!top || state.pending) return
  state.expanded = false
  const pending: Pending = {
    id: top.id,
    choice,
    ticksLeft: COUNTDOWN_TICKS,
    timer: setInterval(() => {
      pending.ticksLeft -= 1
      if (pending.ticksLeft <= 0) {
        cancelPending()
        commit(pending.id, pending.choice)
      }
      render()
    }, TICK_MS),
  }
  state.pending = pending
  render()
}

function commit(id: string, choice: Choice): void {
  if (!link.send({ t: 'decide', id, choice })) {
    state.flash = { text: 'Offline. Nothing was sent.', ok: false, until: Date.now() + FLASH_MS }
    setTimeout(render, FLASH_MS + 20)
    return
  }
  state.awaiting.add(id)
  state.flash = { text: 'Sending…', ok: true, until: Date.now() + 10_000 }
}

function skip(): void {
  const top = topDecision()
  if (!top || state.pending) return
  state.queue = [...state.queue.filter(d => d.id !== top.id), top]
  state.expanded = false
  link.send({ t: 'skip', id: top.id })
  render()
}

function onServer(msg: ServerMessage): void {
  switch (msg.t) {
    case 'pair':
      // Not paired (first run, or unpaired from Telegram): forget anything shown before.
      cancelPending()
      state.pair = { code: msg.code, bot: msg.bot }
      state.queue = []
      state.awaiting.clear()
      state.owner = ''
      state.recent = []
      break
    case 'paired':
      state.pair = null
      state.owner = msg.owner
      link.setToken(msg.token)
      void host.setItem(TOKEN_KEY, msg.token)
      break
    case 'queue': {
      state.queue = msg.items
      const ids = new Set(msg.items.map(d => d.id))
      // A decision taken elsewhere (another admin, the phone) disappears mid-countdown.
      if (state.pending && !ids.has(state.pending.id)) cancelPending()
      break
    }
    case 'result':
      state.awaiting.delete(msg.id)
      state.queue = state.queue.filter(d => d.id !== msg.id)
      state.flash = { text: msg.text, ok: msg.ok, until: Date.now() + FLASH_MS }
      state.recent = [{ text: msg.text, ok: msg.ok, at: Date.now() }, ...state.recent].slice(0, 3)
      setTimeout(render, FLASH_MS + 20)
      break
    case 'error':
      state.flash = { text: msg.text, ok: false, until: Date.now() + FLASH_MS }
      setTimeout(render, FLASH_MS + 20)
      break
  }
  render()
}

/** Reads the event type out of one envelope. CLICK_EVENT is 0 and protobuf omits zero values. */
function eventTypeOf(envelope?: { eventType?: OsEventTypeList }): OsEventTypeList | null {
  if (!envelope) return null
  return envelope.eventType ?? OsEventTypeList.CLICK_EVENT
}

function onInput(event: EvenHubEvent): void {
  const sys = eventTypeOf(event.sysEvent)
  const text = eventTypeOf(event.textEvent)
  const is = (type: OsEventTypeList) => sys === type || text === type

  // Double tap always exits (the OS shows its confirm dialog).
  if (is(OsEventTypeList.DOUBLE_CLICK_EVENT)) {
    host.exit()
    return
  }
  if (sys === OsEventTypeList.FOREGROUND_ENTER_EVENT) {
    link.nudge()
    return
  }
  if (sys === OsEventTypeList.SYSTEM_EXIT_EVENT || sys === OsEventTypeList.ABNORMAL_EXIT_EVENT) {
    cancelPending()
    return
  }
  if (sys === OsEventTypeList.FOREGROUND_EXIT_EVENT || sys === OsEventTypeList.IMU_DATA_REPORT) return

  if (is(OsEventTypeList.CLICK_EVENT)) {
    if (state.pending) cancelPending() // tap during the countdown = cancel
    else startCountdown('yes')
  } else if (is(OsEventTypeList.SCROLL_BOTTOM_EVENT)) {
    if (!state.pending) startCountdown('no')
  } else if (is(OsEventTypeList.SCROLL_TOP_EVENT)) {
    skip()
  } else if (is(OsEventTypeList.LONG_PRESS_EVENT)) {
    if (!state.pending) state.expanded = !state.expanded
  } else {
    return
  }
  render()
}

const host = await createHost()
const savedToken = (await host.getItem(TOKEN_KEY)) || undefined

const handlers: LinkHandlers = {
  onMessage: onServer,
  onStatus(online, detail) {
    state.online = online
    state.offlineDetail = detail
    if (!online) {
      cancelPending()
      state.awaiting.clear()
    }
    render()
  },
}
// ?demo runs entirely in the browser (the landing page); otherwise talk to the Nod server.
const link = isDemo() ? new DemoLink(handlers) : new Link(defaultServerUrl(), handlers, savedToken)

ready = await host.create(screenFor())
host.onEvent(onInput)
link.start()

// Gentle animation for the idle and offline spinners; cheap because only changed text is sent.
setInterval(() => {
  const flashing = state.flash !== null && Date.now() < state.flash.until
  const animated = !state.online || (!state.pair && !topDecision() && !flashing)
  state.frame += 1
  if (animated) render()
}, 1000)
