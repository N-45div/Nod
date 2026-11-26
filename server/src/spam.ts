// Spam and scam scoring for messages in groups the user admins.
// Plain heuristics, no network calls, so it is fast, free and easy to explain on the lens.
// A message is flagged at FLAG_SCORE or above; the reasons become the card's "Why:" line.

export const FLAG_SCORE = 3

export interface MessageFacts {
  text: string
  /** Links hidden behind text (Telegram "text_link" entities); the URL is not in the text. */
  hiddenLinks: number
  /** The sender joined recently or this is one of their first messages Nod has seen. */
  newMember: boolean
  /** Forwarded from somewhere else (channels are a common spam route). */
  forwarded: boolean
}

export interface Verdict {
  score: number
  reasons: string[]
}

interface Rule {
  /** Shown on the lens. Rules sharing a reason count once, the first (strongest) match wins. */
  reason: string
  points: number
  test: (text: string) => boolean
}

const any = (...patterns: RegExp[]) => (text: string) => patterns.some(p => p.test(text))

const RULES: Rule[] = [
  {
    reason: 'asks for wallet keys',
    points: 3,
    test: any(/\b(seed|recovery|secret)\s+phrase\b/i, /\bprivate\s+key\b/i, /\bconnect\s+(your\s+)?wallet\b/i, /\bvalidate\s+(your\s+)?wallet\b/i),
  },
  {
    reason: 'crypto bait',
    points: 2,
    test: any(
      /\bfree\s+(usdt|ton|btc|eth|crypto|nfts?|tokens?|coins?)\b/i,
      /\bclaim\s+(your\s+)?(free\s+)?(rewards?|tokens?|air\s?drop|prize|bonus|nfts?)/i,
      /\bdouble\s+your\b/i,
      /\b\d{2,4}x\s+(gains?|returns?|profit)/i,
      /\bpump\b.*\b(signal|group)\b/i,
    ),
  },
  {
    // Only mentioning these is normal in crypto groups, so on its own it is worth less.
    reason: 'crypto bait',
    points: 1,
    test: any(/\bair\s?drops?\b/i, /\bgive\s?aways?\b/i, /\bpre-?sale\b/i),
  },
  {
    reason: 'money bait',
    points: 2,
    test: any(
      /\bguaranteed\s+(profit|returns?|income)\b/i,
      /\bpassive\s+income\b/i,
      /\bearn\s+\$?\d[\d,]*\s*(\$|usd|usdt)?\s*(per|a|\/)\s*(day|week|hour)\b/i,
      /\binvestment\s+(opportunity|plan)\b/i,
      /\b(forex|binary\s+options)\b/i,
      /\bwork\s+from\s+home\b/i,
      /\bsend\b.{0,60}\b(get|receive)\b.{0,40}\bback\b/i, // "send 100 USDT, get 200 back"
    ),
  },
  {
    reason: 'asks to DM',
    points: 2,
    test: any(/\b(dm|pm|inbox|message)\s+me\b/i, /\bcontact\s+@\w+/i, /\bcheck\s+(my\s+)?(bio|profile)\b/i),
  },
  {
    reason: 'wallet address',
    points: 2,
    test: any(
      /\b0x[a-fA-F0-9]{40}\b/, // Ethereum and EVM chains
      /\b(EQ|UQ)[A-Za-z0-9_-]{46}\b/, // TON
      /\bbc1[a-z0-9]{25,59}\b/, // Bitcoin bech32
      /\bT[1-9A-HJ-NP-Za-km-z]{33}\b/, // Tron
    ),
  },
  {
    reason: 'invite link',
    points: 1,
    test: any(/\b(t|telegram)\.me\/(\+|joinchat\/)/i),
  },
  {
    reason: 'short link',
    points: 1,
    test: any(/\b(bit\.ly|tinyurl\.com|cutt\.ly|t\.ly|is\.gd|rebrand\.ly|shorturl\.at)\//i),
  },
  {
    reason: 'link',
    points: 1,
    test: any(/\bhttps?:\/\/\S+/i, /\bwww\.\S+/i, /\b(t|telegram)\.me\/\S+/i, /\b[a-z0-9-]+\.(xyz|top|click|link|site|online|live|gift|finance|app)\b/i),
  },
]

const EMOJI_BAIT = /[🚀💰🔥💎🎁💸🤑📈✅]/gu

export function scoreMessage(facts: MessageFacts): Verdict {
  const text = facts.text
  const reasons: string[] = []
  let score = 0
  for (const rule of RULES) {
    if (!reasons.includes(rule.reason) && rule.test(text)) {
      score += rule.points
      reasons.push(rule.reason)
    }
  }
  if (facts.hiddenLinks > 0) {
    score += 1
    reasons.push('hidden link')
  }
  if ((text.match(EMOJI_BAIT)?.length ?? 0) >= 4) {
    score += 1
    reasons.push('emoji spam')
  }
  // Context only counts when the content is already suspicious, so new members can still say hello.
  if (score > 0 && facts.newMember) {
    score += 1
    reasons.push('new member')
  }
  if (score > 0 && facts.forwarded) {
    score += 1
    reasons.push('forwarded')
  }
  return { score, reasons }
}

export function isSpam(verdict: Verdict): boolean {
  return verdict.score >= FLAG_SCORE
}

/** The message as one quoted line for the lens. */
export function quote(text: string, max = 90): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return `"${flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat}"`
}
