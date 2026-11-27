// Builds the .ehpk for a deployed Nod server.
//   npm run pack:prod -- https://your-nod-server.example.com
// Points the app at wss://<host>/ws and whitelists that origin, without editing app.json.

import { execSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const arg = process.argv[2] ?? process.env.NOD_SERVER
if (!arg) {
  console.error('Usage: npm run pack:prod -- https://your-nod-server.example.com')
  process.exit(1)
}
const url = new URL(arg.includes('://') ? arg : `https://${arg}`)
if (url.protocol !== 'https:') {
  console.error('The server must be served over HTTPS.')
  process.exit(1)
}
const wsUrl = `wss://${url.host}/ws`

const manifest = JSON.parse(readFileSync('app.json', 'utf8'))
const network = manifest.permissions.find(p => p.name === 'network')
network.whitelist = [`https://${url.host}`, `wss://${url.host}`]
mkdirSync('build', { recursive: true })
const manifestPath = join('build', 'app.json')
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)

const run = cmd => execSync(cmd, { stdio: 'inherit', env: { ...process.env, VITE_NOD_SERVER: wsUrl } })
run('npx tsc --noEmit')
run('npx vite build')
run(`npx evenhub pack ${manifestPath} dist -o nod.ehpk --sdk-ver 0.0.16`)
console.log(`\nnod.ehpk -> ${wsUrl}`)
