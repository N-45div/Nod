// Pure functions that turn app state into the three lines of lens content.
// No SDK calls here, so the layout can be unit-tested and previewed anywhere.

import { getTextWidth, measureTextWrap, pxTruncate } from '@evenrealities/pretext'
import type { Choice, Decision, DecisionKind } from '../../shared/protocol'

/** Inner width of a full-width container (576 minus padding on both sides). */
export const INNER_W = 576 - 2 * 6
/** The body container fits this many 27 px lines. */
export const BODY_LINES = 6

export interface Screen {
  header: string
  body: string
  footer: string
}

const KIND_LABEL: Record<DecisionKind, string> = {
  join_request: 'join request',
  spam: 'possible spam',
  approval: 'needs your OK',
  question: 'question',
}

/** Fits text to one line of the lens, adding an ellipsis when it overflows. */
export function fit(text: string, maxPx = INNER_W): string {
  return getTextWidth(text) <= maxPx ? text : pxTruncate(text, maxPx)
}

/** Safety margin for right-aligned lines: the firmware wraps a line that is even 1 px too wide. */
const SPREAD_MARGIN = 10

/** Places `left` and `right` on one line with spaces between them. */
export function spread(left: string, right: string, maxPx = INNER_W): string {
  const limit = maxPx - SPREAD_MARGIN
  const space = Math.max(getTextWidth(' '), 1)
  const l = fit(left, limit - getTextWidth(right) - space)
  let gap = Math.max(1, Math.floor((limit - getTextWidth(l) - getTextWidth(right)) / space))
  while (gap > 1 && getTextWidth(l + ' '.repeat(gap) + right) > limit) gap -= 1
  return l + ' '.repeat(gap) + right
}

/** Candidate symbols, one group per line, to see which ones the glasses font can draw. */
export function glyphScreen(): Screen {
  return {
    header: 'NOD ◆ glyph test',
    body: [
      'A ■□▪▫●○◆◇ B',
      'C ▲△▼▽►◄▶◀ D',
      'E →←↑↓⇒⇐↵ F',
      'G █▓▒░▌▐▀▄ H',
      'I ─━│┃═║┌┐ J',
      'K •·–—…»«×✓✗ L',
    ].join('\n'),
    footer: 'M |=+*#~^<>[] N',
  }
}

/** Wraps text into at most `maxLines` lens lines, ending with an ellipsis if cut. */
export function clampLines(text: string, maxLines: number, maxPx = INNER_W): string {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean)
  const lines: string[] = []
  let line = ''
  for (const word of words) {
    const next = line ? `${line} ${word}` : word
    if (getTextWidth(next) <= maxPx) {
      line = next
    } else {
      if (line) lines.push(line)
      line = getTextWidth(word) <= maxPx ? word : pxTruncate(word, maxPx)
    }
  }
  if (line) lines.push(line)
  if (lines.length <= maxLines) return lines.join('\n')
  const kept = lines.slice(0, maxLines)
  kept[maxLines - 1] = fit(`${kept[maxLines - 1]}…`, maxPx)
  return kept.join('\n')
}

// Only symbols verified in the glasses font (see glyphScreen / docs/screens/glyphs.png).
// Missing from the font: ▸ ▾ ▮ ▯ ▪ ► ◄ ✓ ✗ ░ (they render as blank space).

/** A bar of filled and empty squares, e.g. ■■■□□□. */
export function bar(filled: number, total: number): string {
  const f = Math.max(0, Math.min(total, filled))
  return '■'.repeat(f) + '□'.repeat(total - f)
}

function header(decision: Decision, remaining: number): string {
  const right = remaining > 1 ? `${remaining} left` : 'last one'
  return spread(`NOD ◆ ${decision.source} · ${KIND_LABEL[decision.kind]}`, right)
}

/** The decision card: what needs deciding and how to answer it. */
export function cardScreen(decision: Decision, remaining: number, expanded = false): Screen {
  const body = expanded
    ? clampLines(`${decision.title}. ${decision.detail}`, BODY_LINES)
    : `${fit(decision.title)}\n${clampLines(decision.detail, BODY_LINES - 2)}`
  return {
    header: header(decision, remaining),
    body,
    footer: spread(`tap ▶ ${decision.yesLabel}`, `swipe ▼ ${decision.noLabel}`),
  }
}

/** Shown after a choice: the answer goes out only when the bar runs out. */
export function countdownScreen(
  decision: Decision,
  remaining: number,
  choice: Choice,
  ticksLeft: number,
  totalTicks: number,
): Screen {
  const label = choice === 'yes' ? decision.yesLabel : decision.noLabel
  const seconds = Math.ceil(ticksLeft / 2)
  return {
    header: header(decision, remaining),
    body: `${fit(decision.title)}\n\n${fit(`${label} in ${seconds}…`)}\n${bar(ticksLeft, totalTicks)}`,
    footer: fit('tap = cancel'),
  }
}

/** A short confirmation flash after the server carried out the answer. */
export function doneScreen(text: string, ok: boolean, remaining: number): Screen {
  return {
    header: spread('NOD', remaining ? `${remaining} left` : 'all clear'),
    body: `\n${ok ? '■' : '□'} ${fit(text, INNER_W - 30)}`,
    footer: remaining ? 'next decision…' : '',
  }
}

const SPINNER = ['●○○', '○●○', '○○●', '○●○']

/** Nothing to decide right now. */
export function idleScreen(frame: number, owner: string): Screen {
  return {
    header: spread('NOD', 'all clear'),
    body: `\n${SPINNER[frame % SPINNER.length]} No decisions waiting.\n\nNew ones appear here the moment they land.`,
    footer: fit(owner ? `paired with ${owner} · double-tap to exit` : 'double-tap to exit'),
  }
}

/** First run: link the glasses to the user's Telegram through the bot. */
export function pairScreen(code: string, bot: string): Screen {
  return {
    header: 'NOD ◆ pair with Telegram',
    body: `Open Telegram and send\n\n   /pair ${code}\n\nto ${bot}`,
    footer: 'waiting for you…',
  }
}

/** The server is not reachable (yet). */
export function offlineScreen(frame: number, detail: string): Screen {
  return {
    header: spread('NOD', 'offline'),
    body: `\n${SPINNER[frame % SPINNER.length]} Connecting to your Nod server…\n\n${clampLines(detail, 2)}`,
    footer: 'double-tap to exit',
  }
}

/** Measured line count of a block of text, used by tests to catch overflow. */
export function lineCount(text: string): number {
  return text.split('\n').reduce((n, line) => n + Math.max(1, measureTextWrap(line, INNER_W).lineCount), 0)
}
