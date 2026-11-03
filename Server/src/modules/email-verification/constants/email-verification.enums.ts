/**
 * Email verification domain constants.
 *
 * The verifier decides whether an address is safe to send to BEFORE a campaign
 * goes out, so we avoid hard bounces (which hurt sender reputation). It runs a
 * layered set of checks — syntax, domain/MX, disposable + role detection and a
 * best-effort SMTP mailbox probe — and collapses them into a single verdict.
 */

/** Final verdict for an address. */
export enum EmailDeliverability {
  /** Mailbox exists and accepts mail — safe to send. */
  DELIVERABLE = 'deliverable',
  /** Syntax/domain/mailbox is bad — sending will bounce. Do not send. */
  UNDELIVERABLE = 'undeliverable',
  /** Reachable but uncertain (catch-all, role, disposable, greylisted). */
  RISKY = 'risky',
  /** Could not be determined (SMTP blocked, temporary failure). */
  UNKNOWN = 'unknown',
}

export const EMAIL_DELIVERABILITY_VALUES = Object.values(EmailDeliverability);

/** Machine-readable reason behind the verdict (drives the UI copy). */
export enum EmailVerificationReason {
  OK = 'ok',
  EMPTY = 'empty',
  INVALID_SYNTAX = 'invalid_syntax',
  NO_MX = 'no_mx_record',
  DISPOSABLE = 'disposable_domain',
  ROLE_ACCOUNT = 'role_account',
  MAILBOX_NOT_FOUND = 'mailbox_not_found',
  CATCH_ALL = 'catch_all_domain',
  FULL_MAILBOX = 'mailbox_full',
  GREYLISTED = 'greylisted',
  SMTP_BLOCKED = 'smtp_unreachable',
  PROBE_BLOCKED = 'probe_ip_blocked',
  MX_OK_UNVERIFIED = 'mx_ok_not_probed',
}

const toPositiveInt = (value: string | undefined, fallback: number): number => {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    return fallback;
  }
  return parsed;
};

const toBool = (value: string | undefined, fallback: boolean): boolean => {
  if (value === undefined || value === '') {
    return fallback;
  }
  return value === 'true' || value === '1';
};

/**
 * All tunables come from env with safe defaults, so the engine itself holds no
 * magic numbers and the probe can be adapted per deployment.
 */
export const EMAIL_VERIFY_CONFIG = {
  /** Run the live SMTP mailbox probe. If false, verification stops at MX. */
  smtpEnabled: toBool(process.env.EMAIL_VERIFY_ENABLE_SMTP, true),
  /** Outbound SMTP port for the probe (25 is standard for MX). */
  smtpPort: toPositiveInt(process.env.EMAIL_VERIFY_SMTP_PORT, 25),
  /** HELO/EHLO hostname we present to the remote MX. */
  heloName: process.env.EMAIL_VERIFY_HELO_NAME?.trim() || 'localhost',
  /** MAIL FROM address used for the probe (never actually sends a body). */
  fromAddress: process.env.EMAIL_VERIFY_FROM_ADDRESS?.trim() || 'verify@localhost',
  /** Socket connect timeout (ms). */
  connectTimeoutMs: toPositiveInt(process.env.EMAIL_VERIFY_CONNECT_TIMEOUT_MS, 10_000),
  /** Per-command reply timeout (ms). */
  commandTimeoutMs: toPositiveInt(process.env.EMAIL_VERIFY_COMMAND_TIMEOUT_MS, 10_000),
  /** How many addresses to probe in parallel for bulk verification. */
  concurrency: toPositiveInt(process.env.EMAIL_VERIFY_CONCURRENCY, 5),
  /** Max addresses accepted in a single bulk request. */
  maxBulk: toPositiveInt(process.env.EMAIL_VERIFY_MAX_BULK, 500),
  /**
   * Extra full passes over the MX list after a timeout/greylist before we give
   * up with "unknown". 1 = probe the MX set twice in total.
   */
  retries: toPositiveInt(process.env.EMAIL_VERIFY_RETRIES, 1),
  /** Pause between retry passes (ms) — lets a rate-limited MX recover. */
  retryDelayMs: toPositiveInt(process.env.EMAIL_VERIFY_RETRY_DELAY_MS, 3_000),
} as const;

/**
 * RFC 5322-ish practical email pattern. Deliberately strict enough to catch
 * typos but permissive of the addresses the real world actually uses.
 */
export const EMAIL_SYNTAX_PATTERN =
  /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/;

/**
 * Local-parts that are shared/role mailboxes rather than a real person. Not
 * invalid, but risky for cold outreach, so we flag them.
 */
export const ROLE_LOCAL_PARTS = new Set([
  'admin',
  'administrator',
  'abuse',
  'billing',
  'contact',
  'help',
  'hostmaster',
  'info',
  'mail',
  'marketing',
  'noc',
  'no-reply',
  'noreply',
  'office',
  'postmaster',
  'root',
  'sales',
  'security',
  'spam',
  'support',
  'sysadmin',
  'team',
  'webmaster',
]);

/**
 * Common disposable / throwaway mailbox providers. Mail to these is valid today
 * and gone tomorrow, so we treat them as risky.
 */
export const DISPOSABLE_DOMAINS = new Set([
  '0-mail.com',
  '10minutemail.com',
  '20minutemail.com',
  'dispostable.com',
  'fakeinbox.com',
  'getairmail.com',
  'getnada.com',
  'guerrillamail.com',
  'guerrillamail.info',
  'mailinator.com',
  'maildrop.cc',
  'mailnesia.com',
  'mintemail.com',
  'mohmal.com',
  'sharklasers.com',
  'spam4.me',
  'temp-mail.org',
  'tempmail.com',
  'tempmailo.com',
  'throwawaymail.com',
  'trashmail.com',
  'yopmail.com',
  'yopmail.net',
]);
