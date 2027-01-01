import { createHash } from 'node:crypto';
import { InjectQueue } from '@nestjs/bullmq';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Queue } from 'bullmq';
import { Model, PipelineStage, Types } from 'mongoose';
import { createTransport } from 'nodemailer';
import { AppException } from '../../common/exceptions/app.exception';
import { AuthUser } from '../../common/types/auth-user.type';
import { Contact, ContactDocument } from '../contacts/schemas/contact.schema';
import { SenderChannelType } from '../sender-accounts/constants/sender-account.enums';
import {
  SenderAccount,
  SenderAccountDocument,
} from '../sender-accounts/schemas/sender-account.schema';
import { SenderAccountSecretsService } from '../sender-accounts/sender-account-secrets.service';
import { AiReplyService, AiThreadTurn } from './ai/ai-reply.service';
import {
  INBOX_CONFIG,
  INBOX_JOB_NAMES,
  INBOX_QUEUE_NAME,
  MessageDirection,
  ThreadFilter,
} from './constants/inbox.enums';
import { ComposeDto } from './dto/compose.dto';
import { ListThreadsDto } from './dto/list-threads.dto';
import { ReplyDto } from './dto/reply.dto';
import { SuggestReplyDto } from './dto/suggest-reply.dto';
import { fetchReplies } from './imap-fetcher';
import { htmlToPlainText, isHtmlContent, normalizeInboxText } from './inbox-content.utils';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { appendOwnerScope } from '../workspaces/constants/workspace-data-access';
import { InboxMessage, InboxMessageDocument } from './schemas/inbox-message.schema';
import {
  InboxMessageView,
  InboxScheduledItem,
  InboxSentItem,
  InboxSyncResult,
  InboxThreadDetail,
  InboxThreadSummary,
} from './types/inbox.types';

@Injectable()
export class InboxService {
  private readonly logger = new Logger(InboxService.name);

  constructor(
    @InjectModel(InboxMessage.name)
    private readonly messageModel: Model<InboxMessageDocument>,
    @InjectModel(SenderAccount.name)
    private readonly senderModel: Model<SenderAccountDocument>,
    @InjectModel(Contact.name)
    private readonly contactModel: Model<ContactDocument>,
    private readonly secretsService: SenderAccountSecretsService,
    private readonly aiService: AiReplyService,
    private readonly workspacesService: WorkspacesService,
    @InjectQueue(INBOX_QUEUE_NAME)
    private readonly queue: Queue,
  ) {}

  aiStatus(): { enabled: boolean } {
    return { enabled: this.aiService.enabled };
  }

  /**
   * Registers the repeatable background sync so replies are captured
   * automatically — no one has to press "Sync". Idempotent (upsert).
   */
  async ensureScheduler(): Promise<void> {
    const everyMs = INBOX_CONFIG.syncIntervalMinutes * 60_000;
    await this.queue.upsertJobScheduler(
      'inbox-sync-scheduler',
      { every: everyMs },
      { name: INBOX_JOB_NAMES.SYNC, data: {} },
    );
  }

  /** Background sync across every workspace's connected mailboxes. */
  async syncAllMailboxes(): Promise<InboxSyncResult> {
    const mailboxes = await this.loadImapMailboxes({});
    return this.runSync(mailboxes);
  }

  /**
   * Pulls new prospect replies from every connected mailbox in the workspace and
   * stores the ones we haven't seen. Per-mailbox failures are isolated so one bad
   * inbox never blocks the rest.
   */
  async syncReplies(authUser: AuthUser): Promise<InboxSyncResult> {
    const workspaceId = this.resolveWorkspaceId(authUser);
    const mailboxes = await this.loadImapMailboxes({ workspaceId });
    return this.runSync(mailboxes);
  }

  /** Loads the EMAIL mailboxes that have IMAP configured (+ the IMAP secret). */
  private loadImapMailboxes(
    extraFilter: Record<string, unknown>,
  ): Promise<SenderAccountDocument[]> {
    return this.senderModel
      .find({
        ...extraFilter,
        channelType: SenderChannelType.EMAIL,
        'imap.imapHost': { $exists: true, $ne: null },
      })
      .select('+secrets.imapPassEncrypted')
      .exec();
  }

  /** Runs the fetch+store sync over a set of mailboxes, isolating failures. */
  private async runSync(mailboxes: SenderAccountDocument[]): Promise<InboxSyncResult> {
    let mailboxesChecked = 0;
    let mailboxesFailed = 0;
    let newMessages = 0;

    for (const mailbox of mailboxes) {
      if (!mailbox.imap?.imapHost || !mailbox.secrets?.imapPassEncrypted) {
        continue;
      }
      mailboxesChecked += 1;
      try {
        newMessages += await this.syncMailboxDoc(mailbox);
      } catch (error) {
        mailboxesFailed += 1;
        this.logger.warn(
          `Inbox sync failed for mailbox ${String(mailbox._id)}: ${
            error instanceof Error ? error.message : 'unknown error'
          }`,
        );
      }
    }

    return { mailboxesChecked, mailboxesFailed, newMessages };
  }

  /** Syncs one mailbox into its own workspace; returns how many were new. */
  private async syncMailboxDoc(mailbox: SenderAccountDocument): Promise<number> {
    const pass = this.secretsService.decrypt(mailbox.secrets!.imapPassEncrypted!);
    const replies = await fetchReplies({
      host: mailbox.imap!.imapHost,
      port: mailbox.imap!.imapPort ?? 993,
      secure: mailbox.imap!.imapSecure ?? true,
      user: mailbox.imap!.imapUser ?? '',
      pass,
      sinceDays: INBOX_CONFIG.syncLookbackDays,
      max: INBOX_CONFIG.syncMaxPerMailbox,
      timeoutMs: INBOX_CONFIG.imapTimeoutMs,
    });

    const ownEmail = (mailbox.email?.email ?? '').toLowerCase();
    let newMessages = 0;
    for (const reply of replies) {
      // Skip our own outgoing copies that may sit in the inbox.
      if (!reply.fromAddress || reply.fromAddress === ownEmail) {
        continue;
      }
      const stored = await this.storeIncoming(mailbox.workspaceId, mailbox, reply);
      if (stored) {
        newMessages += 1;
      }
    }
    return newMessages;
  }

  /** Stores one incoming reply; returns false when it was a duplicate. */
  private async storeIncoming(
    workspaceId: Types.ObjectId,
    mailbox: SenderAccountDocument,
    reply: {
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
    },
  ): Promise<boolean> {
    // Dedupe by Message-ID when present.
    if (reply.messageId) {
      const exists = await this.messageModel.exists({
        workspaceId,
        senderAccountId: mailbox._id,
        messageId: reply.messageId,
      });
      if (exists) {
        return false;
      }
    }

    const contact = await this.contactModel
      .findOne({ workspaceId, emailNormalized: reply.fromAddress })
      .select('_id')
      .exec();

    const htmlBody = reply.html && isHtmlContent(reply.html) ? reply.html : null;
    let textBody = normalizeInboxText(reply.text);
    if (!textBody.trim() && htmlBody) textBody = htmlToPlainText(htmlBody);
    if (!textBody.trim() && !htmlBody) textBody = 'This message has no text content.';

    try {
      await this.messageModel.create({
        workspaceId,
        senderAccountId: mailbox._id,
        direction: MessageDirection.INCOMING,
        threadId: this.threadKey(reply.subject, reply.fromAddress),
        messageId: reply.messageId,
        inReplyTo: reply.inReplyTo,
        references: reply.references,
        prospectEmail: reply.fromAddress,
        prospectName: reply.fromName,
        fromAddress: reply.fromAddress,
        fromName: reply.fromName,
        toAddress: reply.toAddress,
        subject: reply.subject,
        textBody,
        htmlBody,
        snippet: this.makeSnippet(textBody),
        receivedAt: reply.date,
        read: false,
        contactId: contact?._id ?? null,
      });
      return true;
    } catch (error) {
      // Unique-index race on Message-ID → treat as duplicate, not an error.
      if (this.isDuplicateKeyError(error)) {
        return false;
      }
      throw error;
    }
  }

  /** Lists conversations, newest activity first. */
  async listThreads(authUser: AuthUser, dto: ListThreadsDto): Promise<InboxThreadSummary[]> {
    const workspaceId = this.resolveWorkspaceId(authUser);
    const limit = dto.limit ?? 100;
    const visibleSenderIds = await this.visibleSenderIds(workspaceId, authUser);
    if (visibleSenderIds && visibleSenderIds.length === 0) return [];

    const match: Record<string, unknown> = {
      workspaceId,
      direction: MessageDirection.INCOMING,
    };
    if (visibleSenderIds) match.senderAccountId = { $in: visibleSenderIds };
    if (dto.search) {
      const rx = new RegExp(escapeRegExp(dto.search), 'i');
      match.$or = [{ prospectEmail: rx }, { subject: rx }, { prospectName: rx }];
    }

    const pipeline: PipelineStage[] = [
      { $match: match },
      { $sort: { receivedAt: 1 } },
      {
        $group: {
          _id: '$threadId',
          prospectEmail: { $last: '$prospectEmail' },
          prospectName: { $max: '$prospectName' },
          subject: { $first: '$subject' },
          snippet: { $last: '$snippet' },
          lastAt: { $last: '$receivedAt' },
          messageCount: { $sum: 1 },
          unreadCount: {
            $sum: {
              $cond: [
                { $and: [{ $eq: ['$direction', 'incoming'] }, { $eq: ['$read', false] }] },
                1,
                0,
              ],
            },
          },
          contactId: { $last: '$contactId' },
          senderAccountId: { $last: '$senderAccountId' },
        },
      },
    ];

    if (dto.filter === ThreadFilter.UNREAD) {
      pipeline.push({ $match: { unreadCount: { $gt: 0 } } });
    }

    pipeline.push({ $sort: { lastAt: -1 } }, { $limit: limit });

    const rows = await this.messageModel.aggregate(pipeline).exec();

    return rows.map((row) => ({
      threadId: String(row._id),
      prospectEmail: row.prospectEmail ?? '',
      prospectName: row.prospectName ?? '',
      subject: row.subject ?? '',
      snippet: this.makeSnippet(row.snippet ?? ''),
      lastAt: toIso(row.lastAt),
      unreadCount: row.unreadCount ?? 0,
      messageCount: row.messageCount ?? 0,
      contactId: row.contactId ? String(row.contactId) : null,
      senderAccountId: row.senderAccountId ? String(row.senderAccountId) : '',
    }));
  }

  /** Lists outgoing messages (replies + composed), newest first — the Sent folder. */
  async listSent(authUser: AuthUser, limit = 100): Promise<InboxSentItem[]> {
    const workspaceId = this.resolveWorkspaceId(authUser);
    const safeLimit = Math.min(Math.max(Math.trunc(limit) || 100, 1), 200);
    const visibleSenderIds = await this.visibleSenderIds(workspaceId, authUser);
    if (visibleSenderIds && visibleSenderIds.length === 0) return [];

    const filter: Record<string, unknown> = {
      workspaceId,
      direction: MessageDirection.OUTGOING,
      scheduledFor: null,
    };
    if (visibleSenderIds) filter.senderAccountId = { $in: visibleSenderIds };
    const messages = await this.messageModel
      .find(filter)
      .sort({ receivedAt: -1 })
      .limit(safeLimit)
      .exec();

    return messages.map((m) => ({
      id: String(m._id),
      threadId: m.threadId,
      toAddress: m.toAddress,
      toName: m.prospectName ?? '',
      subject: m.subject,
      snippet: this.makeSnippet(m.snippet),
      sentAt: toIso(m.receivedAt),
      aiGenerated: m.aiGenerated,
      senderAccountId: String(m.senderAccountId),
    }));
  }

  /** Returns one conversation and marks its incoming messages read. */
  async getThread(authUser: AuthUser, threadId: string): Promise<InboxThreadDetail> {
    const workspaceId = this.resolveWorkspaceId(authUser);
    const visibleSenderIds = await this.visibleSenderIds(workspaceId, authUser);
    if (visibleSenderIds && visibleSenderIds.length === 0) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'INBOX_THREAD_NOT_FOUND',
        'Conversation not found.',
      );
    }
    const filter: Record<string, unknown> = { workspaceId, threadId };
    if (visibleSenderIds) filter.senderAccountId = { $in: visibleSenderIds };
    const messages = await this.messageModel.find(filter).sort({ receivedAt: 1 }).exec();

    if (messages.length === 0) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'INBOX_THREAD_NOT_FOUND',
        'Conversation not found.',
      );
    }

    await this.messageModel
      .updateMany(
        { workspaceId, threadId, direction: MessageDirection.INCOMING, read: false },
        { $set: { read: true } },
      )
      .exec();

    const incoming = messages.find((m) => m.direction === MessageDirection.INCOMING) ?? messages[0];

    return {
      threadId,
      prospectEmail: incoming.prospectEmail,
      prospectName: incoming.prospectName,
      subject: incoming.subject,
      senderAccountId: String(incoming.senderAccountId),
      contactId: incoming.contactId ? String(incoming.contactId) : null,
      messages: messages.map((m) => this.toView(m)),
    };
  }

  /** Sends a reply from the mailbox that received the thread, over SMTP. */
  async sendReply(authUser: AuthUser, dto: ReplyDto): Promise<InboxMessageView> {
    const workspaceId = this.resolveWorkspaceId(authUser);
    const visibleSenderIds = await this.visibleSenderIds(workspaceId, authUser);
    const incomingFilter: Record<string, unknown> = {
      workspaceId,
      threadId: dto.threadId,
      direction: MessageDirection.INCOMING,
    };
    if (visibleSenderIds) incomingFilter.senderAccountId = { $in: visibleSenderIds };

    const lastIncoming = await this.messageModel
      .findOne(incomingFilter)
      .sort({ receivedAt: -1 })
      .exec();

    if (!lastIncoming) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'INBOX_THREAD_NOT_FOUND',
        'No prospect message found to reply to.',
      );
    }

    const mailbox = await this.senderModel
      .findOne({ _id: lastIncoming.senderAccountId, workspaceId })
      .select('+secrets.smtpPassEncrypted')
      .exec();

    if (!mailbox?.email?.smtpHost || !mailbox.secrets?.smtpPassEncrypted) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'MAILBOX_SMTP_MISSING',
        'The mailbox for this conversation has no SMTP configuration.',
      );
    }

    const pass = this.secretsService.decrypt(mailbox.secrets.smtpPassEncrypted);
    const port = mailbox.email.smtpPort ?? 587;
    const transporter = createTransport({
      host: mailbox.email.smtpHost,
      port,
      secure: mailbox.email.secure ?? port === 465,
      auth: { user: mailbox.email.smtpUser ?? mailbox.email.email, pass },
    });

    const fromName = mailbox.name || mailbox.email.email;
    const subject = this.replySubject(lastIncoming.subject);
    const references = [...lastIncoming.references];
    if (lastIncoming.messageId) {
      references.push(lastIncoming.messageId);
    }

    try {
      await transporter.sendMail({
        from: `"${fromName}" <${mailbox.email.email}>`,
        to: lastIncoming.prospectEmail,
        subject,
        text: dto.body,
        headers: {
          ...(lastIncoming.messageId ? { 'In-Reply-To': lastIncoming.messageId } : {}),
          ...(references.length ? { References: references.join(' ') } : {}),
        },
      });
    } catch (error) {
      throw new AppException(
        HttpStatus.BAD_GATEWAY,
        'INBOX_SEND_FAILED',
        `Could not send the reply: ${error instanceof Error ? error.message : 'SMTP error'}`,
      );
    } finally {
      transporter.close();
    }

    const stored = await this.messageModel.create({
      workspaceId,
      senderAccountId: mailbox._id,
      direction: MessageDirection.OUTGOING,
      threadId: dto.threadId,
      messageId: null,
      inReplyTo: lastIncoming.messageId,
      references,
      prospectEmail: lastIncoming.prospectEmail,
      prospectName: lastIncoming.prospectName,
      fromAddress: mailbox.email.email,
      fromName,
      toAddress: lastIncoming.prospectEmail,
      subject,
      textBody: dto.body,
      snippet: this.makeSnippet(dto.body),
      receivedAt: new Date(),
      read: true,
      contactId: lastIncoming.contactId,
      aiGenerated: dto.aiGenerated ?? false,
    });

    return this.toView(stored);
  }

  /** Starts a brand-new conversation from a connected mailbox (not a reply). */
  async composeMessage(authUser: AuthUser, dto: ComposeDto): Promise<InboxMessageView> {
    const workspaceId = this.resolveWorkspaceId(authUser);
    const visibleSenderIds = await this.visibleSenderIds(workspaceId, authUser);
    if (visibleSenderIds && !visibleSenderIds.some((id) => id.toString() === dto.senderAccountId)) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'SENDER_ACCOUNT_NOT_FOUND',
        'Sender account not found.',
      );
    }

    const mailbox = await this.senderModel
      .findOne({
        _id: dto.senderAccountId,
        workspaceId,
        channelType: SenderChannelType.EMAIL,
      })
      .select('+secrets.smtpPassEncrypted')
      .exec();

    if (!mailbox?.email?.smtpHost || !mailbox.secrets?.smtpPassEncrypted) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'MAILBOX_SMTP_MISSING',
        'The selected mailbox has no SMTP configuration.',
      );
    }

    const fromName = mailbox.name || mailbox.email.email;
    const toAddress = dto.to.trim().toLowerCase();
    const subject = dto.subject.trim() || '(no subject)';
    const threadId = this.threadKey(subject, toAddress);

    const scheduledFor = dto.scheduledFor ? new Date(dto.scheduledFor) : null;
    const isFuture = scheduledFor !== null && scheduledFor.getTime() > Date.now();

    if (!isFuture) {
      await this.sendSmtp(mailbox, toAddress, subject, dto.body);
    }

    const stored = await this.messageModel.create({
      workspaceId,
      senderAccountId: mailbox._id,
      direction: MessageDirection.OUTGOING,
      threadId,
      messageId: null,
      inReplyTo: null,
      references: [],
      prospectEmail: toAddress,
      prospectName: '',
      fromAddress: mailbox.email.email,
      fromName,
      toAddress,
      subject,
      textBody: dto.body,
      snippet: this.makeSnippet(dto.body),
      // A pending scheduled message stores its due time here until it is sent.
      receivedAt: isFuture && scheduledFor ? scheduledFor : new Date(),
      read: true,
      contactId: null,
      aiGenerated: false,
      scheduledFor: isFuture ? scheduledFor : null,
    });

    if (isFuture && scheduledFor) {
      await this.queue.add(
        INBOX_JOB_NAMES.SEND_SCHEDULED,
        { messageId: String(stored._id) },
        { delay: Math.max(0, scheduledFor.getTime() - Date.now()), jobId: `scheduled-${String(stored._id)}` },
      );
    }

    return this.toView(stored);
  }

  /** Lists messages scheduled for later (not yet sent), soonest first. */
  async listScheduled(authUser: AuthUser): Promise<InboxScheduledItem[]> {
    const workspaceId = this.resolveWorkspaceId(authUser);
    const visibleSenderIds = await this.visibleSenderIds(workspaceId, authUser);
    if (visibleSenderIds && visibleSenderIds.length === 0) return [];

    const filter: Record<string, unknown> = {
      workspaceId,
      direction: MessageDirection.OUTGOING,
      scheduledFor: { $ne: null },
    };
    if (visibleSenderIds) filter.senderAccountId = { $in: visibleSenderIds };
    const rows = await this.messageModel
      .find(filter)
      .sort({ scheduledFor: 1 })
      .limit(200)
      .exec();

    return rows.map((m) => ({
      id: String(m._id),
      threadId: m.threadId,
      toAddress: m.toAddress,
      subject: m.subject,
      snippet: this.makeSnippet(m.snippet),
      scheduledFor: toIso(m.scheduledFor ?? undefined),
      senderAccountId: String(m.senderAccountId),
    }));
  }

  /** Cancels a scheduled message that has not been sent yet. */
  async cancelScheduled(authUser: AuthUser, id: string): Promise<{ cancelled: true }> {
    const workspaceId = this.resolveWorkspaceId(authUser);
    const visibleSenderIds = await this.visibleSenderIds(workspaceId, authUser);
    if (!Types.ObjectId.isValid(id)) {
      throw new AppException(HttpStatus.NOT_FOUND, 'INBOX_SCHEDULED_NOT_FOUND', 'Scheduled message not found.');
    }
    const filter: Record<string, unknown> = {
      _id: new Types.ObjectId(id),
      workspaceId,
      direction: MessageDirection.OUTGOING,
      scheduledFor: { $ne: null },
    };
    if (visibleSenderIds) filter.senderAccountId = { $in: visibleSenderIds };
    const doc = await this.messageModel.findOneAndDelete(filter).exec();
    if (!doc) {
      throw new AppException(HttpStatus.NOT_FOUND, 'INBOX_SCHEDULED_NOT_FOUND', 'Scheduled message not found.');
    }
    try {
      await this.queue.remove(`scheduled-${id}`);
    } catch {
      // The delayed job may already be running or gone; the doc check below guards.
    }
    return { cancelled: true };
  }

  /**
   * Sends a scheduled message that has come due. Called by the inbox queue
   * worker; safe to retry because the doc is only sent while scheduledFor is set.
   */
  async sendScheduledMessage(messageId: string): Promise<void> {
    if (!Types.ObjectId.isValid(messageId)) return;
    const doc = await this.messageModel
      .findById(new Types.ObjectId(messageId))
      .exec();
    if (!doc || !doc.scheduledFor) return;

    const mailbox = await this.senderModel
      .findOne({ _id: doc.senderAccountId, workspaceId: doc.workspaceId })
      .select('+secrets.smtpPassEncrypted')
      .exec();
    if (!mailbox?.email?.smtpHost || !mailbox.secrets?.smtpPassEncrypted) {
      this.logger.warn(`Scheduled message ${messageId} cannot be sent: mailbox has no SMTP.`);
      return;
    }

    await this.sendSmtp(mailbox, doc.toAddress, doc.subject, doc.textBody);

    await this.messageModel
      .updateOne({ _id: doc._id, scheduledFor: { $ne: null } }, { $set: { scheduledFor: null, receivedAt: new Date() } })
      .exec();
  }

  /** Sends one plain-text message over the mailbox's SMTP settings. */
  private async sendSmtp(
    mailbox: SenderAccountDocument,
    to: string,
    subject: string,
    body: string,
  ): Promise<void> {
    if (!mailbox.email) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'MAILBOX_SMTP_MISSING',
        'The selected mailbox has no SMTP configuration.',
      );
    }
    const pass = this.secretsService.decrypt(mailbox.secrets!.smtpPassEncrypted!);
    const port = mailbox.email.smtpPort ?? 587;
    const transporter = createTransport({
      host: mailbox.email.smtpHost,
      port,
      secure: mailbox.email.secure ?? port === 465,
      auth: { user: mailbox.email.smtpUser ?? mailbox.email.email, pass },
    });
    const fromName = mailbox.name || mailbox.email.email;
    try {
      await transporter.sendMail({
        from: `"${fromName}" <${mailbox.email.email}>`,
        to,
        subject,
        text: body,
      });
    } catch (error) {
      throw new AppException(
        HttpStatus.BAD_GATEWAY,
        'INBOX_SEND_FAILED',
        `Could not send the message: ${error instanceof Error ? error.message : 'SMTP error'}`,
      );
    } finally {
      transporter.close();
    }
  }

  /** Drafts an AI reply suggestion for a thread (never sends it). */
  async suggestReply(authUser: AuthUser, dto: SuggestReplyDto): Promise<{ suggestion: string }> {
    const workspaceId = this.resolveWorkspaceId(authUser);
    const visibleSenderIds = await this.visibleSenderIds(workspaceId, authUser);
    const filter: Record<string, unknown> = { workspaceId, threadId: dto.threadId };
    if (visibleSenderIds) filter.senderAccountId = { $in: visibleSenderIds };
    const messages = await this.messageModel.find(filter).sort({ receivedAt: 1 }).exec();

    if (messages.length === 0) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'INBOX_THREAD_NOT_FOUND',
        'Conversation not found.',
      );
    }

    const turns: AiThreadTurn[] = messages
      .filter((m) => m.textBody.trim().length > 0)
      .map((m) => ({
        role: m.direction === MessageDirection.INCOMING ? 'prospect' : 'us',
        text: normalizeInboxText(m.textBody).slice(0, 2_000),
      }));

    const suggestion = await this.aiService.suggestReply({
      subject: messages[0].subject,
      turns,
      instruction: dto.instruction,
    });

    return { suggestion };
  }

  private toView(message: InboxMessageDocument): InboxMessageView {
    const rawText = message.textBody ?? '';
    const text = normalizeInboxText(rawText);
    const html =
      message.htmlBody && isHtmlContent(message.htmlBody)
        ? message.htmlBody
        : isHtmlContent(rawText)
          ? rawText
          : null;

    return {
      id: String(message._id),
      direction: message.direction,
      fromAddress: message.fromAddress,
      fromName: message.fromName,
      toAddress: message.toAddress,
      subject: message.subject,
      text,
      html,
      snippet: this.makeSnippet(message.snippet || text),
      receivedAt: toIso(message.receivedAt),
      read: message.read,
      aiGenerated: message.aiGenerated,
    };
  }

  /** Stable per-conversation key: normalized subject + prospect, hashed. */
  private threadKey(subject: string, prospectEmail: string): string {
    const normalizedSubject = this.normalizeSubject(subject);
    return createHash('sha1')
      .update(`${prospectEmail.toLowerCase()}::${normalizedSubject}`)
      .digest('hex');
  }

  private normalizeSubject(subject: string): string {
    return (subject ?? '')
      .replace(/^(\s*(re|fwd?|aw|wg)\s*:\s*)+/i, '')
      .trim()
      .toLowerCase();
  }

  private replySubject(subject: string): string {
    const base = (subject ?? '').trim();
    return /^re\s*:/i.test(base) ? base : `Re: ${base}`;
  }

  private makeSnippet(text: string): string {
    const clean = normalizeInboxText(text).replace(/\s+/g, ' ').trim();
    return clean.length > INBOX_CONFIG.snippetLength
      ? `${clean.slice(0, INBOX_CONFIG.snippetLength)}…`
      : clean;
  }

  private isDuplicateKeyError(error: unknown): boolean {
    return (
      typeof error === 'object' && error !== null && (error as { code?: number }).code === 11000
    );
  }

  private resolveWorkspaceId(authUser: AuthUser): Types.ObjectId {
    const workspaceId = authUser.workspaceId;
    if (!workspaceId || !Types.ObjectId.isValid(workspaceId)) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'WORKSPACE_CONTEXT_REQUIRED',
        'A valid workspace context is required.',
      );
    }
    return new Types.ObjectId(workspaceId);
  }

  private async visibleSenderIds(
    workspaceId: Types.ObjectId,
    authUser: AuthUser,
  ): Promise<Types.ObjectId[] | null> {
    const access = await this.workspacesService.getUserDataAccess(workspaceId.toString(), authUser);
    if (access.dataAccess.inbox === 'all') return null;
    const filter: Record<string, unknown> = { workspaceId };
    appendOwnerScope(filter, access.dataAccess.inbox, authUser.sub);
    const rows = await this.senderModel.find(filter).select('_id').lean().exec();
    return rows.map((row) => row._id as Types.ObjectId);
  }
}

function toIso(value: Date | string | undefined): string {
  if (!value) {
    return new Date().toISOString();
  }
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
