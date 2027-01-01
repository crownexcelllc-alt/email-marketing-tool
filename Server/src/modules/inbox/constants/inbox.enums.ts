/**
 * Unified Reply Inbox domain constants.
 *
 * The inbox pulls prospect replies out of each connected mailbox over IMAP,
 * threads them with the outreach we sent, and lets a rep reply from the portal
 * (optionally with an AI-drafted suggestion) instead of opening Gmail.
 */

/** Which way a stored message travelled. */
export enum MessageDirection {
  /** A reply received from a prospect (fetched over IMAP). */
  INCOMING = 'incoming',
  /** A reply we sent back from the portal (sent over SMTP). */
  OUTGOING = 'outgoing',
}

export const MESSAGE_DIRECTION_VALUES = Object.values(MessageDirection);

/** Thread list filters shown in the UI. */
export enum ThreadFilter {
  ALL = 'all',
  UNREAD = 'unread',
}

/** BullMQ queue + job names for the automatic background sync. */
export const INBOX_QUEUE_NAME = 'inbox';
export const INBOX_JOB_NAMES = {
  /** Repeatable: pull new replies from every connected mailbox. */
  SYNC: 'inbox-sync',
  /** One-off: send a scheduled message that has come due. */
  SEND_SCHEDULED: 'inbox-send-scheduled',
} as const;

/**
 * All tunables come from env with safe defaults, so nothing here is hardcoded.
 */
export const INBOX_CONFIG = {
  /** How far back (days) each IMAP sync scans the inbox for replies. */
  syncLookbackDays: toPositiveInt(process.env.INBOX_SYNC_LOOKBACK_DAYS, 14),
  /** Max messages pulled from a single mailbox per sync (newest first). */
  syncMaxPerMailbox: toPositiveInt(process.env.INBOX_SYNC_MAX_PER_MAILBOX, 100),
  /** IMAP connect/command timeout (ms). */
  imapTimeoutMs: toPositiveInt(process.env.INBOX_IMAP_TIMEOUT_MS, 20_000),
  /** Characters of body kept as a preview snippet. */
  snippetLength: toPositiveInt(process.env.INBOX_SNIPPET_LENGTH, 280),
  /** How often the background job auto-syncs every mailbox (minutes). */
  syncIntervalMinutes: toPositiveInt(process.env.INBOX_SYNC_INTERVAL_MINUTES, 2),
} as const;

/**
 * AI reply drafting. Provider-agnostic: any OpenAI-compatible Chat Completions
 * endpoint works (Groq is the default — fast and free). AI is simply off when no
 * key is set, so the feature degrades to manual replies with nothing to break.
 */
export const AI_CONFIG = {
  apiKey: process.env.AI_API_KEY?.trim() || '',
  baseUrl: process.env.AI_BASE_URL?.trim() || 'https://api.groq.com/openai/v1',
  model: process.env.AI_MODEL?.trim() || 'llama-3.3-70b-versatile',
  maxTokens: toPositiveInt(process.env.AI_MAX_TOKENS, 400),
  timeoutMs: toPositiveInt(process.env.AI_TIMEOUT_MS, 30_000),
  /** Company/brand the AI replies on behalf of (signature + tone context). */
  brandName: process.env.AI_BRAND_NAME?.trim() || 'Tech Solutionor',
} as const;

/** True when an API key is configured, so the UI can show/hide the AI button. */
export function isAiEnabled(): boolean {
  return AI_CONFIG.apiKey.length > 0;
}

function toPositiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    return fallback;
  }
  return parsed;
}
