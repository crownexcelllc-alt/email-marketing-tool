/**
 * Email warmup domain constants.
 *
 * The warmup engine gradually ramps up sending from each enabled sender account
 * by exchanging real emails inside a private "seed pool" (the workspace's own
 * warmup-enabled sender accounts). Received warmup mail is rescued from Spam,
 * marked as read / important and replied to, which builds a positive sending
 * reputation so real campaigns land in the inbox instead of spam.
 */

export enum WarmupStatus {
  /** Warmup is switched off for this sender. */
  INACTIVE = 'inactive',
  /** Daily volume is still climbing towards the configured maximum. */
  RAMPING = 'ramping',
  /** Daily volume has reached the configured maximum and holds steady. */
  ACTIVE = 'active',
  /** Temporarily halted by the user without losing ramp progress. */
  PAUSED = 'paused',
}

export const WARMUP_STATUS_VALUES = Object.values(WarmupStatus);

export enum WarmupEventType {
  SENT = 'sent',
  RECEIVED_INBOX = 'received_inbox',
  RESCUED_FROM_SPAM = 'rescued_from_spam',
  REPLIED = 'replied',
  SEND_FAILED = 'send_failed',
  SCAN_FAILED = 'scan_failed',
}

export const WARMUP_EVENT_TYPE_VALUES = Object.values(WarmupEventType);

/**
 * Header stamped on every warmup email. The IMAP scanner uses it to recognise
 * our own warmup traffic (never touching the user's real mail). Its value is the
 * workspace id, so one workspace never acts on another workspace's warmup mail.
 */
export const WARMUP_HEADER = 'X-Warmup-Token';

const toPositiveInt = (value: string | undefined, fallback: number): number => {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    return fallback;
  }
  return parsed;
};

const toPercent = (value: string | undefined, fallback: number): number => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
    return fallback;
  }
  return parsed;
};

/**
 * Factory defaults for a newly enabled sender. Every one is overridable per
 * sender from the API/UI, and the global fallbacks come from env so nothing is
 * hardcoded in the engine itself.
 */
export const WARMUP_DEFAULTS = {
  /** Emails sent on day 1 of warmup. */
  rampStartVolume: toPositiveInt(process.env.WARMUP_RAMP_START_VOLUME, 4),
  /** Extra emails added to the daily target each subsequent day. */
  rampIncrementPerDay: toPositiveInt(process.env.WARMUP_RAMP_INCREMENT_PER_DAY, 3),
  /** The ceiling the daily target ramps up to. */
  maxDailyVolume: toPositiveInt(process.env.WARMUP_MAX_DAILY_VOLUME, 40),
  /** Share of received warmup emails that get an automatic reply. */
  replyRatePercent: toPercent(process.env.WARMUP_REPLY_RATE_PERCENT, 35),
} as const;

/** How often the background warmup cycle runs (minutes). */
export const WARMUP_CYCLE_INTERVAL_MINUTES = toPositiveInt(
  process.env.WARMUP_CYCLE_INTERVAL_MINUTES,
  180,
);

/** Only look at mail newer than this many days when scanning a mailbox. */
export const WARMUP_SCAN_LOOKBACK_DAYS = toPositiveInt(process.env.WARMUP_SCAN_LOOKBACK_DAYS, 3);

/** Dedicated BullMQ queue for warmup jobs (self-contained in the warmup module). */
export const WARMUP_QUEUE_NAME = 'warmup';

/** BullMQ job names handled by the warmup queue. */
export const WARMUP_JOB_NAMES = {
  CYCLE: 'warmup.cycle',
  SEND: 'warmup.send',
  SCAN: 'warmup.scan',
} as const;

export const WARMUP_CYCLE_SCHEDULER_ID = 'warmup-cycle-scheduler';

/** Folder names / special-use flags we try when locating the spam/junk folder. */
export const WARMUP_SPAM_FOLDER_CANDIDATES = [
  'Junk',
  'Spam',
  '[Gmail]/Spam',
  'Junk E-mail',
  'Junk Email',
  'Bulk Mail',
  'Deleted Items',
];
