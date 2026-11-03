import {
  EmailDeliverability,
  EmailVerificationReason,
} from '../constants/email-verification.enums';

export interface EmailVerificationChecks {
  /** Passed the syntax pattern. */
  syntax: boolean;
  /** Domain resolves to a mail host (MX, or A/AAAA fallback). */
  hasMx: boolean;
  /** MX hostnames found, highest priority first. */
  mxHosts: string[];
  /** Domain is a known disposable/throwaway provider. */
  disposable: boolean;
  /** Local-part is a shared role mailbox (info@, sales@…). */
  roleAccount: boolean;
  /** Outcome of the live SMTP mailbox probe. */
  smtp: 'accepted' | 'rejected' | 'skipped' | 'unknown';
  /** Domain accepts every recipient (catch-all) — null when not tested. */
  catchAll: boolean | null;
}

export interface EmailVerificationResult {
  /** The address exactly as submitted. */
  input: string;
  /** Trimmed + lower-cased address actually tested. */
  email: string;
  deliverability: EmailDeliverability;
  reason: EmailVerificationReason;
  /** Human-readable explanation for the UI. */
  message: string;
  /** Confidence 0–100 that a send will reach the inbox without bouncing. */
  score: number;
  /** True only for a clean, confident deliverable address. */
  safeToSend: boolean;
  checks: EmailVerificationChecks;
  verifiedAt: string;
}
