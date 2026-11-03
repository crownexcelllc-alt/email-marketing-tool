import { randomBytes } from 'node:crypto';
import { promises as dns } from 'node:dns';
import { hostname } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { Injectable, Logger } from '@nestjs/common';
import {
  DISPOSABLE_DOMAINS,
  EMAIL_SYNTAX_PATTERN,
  EMAIL_VERIFY_CONFIG,
  EmailDeliverability,
  EmailVerificationReason,
  ROLE_LOCAL_PARTS,
} from './constants/email-verification.enums';
import { smtpProbe } from './smtp-probe';
import {
  EmailVerificationChecks,
  EmailVerificationResult,
} from './types/email-verification.result';

const REASON_MESSAGES: Record<EmailVerificationReason, string> = {
  [EmailVerificationReason.OK]: 'Mailbox exists and is accepting mail.',
  [EmailVerificationReason.EMPTY]: 'No email address was provided.',
  [EmailVerificationReason.INVALID_SYNTAX]: 'This is not a valid email address.',
  [EmailVerificationReason.NO_MX]: 'The domain has no mail server, so it cannot receive email.',
  [EmailVerificationReason.DISPOSABLE]:
    'Disposable/temporary mailbox — likely to stop working soon.',
  [EmailVerificationReason.ROLE_ACCOUNT]:
    'Shared role mailbox (e.g. info@, support@) — reaches a team, not a person.',
  [EmailVerificationReason.MAILBOX_NOT_FOUND]:
    'The mail server rejected this mailbox — it does not exist and will bounce.',
  [EmailVerificationReason.CATCH_ALL]:
    'The domain accepts all addresses, so the mailbox cannot be confirmed.',
  [EmailVerificationReason.FULL_MAILBOX]: 'The mailbox is full and may reject new mail.',
  [EmailVerificationReason.GREYLISTED]:
    'The mail server is greylisting — temporary, try verifying again later.',
  [EmailVerificationReason.SMTP_BLOCKED]:
    'Could not reach the mail server to confirm the mailbox (SMTP unavailable).',
  [EmailVerificationReason.PROBE_BLOCKED]:
    "The mail server blocked this server's IP (reputation/blocklist), so the mailbox could not be confirmed. Verify from a clean IP with a reverse-DNS (PTR) record.",
  [EmailVerificationReason.MX_OK_UNVERIFIED]:
    'The domain is valid and set up to receive mail. The individual mailbox was not probed, so delivery is likely but not fully confirmed.',
};

/** Shapes the final verdict + message for a given reason. */
function verdict(
  input: string,
  email: string,
  deliverability: EmailDeliverability,
  reason: EmailVerificationReason,
  score: number,
  checks: EmailVerificationChecks,
): EmailVerificationResult {
  return {
    input,
    email,
    deliverability,
    reason,
    message: REASON_MESSAGES[reason],
    score,
    safeToSend: deliverability === EmailDeliverability.DELIVERABLE,
    checks,
    verifiedAt: new Date().toISOString(),
  };
}

@Injectable()
export class EmailVerifierService {
  private readonly logger = new Logger(EmailVerifierService.name);

  /** Verifies a single address through the full check pipeline. */
  async verifyOne(rawEmail: string): Promise<EmailVerificationResult> {
    const input = rawEmail ?? '';
    const email = input.trim().toLowerCase();

    const checks: EmailVerificationChecks = {
      syntax: false,
      hasMx: false,
      mxHosts: [],
      disposable: false,
      roleAccount: false,
      smtp: 'skipped',
      catchAll: null,
    };

    if (!email) {
      return verdict(
        input,
        email,
        EmailDeliverability.UNDELIVERABLE,
        EmailVerificationReason.EMPTY,
        0,
        checks,
      );
    }

    // 1) Syntax.
    if (!EMAIL_SYNTAX_PATTERN.test(email)) {
      return verdict(
        input,
        email,
        EmailDeliverability.UNDELIVERABLE,
        EmailVerificationReason.INVALID_SYNTAX,
        0,
        checks,
      );
    }
    checks.syntax = true;

    const atIndex = email.lastIndexOf('@');
    const localPart = email.slice(0, atIndex);
    const domain = email.slice(atIndex + 1);

    checks.disposable = DISPOSABLE_DOMAINS.has(domain);
    checks.roleAccount = ROLE_LOCAL_PARTS.has(localPart);

    // 2) Domain / MX.
    const mxHosts = await this.resolveMailHosts(domain);
    checks.mxHosts = mxHosts;
    checks.hasMx = mxHosts.length > 0;

    if (!checks.hasMx) {
      return verdict(
        input,
        email,
        EmailDeliverability.UNDELIVERABLE,
        EmailVerificationReason.NO_MX,
        0,
        checks,
      );
    }

    // Disposable domains resolve fine but should never be trusted for campaigns.
    if (checks.disposable) {
      return verdict(
        input,
        email,
        EmailDeliverability.RISKY,
        EmailVerificationReason.DISPOSABLE,
        25,
        checks,
      );
    }

    // 3) SMTP mailbox probe (best-effort). When SMTP is turned off — e.g. the host
    // blocks outbound port 25 — we stop at domain level: syntax + MX + disposable +
    // role are everything we can honestly check. A clean, mail-receiving domain is
    // "likely deliverable" but never *confirmed*, so it stays RISKY, not green.
    if (!EMAIL_VERIFY_CONFIG.smtpEnabled) {
      checks.smtp = 'skipped';
      return this.domainLevelVerdict(input, email, checks);
    }

    return this.probeMailbox(input, email, domain, mxHosts, checks);
  }

  /** Verifies many addresses with bounded concurrency. */
  async verifyMany(emails: string[]): Promise<EmailVerificationResult[]> {
    const limit = Math.max(1, EMAIL_VERIFY_CONFIG.concurrency);
    const results: EmailVerificationResult[] = new Array(emails.length);
    let cursor = 0;

    const worker = async (): Promise<void> => {
      while (cursor < emails.length) {
        const index = cursor;
        cursor += 1;
        results[index] = await this.verifyOne(emails[index]);
      }
    };

    await Promise.all(Array.from({ length: Math.min(limit, emails.length) }, () => worker()));
    return results;
  }

  /** Looks up MX records, falling back to an implicit MX (A/AAAA record). */
  private async resolveMailHosts(domain: string): Promise<string[]> {
    try {
      const records = await dns.resolveMx(domain);
      const hosts = records
        .filter((record) => record.exchange)
        .sort((a, b) => a.priority - b.priority)
        .map((record) => record.exchange);
      if (hosts.length > 0) {
        return hosts;
      }
    } catch {
      // No MX — fall through to the A/AAAA fallback below (RFC 5321 §5.1).
    }

    try {
      await dns.lookup(domain);
      return [domain];
    } catch {
      return [];
    }
  }

  /**
   * HELO/EHLO hostname to present. Many MX servers (Hostinger included) stall or
   * drop the session when greeted with "localhost", so we always fall back to a
   * real, resolvable name: the configured one, else the MAIL FROM domain, else
   * this machine's hostname.
   */
  private resolveHeloName(): string {
    const configured = EMAIL_VERIFY_CONFIG.heloName;
    if (configured && configured !== 'localhost') {
      return configured;
    }
    const fromDomain = EMAIL_VERIFY_CONFIG.fromAddress.split('@')[1];
    if (fromDomain && fromDomain !== 'localhost') {
      return fromDomain;
    }
    return hostname() || 'localhost';
  }

  /**
   * One SMTP conversation against a single MX. Returns the reply code per
   * recipient (keyed by address), so a dropped/omitted reply can never be
   * mistaken for another recipient's answer.
   */
  private async attemptProbe(
    host: string,
    heloName: string,
    recipients: string[],
  ): Promise<{ connected: boolean; codes: Map<string, number>; error?: string }> {
    const probe = await smtpProbe({
      host,
      port: EMAIL_VERIFY_CONFIG.smtpPort,
      heloName,
      fromAddress: EMAIL_VERIFY_CONFIG.fromAddress,
      recipients,
      connectTimeoutMs: EMAIL_VERIFY_CONFIG.connectTimeoutMs,
      commandTimeoutMs: EMAIL_VERIFY_CONFIG.commandTimeoutMs,
    });
    const codes = new Map<string, number>();
    for (const result of probe.results) {
      codes.set(result.recipient.toLowerCase(), result.code);
    }
    if (!probe.connected) {
      this.logger.debug(`SMTP probe to ${host} failed: ${probe.error ?? 'incomplete'}`);
    }
    return { connected: probe.connected, codes, error: probe.error };
  }

  /** True for codes that mean "this mailbox does not exist" (hard bounce). */
  private isMailboxReject(code: number): boolean {
    return code === 550 || code === 551 || code === 553 || code === 554;
  }

  /**
   * Runs the SMTP RCPT probe with catch-all detection, trying every MX and
   * retrying the whole set after a delay. We only settle on "unknown" once a
   * definitive answer (accept/reject) could not be obtained on any attempt.
   */
  private async probeMailbox(
    input: string,
    email: string,
    domain: string,
    mxHosts: string[],
    checks: EmailVerificationChecks,
  ): Promise<EmailVerificationResult> {
    const heloName = this.resolveHeloName();
    const canary = `${randomBytes(12).toString('hex')}@${domain}`;
    const passes = 1 + EMAIL_VERIFY_CONFIG.retries;

    let sawGreylist = false;
    let sawBlocked = false;

    for (let pass = 0; pass < passes; pass += 1) {
      let sawTransient = false;

      for (const host of mxHosts) {
        // Probe the target FIRST so a server that accepts only one RCPT per
        // session still gives us the answer that matters.
        const attempt = await this.attemptProbe(host, heloName, [email, canary]);

        // A 5xx at greeting/HELO/MAIL FROM means the server refused OUR probe
        // (IP blocklist, missing PTR, policy) — not that the address is bad.
        if (attempt.error && /_5\d\d$/.test(attempt.error)) {
          sawBlocked = true;
          sawTransient = true;
          continue;
        }

        if (!attempt.connected && attempt.codes.size === 0) {
          sawTransient = true;
          continue;
        }

        const targetCode = attempt.codes.get(email.toLowerCase());
        let canaryCode = attempt.codes.get(canary.toLowerCase());

        if (targetCode === undefined) {
          sawTransient = true;
          continue;
        }

        // Definitive: mailbox rejected → will bounce.
        if (this.isMailboxReject(targetCode)) {
          checks.smtp = 'rejected';
          checks.catchAll =
            canaryCode !== undefined ? this.isAccepted(canaryCode) : checks.catchAll;
          return verdict(
            input,
            email,
            EmailDeliverability.UNDELIVERABLE,
            EmailVerificationReason.MAILBOX_NOT_FOUND,
            0,
            checks,
          );
        }

        if (targetCode === 552) {
          checks.smtp = 'accepted';
          return verdict(
            input,
            email,
            EmailDeliverability.RISKY,
            EmailVerificationReason.FULL_MAILBOX,
            45,
            checks,
          );
        }

        // Accepted → confirm whether the domain is catch-all before trusting it.
        if (this.isAccepted(targetCode)) {
          checks.smtp = 'accepted';
          if (canaryCode === undefined) {
            const follow = await this.attemptProbe(host, heloName, [canary]);
            canaryCode = follow.codes.get(canary.toLowerCase());
          }
          const catchAll = canaryCode === undefined ? null : this.isAccepted(canaryCode);
          checks.catchAll = catchAll;

          if (catchAll === true) {
            return verdict(
              input,
              email,
              EmailDeliverability.RISKY,
              EmailVerificationReason.CATCH_ALL,
              55,
              checks,
            );
          }
          if (checks.roleAccount) {
            return verdict(
              input,
              email,
              EmailDeliverability.RISKY,
              EmailVerificationReason.ROLE_ACCOUNT,
              70,
              checks,
            );
          }
          // catchAll === false → fully confirmed; null → accepted but catch-all
          // untestable, so slightly lower confidence.
          return verdict(
            input,
            email,
            EmailDeliverability.DELIVERABLE,
            EmailVerificationReason.OK,
            catchAll === false ? 95 : 85,
            checks,
          );
        }

        // 4xx (greylist / rate-limit / temporary) → retry elsewhere / next pass.
        if (targetCode >= 400 && targetCode < 500) {
          sawGreylist = true;
          sawTransient = true;
          continue;
        }

        // Any other 5xx (policy block, bad HELO, etc.) → treat as transient so a
        // different MX or a retry can still get a real answer.
        sawTransient = true;
      }

      if (!sawTransient || pass === passes - 1) {
        break;
      }
      await sleep(EMAIL_VERIFY_CONFIG.retryDelayMs);
    }

    // No definitive SMTP answer. The domain is valid (it has MX), so this is never
    // "undeliverable". Greylisting is genuinely temporary, so we keep it "unknown"
    // and the user retries later. Otherwise the probe was blocked / couldn't reach
    // the server (common when outbound port 25 is firewalled) — there is nothing
    // more SMTP can tell us, so we degrade to the honest domain-level verdict
    // instead of a scary "unknown".
    checks.smtp = 'unknown';
    if (sawGreylist && !sawBlocked) {
      return verdict(
        input,
        email,
        EmailDeliverability.UNKNOWN,
        EmailVerificationReason.GREYLISTED,
        50,
        checks,
      );
    }
    return this.domainLevelVerdict(input, email, checks);
  }

  /**
   * Verdict when the mailbox itself can't be probed (SMTP off or unreachable) but
   * the domain is otherwise clean. Everything definitive has already been ruled
   * out upstream (bad syntax, no MX, disposable), so here we only separate a
   * shared role mailbox from an ordinary one. Neither is "confirmed", so both are
   * RISKY — a clean address scores high enough to send with light caution, a role
   * mailbox lower.
   */
  private domainLevelVerdict(
    input: string,
    email: string,
    checks: EmailVerificationChecks,
  ): EmailVerificationResult {
    if (checks.roleAccount) {
      return verdict(
        input,
        email,
        EmailDeliverability.RISKY,
        EmailVerificationReason.ROLE_ACCOUNT,
        55,
        checks,
      );
    }
    return verdict(
      input,
      email,
      EmailDeliverability.RISKY,
      EmailVerificationReason.MX_OK_UNVERIFIED,
      72,
      checks,
    );
  }

  /** 2xx acceptance. */
  private isAccepted(code: number): boolean {
    return code >= 200 && code < 300;
  }
}
