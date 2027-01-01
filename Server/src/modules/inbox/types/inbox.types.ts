import { MessageDirection } from '../constants/inbox.enums';

/** One message as returned to the client. */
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

/** A conversation summary for the thread list. */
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

/** A full conversation with its messages. */
export interface InboxThreadDetail {
  threadId: string;
  prospectEmail: string;
  prospectName: string;
  subject: string;
  senderAccountId: string;
  contactId: string | null;
  messages: InboxMessageView[];
}

/** One outgoing message for the Sent folder. */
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

/** A scheduled (not yet sent) outgoing message. */
export interface InboxScheduledItem {
  id: string;
  threadId: string;
  toAddress: string;
  subject: string;
  snippet: string;
  scheduledFor: string;
  senderAccountId: string;
}

/** Result of running a mailbox sync. */
export interface InboxSyncResult {
  mailboxesChecked: number;
  mailboxesFailed: number;
  newMessages: number;
}
