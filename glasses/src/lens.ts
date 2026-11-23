// Owns the three text containers on the glasses and pushes only what changed.
// Writes are serialized and coalesced: if several renders arrive while one is
// in flight, only the latest screen is sent.

import {
  CreateStartUpPageContainer,
  RebuildPageContainer,
  TextContainerProperty,
  TextContainerUpgrade,
  type EvenAppBridge,
} from '@evenrealities/even_hub_sdk'
import type { Screen } from './screens'

type Part = keyof Screen

const PARTS: Record<Part, { id: number; name: string }> = {
  header: { id: 1, name: 'header' },
  body: { id: 2, name: 'body' },
  footer: { id: 3, name: 'footer' },
}

export class Lens {
  private shown: Screen = { header: '', body: '', footer: '' }
  private wanted: Screen | null = null
  private flushing = false

  constructor(private readonly bridge: EvenAppBridge) {}

  async create(first: Screen): Promise<boolean> {
    const common = { borderWidth: 0, borderColor: 5, paddingLength: 6 }
    const header = new TextContainerProperty({
      ...common,
      xPosition: 0,
      yPosition: 0,
      width: 576,
      height: 40,
      containerID: PARTS.header.id,
      containerName: PARTS.header.name,
      content: first.header,
      textColor: 2,
      isEventCapture: 0,
    })
    // The body captures input, so taps and swipes are routed to it.
    const body = new TextContainerProperty({
      ...common,
      xPosition: 0,
      yPosition: 40,
      width: 576,
      height: 196,
      containerID: PARTS.body.id,
      containerName: PARTS.body.name,
      content: first.body,
      isEventCapture: 1,
    })
    const footer = new TextContainerProperty({
      ...common,
      xPosition: 0,
      yPosition: 240,
      width: 576,
      height: 48,
      containerID: PARTS.footer.id,
      containerName: PARTS.footer.name,
      content: first.footer,
      textColor: 3,
      isEventCapture: 0,
    })
    const textObject = [header, body, footer]
    const result = await this.bridge.createStartUpPageContainer(
      new CreateStartUpPageContainer({ containerTotalNum: 3, textObject }),
    )
    if (result !== 0) {
      // The start-up page can only be created once per launch. After a WebView reload
      // (or a Vite hot reload in development) the page already exists, so rebuild it.
      console.warn('[nod] createStartUpPageContainer returned', result, '- rebuilding the page instead')
      const rebuilt = await this.bridge.rebuildPageContainer(
        new RebuildPageContainer({ containerTotalNum: 3, textObject }),
      )
      if (!rebuilt) {
        console.error('[nod] rebuildPageContainer failed')
        return false
      }
    }
    this.shown = { ...first }
    return true
  }

  show(screen: Screen): void {
    this.wanted = screen
    if (!this.flushing) void this.flush()
  }

  private async flush(): Promise<void> {
    this.flushing = true
    try {
      while (this.wanted) {
        const target = this.wanted
        this.wanted = null
        for (const part of Object.keys(PARTS) as Part[]) {
          if (target[part] === this.shown[part]) continue
          const { id, name } = PARTS[part]
          const ok = await this.bridge.textContainerUpgrade(
            new TextContainerUpgrade({ containerID: id, containerName: name, content: target[part] || ' ' }),
          )
          if (ok) this.shown[part] = target[part]
          else console.warn('[nod] textContainerUpgrade failed for', name)
        }
      }
    } finally {
      this.flushing = false
    }
  }
}
