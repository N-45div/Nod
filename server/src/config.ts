// Settings come from the environment (server/.env is loaded by the npm scripts).
// See server/.env.example for every option.

const token = process.env.TELEGRAM_BOT_TOKEN?.trim() ?? ''
const ownerId = Number(process.env.NOD_OWNER_ID ?? '')

export const config = {
  port: Number(process.env.PORT ?? 8787),
  /** Telegram bot token from @BotFather. Without it the server runs in demo mode. */
  botToken: token,
  /** Optional: only this Telegram user id may pair glasses with this server. */
  ownerId: Number.isFinite(ownerId) && ownerId > 0 ? ownerId : undefined,
  /** Sample decisions: always on without a bot, opt-in (NOD_DEMO=1) alongside a bot. */
  demo: !token || process.env.NOD_DEMO === '1',
  /** Seconds between new sample decisions in demo mode (pace it for filming). */
  demoEverySec: Math.max(1, Number(process.env.NOD_DEMO_EVERY_SEC) || 20),
  /** Developer tools such as /testjoin (NOD_DEV=1). Off in production. */
  dev: process.env.NOD_DEV === '1',
  /** Bearer key for the approval API (POST /api/ask). Empty = API off. */
  apiKey: process.env.NOD_API_KEY?.trim() || undefined,
  /** Where pairing state is kept (gitignored). */
  dataDir: process.env.NOD_DATA_DIR ?? 'data',
}
