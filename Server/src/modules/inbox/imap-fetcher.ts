import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { htmlToPlainText } from './inbox-content.utils';

/** A prospect reply pulled from a mailbox and parsed into plain fields. */
export interface FetchedReply {
  messageId: string | null;
  inReplyTo: string | null;
  references: string[];
  fromAddress: string;
  fromName: string;
  toAddress: string;
  subject: string;
  text: string;
  html: string | null;
  date: Date;
}

export interface FetchRepliesOptions {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  sinceDays: number;
  max: number;
  timeoutMs: number;
}

/**
 * Connects to a mailbox over IMAP, reads recent INBOX messages and returns them
 * parsed. Read-only: never flags, moves or deletes anything. Always logs out.
 */
export async function fetchReplies(options: FetchRepliesOptions): Promise<FetchedReply[]> {
  const client = new ImapFlow({
    host: options.host,
    port: options.port,
    secure: options.secure,
    auth: { user: options.user, pass: options.pass },
    logger: false,
    greetingTimeout: options.timeoutMs,
    socketTimeout: options.timeoutMs,
  });
  // ImapFlow emits 'error' asynchronously (e.g. ETIMEDOUT on an idle socket);
  // without a listener Node treats it as uncaught and kills the process.
  client.on('error', () => undefined);

  await client.connect();
  try {
    const lock = await client.getMailboxLock('INBOX');
    try {
      const since = new Date(Date.now() - options.sinceDays * 24 * 60 * 60 * 1000);
      const found = await client.search({ since }, { uid: true });
      const uids = Array.isArray(found) ? found : [];
      // Newest first, capped.
      const selected = uids.sort((a, b) => b - a).slice(0, options.max);

      const replies: FetchedReply[] = [];
      for (const uid of selected) {
        const msg = await client.fetchOne(uid, { source: true, envelope: true }, { uid: true });
        if (!msg || !msg.source) {
          continue;
        }
        const parsed = await simpleParser(msg.source);
        const from = parsed.from?.value?.[0];
        const to = Array.isArray(parsed.to) ? parsed.to[0]?.value?.[0] : parsed.to?.value?.[0];
        const rawDate = parsed.date ?? msg.envelope?.date;
        const html = parsed.html || null;
        let text = (parsed.text ?? '').trim();
        if (!text && html) text = htmlToPlainText(html);
        if (!text && parsed.attachments?.length) {
          text = `This message has ${parsed.attachments.length} attachment(s): ${parsed.attachments
            .map((a) => a.filename || 'unnamed')
            .join(', ')}`;
        }
        replies.push({
          messageId: parsed.messageId ?? null,
          inReplyTo: parsed.inReplyTo ?? null,
          references: normalizeReferences(parsed.references),
          fromAddress: (from?.address ?? '').toLowerCase(),
          fromName: from?.name ?? '',
          toAddress: (to?.address ?? '').toLowerCase(),
          subject: parsed.subject ?? '',
          text,
          html,
          date: rawDate ? new Date(rawDate) : new Date(),
        });
      }
      return replies;
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => undefined);
  }
}

function normalizeReferences(refs: string | string[] | undefined): string[] {
  if (!refs) {
    return [];
  }
  return Array.isArray(refs) ? refs : [refs];
}
