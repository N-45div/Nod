// Demo source: realistic sample decisions so the glasses app can be built and
// filmed in the simulator before (and without) a Telegram bot.
// Nothing here touches Telegram; actions only return the line the lens shows.

import type { DecisionQueue, NewDecision } from './queue.ts'

type Sample = NewDecision & { yesText: string; noText: string }

const SAMPLES: Sample[] = [
  {
    kind: 'join_request',
    source: 'TON Builders',
    title: '@ahmed_eth wants to join',
    detail: 'Bio: building payments on TON since 2023. Premium account. Applied via your invite link.',
    yesLabel: 'APPROVE',
    noLabel: 'DECLINE',
    yesText: 'Approved @ahmed_eth',
    noText: 'Declined @ahmed_eth',
  },
  {
    kind: 'spam',
    source: 'TON Builders',
    title: '@crypto_gains_99 posted a link',
    detail: '"Claim your free airdrop now, connect wallet here: t.me/+x7…" First message, joined 4 min ago.',
    yesLabel: 'BAN',
    noLabel: 'KEEP',
    yesText: 'Deleted and banned @crypto_gains_99',
    noText: 'Kept the message',
  },
  {
    kind: 'approval',
    source: 'Report Agent',
    title: 'Send weekly report to 42 people?',
    detail: 'Draft is ready in Notion. Recipients: the investors list. Scheduled for 09:00.',
    yesLabel: 'SEND',
    noLabel: 'HOLD',
    yesText: 'Report Agent: sending now',
    noText: 'Report Agent: on hold',
  },
  {
    kind: 'join_request',
    source: 'Daos Hub Events',
    title: '@sara_builds wants to join',
    detail: 'Bio: product designer, Dubai. 2 mutual groups. Joined Telegram 2019.',
    yesLabel: 'APPROVE',
    noLabel: 'DECLINE',
    yesText: 'Approved @sara_builds',
    noText: 'Declined @sara_builds',
  },
  {
    kind: 'approval',
    source: 'Deploy Bot',
    title: 'Deploy nod-server v0.2 to prod?',
    detail: 'All 14 checks passed. 3 commits since the last release.',
    yesLabel: 'DEPLOY',
    noLabel: 'WAIT',
    yesText: 'Deploy Bot: deploying',
    noText: 'Deploy Bot: waiting',
  },
]

/** Adds the first few samples now and the rest one at a time, then loops. */
export function startDemo(queue: DecisionQueue, everyMs = 20_000): () => void {
  let next = 0
  const addOne = () => {
    const sample = SAMPLES[next % SAMPLES.length]
    next += 1
    const { yesText, noText, ...decision } = sample
    queue.add({ ...decision, key: `demo:${sample.title}` }, async choice => {
      await new Promise(resolve => setTimeout(resolve, 300)) // feel of a real API call
      return choice === 'yes' ? yesText : noText
    })
  }
  for (let i = 0; i < 3; i++) addOne()
  const timer = setInterval(() => {
    if (queue.list().length < 4) addOne()
  }, everyMs)
  return () => clearInterval(timer)
}
