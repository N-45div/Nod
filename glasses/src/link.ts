// WebSocket link to the Nod server, with automatic reconnect.
// The WebView is suspended when the app is backgrounded, so the socket can
// drop at any time; the server re-sends the full queue on every connect.

import type { ClientMessage, ServerMessage } from '../../shared/protocol'

export interface LinkHandlers {
  onMessage(msg: ServerMessage): void
  onStatus(online: boolean, detail: string): void
}

/** Dev default: Vite proxies /ws to the local server, so no whitelist or CORS is involved. */
export function defaultServerUrl(): string {
  const configured = import.meta.env.VITE_NOD_SERVER as string | undefined
  if (configured) return configured
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${proto}//${location.host}/ws`
}

export class Link {
  private ws: WebSocket | null = null
  private retryMs = 1000
  private closed = false
  private hello: ClientMessage

  constructor(
    private readonly url: string,
    private readonly handlers: LinkHandlers,
    token: string | undefined,
  ) {
    this.hello = { t: 'hello', token }
  }

  start(): void {
    this.closed = false
    this.connect()
  }

  stop(): void {
    this.closed = true
    this.ws?.close()
  }

  setToken(token: string): void {
    this.hello = { t: 'hello', token }
  }

  send(msg: ClientMessage): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false
    this.ws.send(JSON.stringify(msg))
    return true
  }

  /** Reconnects right away, e.g. when the app returns to the foreground. */
  nudge(): void {
    if (this.closed) return
    if (!this.ws || this.ws.readyState === WebSocket.CLOSED) {
      this.retryMs = 1000
      this.connect()
    }
  }

  private connect(): void {
    let ws: WebSocket
    try {
      ws = new WebSocket(this.url)
    } catch (err) {
      this.handlers.onStatus(false, String(err))
      this.scheduleRetry()
      return
    }
    this.ws = ws
    ws.onopen = () => {
      this.retryMs = 1000
      this.handlers.onStatus(true, '')
      ws.send(JSON.stringify(this.hello))
    }
    ws.onmessage = ev => {
      try {
        this.handlers.onMessage(JSON.parse(String(ev.data)) as ServerMessage)
      } catch (err) {
        console.warn('[nod] bad message from server', err)
      }
    }
    ws.onclose = () => {
      if (this.ws !== ws) return
      this.ws = null
      this.handlers.onStatus(false, `Retrying ${this.url}`)
      this.scheduleRetry()
    }
    ws.onerror = () => ws.close()
  }

  private scheduleRetry(): void {
    if (this.closed) return
    setTimeout(() => this.nudge(), this.retryMs)
    this.retryMs = Math.min(this.retryMs * 2, 15000)
  }
}
