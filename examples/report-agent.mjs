// A tiny "AI agent" that asks for your OK on your glasses before doing something
// with side effects: sending a report to 42 people.
//
//   node --env-file=server/.env examples/report-agent.mjs
//
// Needs NOD_API_KEY (same value as the server's) and optionally NOD_URL
// (default http://localhost:8787). No dependencies: Node 20+ only.

const url = process.env.NOD_URL ?? `http://localhost:${process.env.PORT ?? 8787}`
const key = process.env.NOD_API_KEY
if (!key) {
  console.error('Set NOD_API_KEY (the same key as in server/.env).')
  process.exit(1)
}

/** Puts a yes/no card on the glasses and waits for the answer. */
async function askOnGlasses(question) {
  const res = await fetch(`${url}/api/ask`, {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify(question),
  })
  const body = await res.json()
  if (!res.ok) throw new Error(`Nod said ${res.status}: ${body.error}`)
  return body // { id, answer: 'yes' | 'no' | 'timeout', label }
}

console.log('Report Agent: weekly report drafted (Nov 17–23). Asking for approval on your glasses…')

const { answer, label } = await askOnGlasses({
  source: 'Report Agent',
  title: 'Send the weekly report to 42 people?',
  detail: 'Metrics for Nov 17–23, 3 pages. To: investors list (42). Scheduled for 09:00.',
  yes: 'SEND',
  no: 'HOLD',
  timeoutSec: 120,
})

if (answer === 'yes') {
  console.log(`You answered ${label}. Sending the report… done (this demo doesn't really send anything).`)
} else if (answer === 'no') {
  console.log(`You answered ${label}. The report stays in drafts.`)
} else {
  console.log('No answer in time. Doing nothing, which is the safe default.')
}
