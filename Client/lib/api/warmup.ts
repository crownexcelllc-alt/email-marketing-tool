import { apiRequest } from '@/lib/api/fetcher';

export interface WarmupSenderStats {
  totalSent: number;
  totalReceivedInbox: number;
  totalRescuedFromSpam: number;
  totalReplied: number;
  deliverabilityScore: number;
  lastCycleAt: string | null;
  lastScanAt: string | null;
}

export interface WarmupSender {
  id: string;
  name: string;
  email: string | null;
  status: string;
  enabled: boolean;
  warmupStatus: 'inactive' | 'ramping' | 'active' | 'paused';
  hasImap: boolean;
  imapHost: string | null;
  imapPort: number | null;
  imapSecure: boolean;
  imapUser: string | null;
  startedAt: string | null;
  rampStartVolume: number;
  rampIncrementPerDay: number;
  maxDailyVolume: number;
  replyRatePercent: number;
  currentDailyTarget: number;
  stats: WarmupSenderStats;
}

export interface WarmupOverview {
  poolSize: number;
  enabledCount: number;
  imapCount: number;
  cycleIntervalMinutes: number;
  canRunFullLoop: boolean;
  senders: WarmupSender[];
}

export type WarmupEventType =
  | 'sent'
  | 'received_inbox'
  | 'rescued_from_spam'
  | 'replied'
  | 'send_failed'
  | 'scan_failed';

export interface WarmupActivityItem {
  id: string;
  eventType: WarmupEventType;
  detail: string;
  createdAt: string;
  senderName: string;
  senderEmail: string | null;
  peerName: string | null;
}

export interface WarmupMailItem {
  id: string;
  eventType: WarmupEventType;
  subject: string;
  peerName: string | null;
  peerEmail: string | null;
  detail: string;
  createdAt: string;
}

export interface WarmupMailbox {
  senderId: string;
  senderName: string;
  senderEmail: string | null;
  outgoing: WarmupMailItem[];
  incoming: WarmupMailItem[];
}

export interface UpdateWarmupPayload {
  enabled?: boolean;
  rampStartVolume?: number;
  rampIncrementPerDay?: number;
  maxDailyVolume?: number;
  replyRatePercent?: number;
  imapHost?: string;
  imapPort?: number;
  imapSecure?: boolean;
  imapUser?: string;
  imapPass?: string;
}

export async function getWarmupOverview(): Promise<WarmupOverview> {
  return apiRequest<WarmupOverview>({ method: 'GET', url: '/warmup/overview' });
}

export async function updateWarmupSender(
  id: string,
  payload: UpdateWarmupPayload,
): Promise<WarmupSender> {
  return apiRequest<WarmupSender, UpdateWarmupPayload>({
    method: 'PATCH',
    url: `/warmup/senders/${id}`,
    data: payload,
  });
}

export async function testWarmupImap(
  id: string,
): Promise<{ result: 'passed'; folders: string[]; spamFolder: string | null }> {
  return apiRequest({ method: 'POST', url: `/warmup/senders/${id}/test-imap` });
}

export async function runWarmupNow(): Promise<{ sendJobs: number; scanJobs: number }> {
  return apiRequest({ method: 'POST', url: '/warmup/run-now' });
}

export async function getWarmupEvents(): Promise<WarmupActivityItem[]> {
  return apiRequest<WarmupActivityItem[]>({ method: 'GET', url: '/warmup/events' });
}

export async function getWarmupMailbox(id: string, limit = 50): Promise<WarmupMailbox> {
  return apiRequest<WarmupMailbox>({
    method: 'GET',
    url: `/warmup/senders/${id}/mail?limit=${limit}`,
  });
}
