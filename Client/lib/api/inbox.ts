import { apiRequest } from '@/lib/api/fetcher';

export type MessageDirection = 'incoming' | 'outgoing';
export type ThreadFilter = 'all' | 'unread';

export interface InboxMessageView {
  id: string;
  direction: MessageDirection;
  fromAddress: string;
  fromName: string;
  toAddress: string;
  subject: string;
  text: string;
  html?: string | null;
  snippet: string;
  receivedAt: string;
  read: boolean;
  aiGenerated: boolean;
}

export interface InboxThreadSummary {
  threadId: string;
  prospectEmail: string;
  prospectName: string;
  subject: string;
  snippet: string;
  lastAt: string;
  unreadCount: number;
  messageCount: number;
  contactId: string | null;
  senderAccountId: string;
}

export interface InboxThreadDetail {
  threadId: string;
  prospectEmail: string;
  prospectName: string;
  subject: string;
  senderAccountId: string;
  contactId: string | null;
  messages: InboxMessageView[];
}

export interface InboxSentItem {
  id: string;
  threadId: string;
  toAddress: string;
  toName: string;
  subject: string;
  snippet: string;
  sentAt: string;
  aiGenerated: boolean;
  senderAccountId: string;
}

export interface InboxScheduledItem {
  id: string;
  threadId: string;
  toAddress: string;
  subject: string;
  snippet: string;
  scheduledFor: string;
  senderAccountId: string;
}

export interface InboxSyncResult {
  mailboxesChecked: number;
  mailboxesFailed: number;
  newMessages: number;
}

export async function getAiStatus(): Promise<{ enabled: boolean }> {
  return apiRequest({ method: 'GET', url: '/inbox/ai-status' });
}

export async function listThreads(params?: {
  filter?: ThreadFilter;
  search?: string;
}): Promise<InboxThreadSummary[]> {
  const query = new URLSearchParams();
  if (params?.filter) query.set('filter', params.filter);
  if (params?.search) query.set('search', params.search);
  const qs = query.toString();
  return apiRequest({ method: 'GET', url: `/inbox/threads${qs ? `?${qs}` : ''}` });
}

export async function getThread(threadId: string): Promise<InboxThreadDetail> {
  return apiRequest({ method: 'GET', url: `/inbox/threads/${encodeURIComponent(threadId)}` });
}

export async function listSent(limit = 100): Promise<InboxSentItem[]> {
  return apiRequest({ method: 'GET', url: `/inbox/sent?limit=${limit}` });
}

export async function listScheduled(): Promise<InboxScheduledItem[]> {
  return apiRequest({ method: 'GET', url: '/inbox/scheduled' });
}

export async function cancelScheduled(id: string): Promise<{ cancelled: true }> {
  return apiRequest({ method: 'DELETE', url: `/inbox/scheduled/${encodeURIComponent(id)}` });
}

export async function syncInbox(): Promise<InboxSyncResult> {
  return apiRequest({ method: 'POST', url: '/inbox/sync' });
}

export async function sendReply(payload: {
  threadId: string;
  body: string;
  aiGenerated?: boolean;
}): Promise<InboxMessageView> {
  return apiRequest<InboxMessageView, typeof payload>({
    method: 'POST',
    url: '/inbox/reply',
    data: payload,
  });
}

export async function suggestReply(payload: {
  threadId: string;
  instruction?: string;
}): Promise<{ suggestion: string }> {
  return apiRequest<{ suggestion: string }, typeof payload>({
    method: 'POST',
    url: '/inbox/suggest-reply',
    data: payload,
  });
}

export async function composeMessage(payload: {
  senderAccountId: string;
  to: string;
  subject: string;
  body: string;
  scheduledFor?: string;
}): Promise<InboxMessageView> {
  return apiRequest<InboxMessageView, typeof payload>({
    method: 'POST',
    url: '/inbox/compose',
    data: payload,
  });
}
