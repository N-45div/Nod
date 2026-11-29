// Where the app runs: inside the Even Realities App (real glasses or the official
// simulator), or in a plain browser tab as a preview (`?preview`). The app logic in
// main.ts only talks to this interface, so both behave the same.

import {
  OsEventTypeList,
  waitForEvenAppBridge,
  type EvenAppBridge,
  type EvenHubEvent,
} from '@evenrealities/even_hub_sdk'
import { Lens } from './lens'
import type { Screen } from './screens'

export interface Host {
  readonly kind: 'even' | 'preview'
  create(first: Screen): Promise<boolean>
  show(screen: Screen): void
  onEvent(handler: (event: EvenHubEvent) => void): void
  getItem(key: string): Promise<string>
  setItem(key: string, value: string): Promise<void>
  exit(): void
}

export function isPreview(): boolean {
  const params = new URLSearchParams(location.search)
  return params.has('preview') || params.has('demo')
}

export async function createHost(): Promise<Host> {
  return isPreview() ? new PreviewHost() : new EvenHost(await waitForEvenAppBridge())
}

class EvenHost implements Host {
  readonly kind = 'even' as const
  private readonly lens: Lens

  constructor(private readonly bridge: EvenAppBridge) {
    this.lens = new Lens(bridge)
  }

  create(first: Screen) {
    return this.lens.create(first)
  }

  show(screen: Screen) {
    this.lens.show(screen)
  }

  onEvent(handler: (event: EvenHubEvent) => void) {
    this.bridge.onEvenHubEvent(handler)
  }

  async getItem(key: string) {
    return (await this.bridge.getLocalStorage(key).catch(() => '')) ?? ''
  }

  async setItem(key: string, value: string) {
    await this.bridge.setLocalStorage(key, value)
  }

  exit() {
    void this.bridge.shutDownPageContainer(1)
  }
}

// Same geometry as lens.ts, drawn with DOM elements for a quick look in any browser.
// It is an approximation (font metrics differ slightly); the official simulator or
// real glasses remain the reference.
class PreviewHost implements Host {
  readonly kind = 'preview' as const
  private parts: Record<keyof Screen, HTMLElement> | null = null
  private handler: ((event: EvenHubEvent) => void) | null = null

  async create(first: Screen) {
    const root = document.createElement('section')
    root.className = 'preview'
    root.innerHTML = `
      <div class="lens" aria-label="Glasses display preview">
        <pre class="part header" style="top:0;height:40px;color:#3f9f5f"></pre>
        <pre class="part body" style="top:40px;height:196px"></pre>
        <pre class="part footer" style="top:240px;height:48px;color:#5fcf7f"></pre>
      </div>
      <div class="keys">
        <button data-act="click">Tap <kbd>Enter</kbd></button>
        <button data-act="down">Swipe down <kbd>↓</kbd></button>
        <button data-act="up">Swipe up <kbd>↑</kbd></button>
        <button data-act="long">Long press <kbd>L</kbd></button>
        <button data-act="double">Double tap <kbd>Esc</kbd></button>
      </div>`
    document.querySelector('main')?.prepend(root)
    // ?embed: only the lens and its buttons, for the landing page's iframe.
    if (new URLSearchParams(location.search).has('embed')) document.body.classList.add('embed')
    this.parts = {
      header: root.querySelector('.header')!,
      body: root.querySelector('.body')!,
      footer: root.querySelector('.footer')!,
    }
    root.querySelectorAll<HTMLButtonElement>('button').forEach(button =>
      button.addEventListener('click', () => this.fire(button.dataset.act ?? '')),
    )
    window.addEventListener('keydown', ev => {
      const act = { Enter: 'click', ' ': 'click', ArrowDown: 'down', ArrowUp: 'up', l: 'long', Escape: 'double' }[ev.key]
      if (act) {
        ev.preventDefault()
        this.fire(act)
      }
    })
    // Fit the 576 px lens into narrow screens (phones, the landing page's iframe).
    const lens = root.querySelector<HTMLElement>('.lens')!
    const fit = () => {
      lens.style.zoom = String(Math.min(1, root.clientWidth / 576))
    }
    fit()
    window.addEventListener('resize', fit)
    this.show(first)
    return true
  }

  show(screen: Screen) {
    if (!this.parts) return
    for (const key of Object.keys(this.parts) as (keyof Screen)[]) {
      const el = this.parts[key]
      const text = screen[key]
      if (el.dataset.text === text) continue
      el.dataset.text = text
      // Header and footer are "left <spaces> right", padded for the glasses font. Browser fonts are
      // wider, so lay the two halves out with flexbox instead of trusting the spaces.
      const split = key === 'body' ? null : /^(.*?\S)\s{2,}(\S.*)$/.exec(text)
      if (split) {
        const left = document.createElement('span')
        const right = document.createElement('span')
        left.textContent = split[1]
        right.textContent = split[2]
        el.replaceChildren(left, right)
      } else {
        el.textContent = text
      }
    }
  }

  onEvent(handler: (event: EvenHubEvent) => void) {
    this.handler = handler
  }

  async getItem(key: string) {
    try {
      return localStorage.getItem(key) ?? ''
    } catch {
      return ''
    }
  }

  async setItem(key: string, value: string) {
    try {
      localStorage.setItem(key, value)
    } catch {
      // Storage can be unavailable in private windows; the token is then per session.
    }
  }

  exit() {
    this.show({ header: 'NOD', body: '\n(The app would exit here.)', footer: '' })
  }

  // Mirrors how the SDK delivers input: taps on sysEvent, swipes on the capturing text container.
  private fire(act: string) {
    const sys = (eventType: OsEventTypeList) => ({ sysEvent: { eventType } }) as EvenHubEvent
    const text = (eventType: OsEventTypeList) => ({ textEvent: { containerID: 2, containerName: 'body', eventType } }) as EvenHubEvent
    const event = {
      click: sys(OsEventTypeList.CLICK_EVENT),
      double: sys(OsEventTypeList.DOUBLE_CLICK_EVENT),
      long: sys(OsEventTypeList.LONG_PRESS_EVENT),
      down: text(OsEventTypeList.SCROLL_BOTTOM_EVENT),
      up: text(OsEventTypeList.SCROLL_TOP_EVENT),
    }[act]
    if (event) this.handler?.(event)
  }
}
