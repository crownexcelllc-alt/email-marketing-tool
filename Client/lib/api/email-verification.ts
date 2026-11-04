import { apiRequest } from '@/lib/api/fetcher';

export type EmailDeliverability = 'deliverable' | 'undeliverable' | 'risky' | 'unknown';

export interface EmailVerificationChecks {
  syntax: boolean;
  hasMx: boolean;
  mxHosts: string[];
  disposable: boolean;
  roleAccount: boolean;
  smtp: 'accepted' | 'rejected' | 'skipped' | 'unknown';
  catchAll: boolean | null;
}

export interface EmailVerificationResult {
  input: string;
  email: string;
  deliverability: EmailDeliverability;
  reason: string;
  message: string;
  score: number;
  safeToSend: boolean;
  checks: EmailVerificationChecks;
  verifiedAt: string;
}

export interface ContactVerificationSummary {
  processed: number;
  deliverable: number;
  undeliverable: number;
  risky: number;
  unknown: number;
  updated: number;
}

export interface VerificationHistoryItem {
  email: string;
  deliverability: EmailDeliverability;
  reason: string;
  score: number;
  checkCount: number;
  lastCheckedAt: string;
}

export async function verifyEmail(email: string): Promise<EmailVerificationResult> {
  return apiRequest<EmailVerificationResult, { email: string }>({
    method: 'POST',
    url: '/email-verification/verify',
    data: { email },
  });
}

export async function verifyEmailBatch(emails: string[]): Promise<EmailVerificationResult[]> {
  return apiRequest<EmailVerificationResult[], { emails: string[] }>({
    method: 'POST',
    url: '/email-verification/verify-batch',
    data: { emails },
  });
}

export async function verifyContacts(payload: {
  contactIds?: string[];
  onlyUnverified?: boolean;
}): Promise<ContactVerificationSummary> {
  return apiRequest<ContactVerificationSummary, typeof payload>({
    method: 'POST',
    url: '/email-verification/verify-contacts',
    data: payload,
  });
}

export async function getVerificationHistory(): Promise<VerificationHistoryItem[]> {
  return apiRequest({ method: 'GET', url: '/email-verification/history' });
}

export async function clearVerificationHistory(): Promise<{ cleared: number }> {
  return apiRequest({ method: 'DELETE', url: '/email-verification/history' });
}
