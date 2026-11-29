// Builds the landing page into site/dist: the page, its images, and the glasses app at /try/
// (open /try/?demo for the in-browser demo). Static files only; deploy dist anywhere.
//   node site/build.mjs
import { execSync } from 'node:child_process'
import { cpSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const site = dirname(fileURLToPath(import.meta.url))
const root = join(site, '..')
const dist = join(site, 'dist')

rmSync(dist, { recursive: true, force: true })
mkdirSync(dist, { recursive: true })
execSync(`npx vite build --base=/try/ --outDir ${JSON.stringify(join(dist, 'try'))} --emptyOutDir`, {
  cwd: join(root, 'glasses'),
  stdio: 'inherit',
})
cpSync(join(site, 'index.html'), join(dist, 'index.html'))
cpSync(join(site, 'public'), dist, { recursive: true })
mkdirSync(join(dist, 'screens'))
for (const name of ['02-countdown', '03-done', '04-telegram-join', '05-spam', '06-agent', '07-idle-recent', '09-real-run']) {
  cpSync(join(root, 'docs', 'screens', `${name}.png`), join(dist, 'screens', `${name}.png`))
}
console.log(`site built in ${dist}`)
