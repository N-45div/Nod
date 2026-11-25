// Small persistent state: who owns this Nod server and which glasses are paired.
// Device tokens are stored only as SHA-256 hashes, so the file alone can't be used to connect.

import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export interface Owner {
  id: number
  name: string
}

interface State {
  owner?: Owner
  devices: { hash: string; createdAt: number }[]
}

const hash = (token: string) => createHash('sha256').update(token).digest('hex')

export class Store {
  private state: State = { devices: [] }
  private readonly file: string

  constructor(dir: string) {
    mkdirSync(dir, { recursive: true })
    this.file = join(dir, 'state.json')
    try {
      this.state = JSON.parse(readFileSync(this.file, 'utf8')) as State
      this.state.devices ??= []
    } catch {
      // First run, or an unreadable file: start empty.
    }
  }

  get owner(): Owner | undefined {
    return this.state.owner
  }

  setOwner(owner: Owner): void {
    this.state.owner = owner
    this.save()
  }

  /** Creates a device token for a newly paired pair of glasses. Returned once, never stored in clear. */
  addDevice(): string {
    const token = randomBytes(24).toString('base64url')
    this.state.devices.push({ hash: hash(token), createdAt: Date.now() })
    this.save()
    return token
  }

  hasDevice(token: string | undefined): boolean {
    if (!token) return false
    const h = hash(token)
    return this.state.devices.some(d => d.hash === h)
  }

  /** Forgets every paired device and the owner (Telegram /unpair). */
  reset(): void {
    this.state = { devices: [] }
    this.save()
  }

  private save(): void {
    const tmp = `${this.file}.tmp`
    writeFileSync(tmp, JSON.stringify(this.state, null, 2))
    renameSync(tmp, this.file)
  }
}
