import { AuditService } from '../audit/audit.service';
import { ActivityLogLevel, ActivityLogSource } from '../audit/schemas/activity-log.schema';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Transporter, createTransport } from 'nodemailer';
import { Model, Types } from 'mongoose';
import { AppException } from '../../common/exceptions/app.exception';
import {
  BALANCED_CAMPAIGN_SENDING_LIMITS,
  CAMPAIGN_STOP_REASON_DAILY_LIMIT,
  CampaignChannel,
  CampaignSendingProfile,
  DAILY_LIMIT_FAILURE_PATTERN,
  CampaignRecipientStatus,
  CampaignStatus,
} from '../campaigns/constants/campaign.enums';
import {
  CampaignRecipient,
  CampaignRecipientDocument,
} from '../campaigns/schemas/campaign-recipient.schema';
import { Campaign, CampaignDocument } from '../campaigns/schemas/campaign.schema';
import { PriorityCampaignService } from '../campaigns/priority/priority-campaign.service';
import { resolveEmailPreset, sendingProfileDay } from '../campaigns/campaign-sending-profile.utils';
import { Contact, ContactDocument } from '../contacts/schemas/contact.schema';
import { ContactSubscriptionStatus } from '../contacts/constants/contact.enums';
import {
  SenderAccountStatus,
  SenderChannelType,
} from '../sender-accounts/constants/sender-account.enums';
import {
  SenderAccount,
  SenderAccountDocument,
} from '../sender-accounts/schemas/sender-account.schema';
import { SenderAccountSecretsService } from '../sender-accounts/sender-account-secrets.service';
import { SuppressionChannel } from '../suppression/constants/suppression.enums';
import { SuppressionService } from '../suppression/suppression.service';
import { TemplateChannelType } from '../templates/constants/template.enums';
import { Template, TemplateDocument } from '../templates/schemas/template.schema';
import { TrackingLinkService } from '../tracking/tracking-link.service';
import { EmailFailureCategory, EmailSendEventType } from './constants/email.enums';
import { classifyEmailFailure, EmailFailureClassification } from './email-failure.utils';
import {
  injectEmailTrackingPlaceholders,
  renderEmailTemplateWithContact,
} from './email-template.utils';
import { SendEvent } from './schemas/send-event.schema';
import { WorkspaceSettings } from '../settings/schemas/workspace-settings.schema';
import { InboxMessage } from '../inbox/schemas/inbox-message.schema';
import { MessageDirection } from '../inbox/constants/inbox.enums';
import { isHtmlContent, normalizeInboxText } from '../inbox/inbox-content.utils';
import { createHash } from 'crypto';

export interface EmailSendWorkerInput {
  campaignId: string;
  campaignRecipientId: string;
  senderAccountId: string;
  contactId: string;
  queuedAt?: number;
}

export type EmailSendProcessOutcome =
  | { type: 'success' }
  | { type: 'retryable_failure'; message: string }
  | { type: 'permanent_failure'; message: string }
  | {
      type: 'rate_limited';
      reason: 'hourly' | 'daily' | 'circuit_breaker';
      message: string;
      campaignId: string;
      workspaceId: string;
      resumeAt: string;
    }
  | { type: 'suppressed' }
  | { type: 'noop' };

export interface EmailSendAttemptContext {
  attempt: number;
  maxAttempts: number;
}

interface EmailSendContext {
  workspaceId: Types.ObjectId;
  campaign: CampaignDocument;
  recipient: CampaignRecipientDocument;
  senderAccount: SenderAccountDocument;
  template: TemplateDocument;
  contact: ContactDocument;
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly limitResetDelayMs =
    Math.max(1, Number(process.env.CAMPAIGN_LIMIT_RESET_DELAY_MINUTES ?? 24 * 60)) * 60 * 1000;

  private readonly transporters = new Map<string, Transporter>();
  private readonly activeSenderLocks = new Set<string>();
  private readonly consecutiveFailures = new Map<string, number>();

  constructor(
    @InjectModel(Campaign.name)
    private readonly campaignModel: Model<Campaign>,
    @InjectModel(CampaignRecipient.name)
    private readonly campaignRecipientModel: Model<CampaignRecipient>,
    @InjectModel(SenderAccount.name)
    private readonly senderAccountModel: Model<SenderAccount>,
    @InjectModel(Template.name)
    private readonly templateModel: Model<Template>,
    @InjectModel(Contact.name)
    private readonly contactModel: Model<Contact>,
    @InjectModel(SendEvent.name)
    private readonly sendEventModel: Model<SendEvent>,
    @InjectModel(WorkspaceSettings.name)
    private readonly workspaceSettingsModel: Model<WorkspaceSettings>,
    @InjectModel(InboxMessage.name)
    private readonly inboxMessageModel: Model<InboxMessage>,
    private readonly senderAccountSecretsService: SenderAccountSecretsService,
    private readonly suppressionService: SuppressionService,
    private readonly trackingLinkService: TrackingLinkService,
    private readonly auditService: AuditService,
    private readonly priorityCampaignService: PriorityCampaignService,
  ) {}

  health(): { module: string; status: string; next: string } {
    return {
      module: 'email',
      status: 'ready',
      next: 'Email send worker engine is active.',
    };
  }

  async processSendJob(
    input: EmailSendWorkerInput,
    ctx: EmailSendAttemptContext,
  ): Promise<EmailSendProcessOutcome> {
    const context = await this.loadContext(input);
    if (!context) return { type: 'noop' };

    if (context.campaign.status !== CampaignStatus.RUNNING) {
      if (
        context.campaign.status === CampaignStatus.CANCELLED ||
        context.campaign.status === CampaignStatus.COMPLETED
      ) {
        await this.recordSendEvent({
          context,
          eventType: EmailSendEventType.SEND_FAILED_PERMANENT,
          failureCategory: EmailFailureCategory.PERMANENT,
          failureCode: 'CAMPAIGN_NOT_SENDABLE',
          failureMessage: 'Campaign is not in sendable state',
          attempt: ctx.attempt,
          maxAttempts: ctx.maxAttempts,
        });
      } else if (context.campaign.status === CampaignStatus.PAUSED) {
        await this.campaignRecipientModel
          .updateOne(
            {
              _id: context.recipient._id,
              status: {
                $in: [
                  CampaignRecipientStatus.PENDING,
                  CampaignRecipientStatus.QUEUED,
                  CampaignRecipientStatus.SENDING,
                ],
              },
            },
            {
              $set: {
                status: CampaignRecipientStatus.PENDING,
                failureReason: '',
              },
            },
          )
          .exec();
      }
      return { type: 'noop' };
    }

    if (
      context.recipient.status === CampaignRecipientStatus.SENT ||
      context.recipient.status === CampaignRecipientStatus.CANCELLED
    ) {
      return { type: 'noop' };
    }

    const senderIdStr = context.senderAccount._id.toString();

    // 1. Concurrency Locks
    // - In-memory lock check
    if (this.activeSenderLocks.has(senderIdStr)) {
      return {
        type: 'retryable_failure',
        message: `Concurrency lock active: Sender account ${context.senderAccount.email?.email} is busy sending (in-memory lock).`,
      };
    }

    // - DB-level lock check
    const thirtySecondsAgo = new Date(Date.now() - 30 * 1000);
    const dbLockActive = await this.campaignRecipientModel
      .exists({
        senderAccountId: context.senderAccount._id,
        status: CampaignRecipientStatus.SENDING,
        _id: { $ne: context.recipient._id },
        lastAttemptAt: { $gt: thirtySecondsAgo },
      })
      .exec();

    if (dbLockActive) {
      return {
        type: 'retryable_failure',
        message: `Concurrency lock active: Sender account ${context.senderAccount.email?.email} is busy sending (DB-level lock).`,
      };
    }

    // Acquire in-memory lock
    this.activeSenderLocks.add(senderIdStr);

    try {
      // 2. Application-Level Limit Checks
      const limitExceeded = await this.checkLimitsAndPauseIfNeeded(context);
      if (limitExceeded) {
        return {
          type: 'rate_limited',
          reason: limitExceeded.reason,
          message: limitExceeded.message,
          campaignId: context.campaign._id.toString(),
          workspaceId: context.workspaceId.toString(),
          resumeAt: limitExceeded.resumeAt.toISOString(),
        };
      }

      await this.recordSendEvent({
        context,
        eventType: EmailSendEventType.SEND_ATTEMPT,
        attempt: ctx.attempt,
        maxAttempts: ctx.maxAttempts,
      });

      const suppression = await this.suppressionService.checkSuppression(
        context.workspaceId.toString(),
        SuppressionChannel.EMAIL,
        {
          contactId: context.contact._id.toString(),
          email: context.contact.email ?? null,
        },
      );

      if (suppression.suppressed) {
        await this.markRecipientSuppressed(context);
        await this.recordSendEvent({
          context,
          eventType: EmailSendEventType.SEND_SKIPPED_SUPPRESSED,
          failureCategory: EmailFailureCategory.PERMANENT,
          failureCode: 'SUPPRESSED',
          failureMessage: 'Contact is in suppression list for email',
          attempt: ctx.attempt,
          maxAttempts: ctx.maxAttempts,
        });
        return { type: 'suppressed' };
      }

      if (context.contact.subscriptionStatus === ContactSubscriptionStatus.UNSUBSCRIBED) {
        await this.markRecipientSuppressed(context);
        await this.recordSendEvent({
          context,
          eventType: EmailSendEventType.SEND_SKIPPED_SUPPRESSED,
          failureCategory: EmailFailureCategory.PERMANENT,
          failureCode: 'CONTACT_UNSUBSCRIBED',
          failureMessage: 'Contact has unsubscribed from email',
          attempt: ctx.attempt,
          maxAttempts: ctx.maxAttempts,
        });
        return { type: 'suppressed' };
      }

      const updateResult = await this.campaignRecipientModel
        .updateOne(
          {
            _id: context.recipient._id,
            status: { $in: [CampaignRecipientStatus.QUEUED, CampaignRecipientStatus.SENDING] },
          },
          {
            $set: {
              status: CampaignRecipientStatus.SENDING,
              failureReason: '',
              lastAttemptAt: new Date(),
            },
          },
        )
        .exec();

      if (updateResult.modifiedCount === 0) {
        return { type: 'noop' };
      }

      try {
        const transporter = this.createTransporter(context.senderAccount);
        const unsubscribeUrl = this.trackingLinkService.generateUnsubscribeUrl(
          {
            campaignId: context.campaign._id.toString(),
            campaignRecipientId: context.recipient._id.toString(),
            contactId: context.contact._id.toString(),
          },
          context.campaign.trackingBaseUrl,
        );
        const rendered = this.renderTemplate({
          template: context.template,
          contact: context.contact,
          campaign: { id: context.campaign._id.toString(), name: context.campaign.name },
          unsubscribeUrl,
        });
        const withTrackingPlaceholders = injectEmailTrackingPlaceholders({
          html: rendered.html,
          text: rendered.text,
          trackOpens: context.campaign.trackOpens,
          trackClicks: context.campaign.trackClicks,
          unsubscribeUrl,
        });
        const tracked = this.trackingLinkService.applyTrackingToEmailContent({
          html: withTrackingPlaceholders.html,
          text: withTrackingPlaceholders.text,
          trackOpens: context.campaign.trackOpens,
          trackClicks: context.campaign.trackClicks,
          campaignId: context.campaign._id.toString(),
          campaignRecipientId: context.recipient._id.toString(),
          contactId: context.contact._id.toString(),
          trackingBaseUrl: context.campaign.trackingBaseUrl,
          unsubscribeUrl,
        });
        const trackingDiagnostics = {
          opensEnabled: context.campaign.trackOpens,
          clicksEnabled: context.campaign.trackClicks,
          openPixelInjected: Boolean(
            tracked.openPixelUrl && tracked.html.includes(tracked.openPixelUrl),
          ),
          trackedHtmlLinkCount: this.countTrackedLinks(tracked.html),
          trackedTextLinkCount: this.countTrackedLinks(tracked.text),
        };

        const sendResult = await transporter.sendMail({
          from: this.buildFromAddress(context.senderAccount),
          to: context.contact.email as string,
          subject: rendered.subject,
          html: tracked.html,
          text: tracked.text,
          headers: {
            'X-Campaign-Id': context.campaign._id.toString(),
            'X-Campaign-Recipient-Id': context.recipient._id.toString(),
            'X-Contact-Id': context.contact._id.toString(),
            'X-Sender-Account-Id': context.senderAccount._id.toString(),
          },
        });

        const updateSentResult = await this.campaignRecipientModel
          .updateOne(
            {
              _id: context.recipient._id,
              status: CampaignRecipientStatus.SENDING,
            },
            {
              $set: {
                status: CampaignRecipientStatus.SENT,
                sentAt: new Date(),
                providerMessageId: sendResult.messageId ?? null,
                failedAt: null,
                failureReason: '',
              },
            },
          )
          .exec();

        if (updateSentResult.modifiedCount === 0) {
          return { type: 'noop' };
        }

        await this.campaignModel
          .updateOne(
            { _id: context.campaign._id },
            {
              $inc: {
                'stats.sentRecipients': 1,
                'stats.queuedRecipients': -1,
              },
            },
          )
          .exec();

        await this.tryMarkCampaignCompleted(context.campaign._id);

        await this.recordSendEvent({
          context,
          eventType: EmailSendEventType.SEND_SUCCESS,
          providerMessageId: sendResult.messageId ?? null,
          attempt: ctx.attempt,
          maxAttempts: ctx.maxAttempts,
          metadata: {
            unresolvedVariables: rendered.unresolvedVariables,
            tracking: trackingDiagnostics,
          },
        });

        // Reset consecutive failures on success
        this.consecutiveFailures.set(context.campaign._id.toString(), 0);

        // Optionally mirror the send into the Mail → Sent folder (best-effort).
        if (context.campaign.mirrorToSentFolder) {
          await this.mirrorSendToSentFolder(
            context,
            rendered.subject,
            rendered.text,
            rendered.html,
            sendResult.messageId ?? null,
          );
        }

        return { type: 'success' };
      } catch (error) {
        const failure = classifyEmailFailure(error);
        const isLimitError = this.isDailyLimitError(failure);
        const retriesRemaining = ctx.attempt < ctx.maxAttempts;

        if (isLimitError) {
          const resumeAt = await this.handleDailyLimitReached(context, failure);

          await this.recordSendEvent({
            context,
            eventType: EmailSendEventType.SEND_FAILED_TEMPORARY,
            failureCategory: EmailFailureCategory.TEMPORARY,
            failureCode: failure.code,
            failureMessage: failure.message,
            smtpResponseCode: failure.smtpResponseCode,
            attempt: ctx.attempt,
            maxAttempts: ctx.maxAttempts,
            hardBounceCandidate: false,
          });

          this.logger.warn(
            `Daily limit reached campaign=${context.campaign._id.toString()} recipient=${context.recipient._id.toString()} resumeAt=${resumeAt.toISOString()}`,
          );

          return {
            type: 'rate_limited',
            reason: 'daily',
            message: `${failure.code}: ${failure.message}`,
            campaignId: context.campaign._id.toString(),
            workspaceId: context.workspaceId.toString(),
            resumeAt: resumeAt.toISOString(),
          };
        }

        // Circuit Breaker System
        const campaignIdStr = context.campaign._id.toString();
        const currentFailures = (this.consecutiveFailures.get(campaignIdStr) ?? 0) + 1;
        this.consecutiveFailures.set(campaignIdStr, currentFailures);

        if (currentFailures >= 3) {
          const cooldownMinutes = 10 + Math.random() * 20; // 10-30 minutes
          const resumeAt = new Date(Date.now() + cooldownMinutes * 60 * 1000);
          await this.triggerCircuitBreaker(context, resumeAt, failure.message);

          this.logger.warn(
            `Circuit breaker triggered: pausing campaign=${campaignIdStr} due to 3 consecutive failures. Last error: ${failure.message}`,
          );

          return {
            type: 'rate_limited',
            reason: 'circuit_breaker',
            message: `Circuit breaker triggered: ${failure.message}`,
            campaignId: context.campaign._id.toString(),
            workspaceId: context.workspaceId.toString(),
            resumeAt: resumeAt.toISOString(),
          };
        }

        if (failure.category === EmailFailureCategory.TEMPORARY && retriesRemaining) {
          await this.campaignRecipientModel
            .updateOne(
              { _id: context.recipient._id },
              {
                $set: {
                  status: CampaignRecipientStatus.QUEUED,
                  providerMessageId: null,
                  failureReason: `${failure.code}: ${failure.message}`,
                  failedAt: null,
                },
              },
            )
            .exec();

          await this.recordSendEvent({
            context,
            eventType: EmailSendEventType.SEND_RETRY_SCHEDULED,
            failureCategory: failure.category,
            failureCode: failure.code,
            failureMessage: failure.message,
            smtpResponseCode: failure.smtpResponseCode,
            attempt: ctx.attempt,
            maxAttempts: ctx.maxAttempts,
            retryScheduled: true,
          });

          return {
            type: 'retryable_failure',
            message: `${failure.code}: ${failure.message}`,
          };
        }

        const eventType =
          failure.category === EmailFailureCategory.TEMPORARY
            ? EmailSendEventType.SEND_FAILED_TEMPORARY
            : EmailSendEventType.SEND_FAILED_PERMANENT;

        await this.campaignRecipientModel
          .updateOne(
            { _id: context.recipient._id },
            {
              $set: {
                status: CampaignRecipientStatus.FAILED,
                providerMessageId: null,
                failureReason: `${failure.code}: ${failure.message}`,
                failedAt: new Date(),
              },
            },
          )
          .exec();

        const incFields: Record<string, number> = {
          'stats.failedRecipients': 1,
          'stats.queuedRecipients': -1,
        };

        await this.campaignModel
          .updateOne({ _id: context.campaign._id }, { $inc: incFields })
          .exec();

        await this.tryMarkCampaignCompleted(context.campaign._id);

        await this.recordSendEvent({
          context,
          eventType,
          failureCategory: failure.category,
          failureCode: failure.code,
          failureMessage: failure.message,
          smtpResponseCode: failure.smtpResponseCode,
          attempt: ctx.attempt,
          maxAttempts: ctx.maxAttempts,
          hardBounceCandidate: failure.hardBounceCandidate,
        });

        this.logger.warn(
          `Email send failed campaignRecipient=${context.recipient._id.toString()} category=${failure.category} code=${failure.code} hardBounceCandidate=${failure.hardBounceCandidate}`,
        );

        return {
          type: 'permanent_failure',
          message: `${failure.code}: ${failure.message}`,
        };
      }
    } finally {
      this.activeSenderLocks.delete(senderIdStr);
    }
  }

  async markJobAsFailedForNonRetryableError(
    input: EmailSendWorkerInput,
    reason: string,
  ): Promise<void> {
    let campaignId: Types.ObjectId;
    let campaignRecipientId: Types.ObjectId;
    let senderAccountId: Types.ObjectId;
    let contactId: Types.ObjectId;

    try {
      campaignId = this.toObjectId(input.campaignId, 'INVALID_CAMPAIGN_ID');
      campaignRecipientId = this.toObjectId(
        input.campaignRecipientId,
        'INVALID_CAMPAIGN_RECIPIENT_ID',
      );
      senderAccountId = this.toObjectId(input.senderAccountId, 'INVALID_SENDER_ACCOUNT_ID');
      contactId = this.toObjectId(input.contactId, 'INVALID_CONTACT_ID');
    } catch {
      return;
    }

    const failureReason = `SEND_ABORTED: ${reason}`.slice(0, 500);
    const updateResult = await this.campaignRecipientModel
      .updateOne(
        {
          _id: campaignRecipientId,
          campaignId,
          senderAccountId,
          contactId,
          status: {
            $in: [
              CampaignRecipientStatus.PENDING,
              CampaignRecipientStatus.QUEUED,
              CampaignRecipientStatus.SENDING,
            ],
          },
        },
        {
          $set: {
            status: CampaignRecipientStatus.FAILED,
            providerMessageId: null,
            failureReason,
            failedAt: new Date(),
          },
        },
      )
      .exec();

    if (!updateResult.modifiedCount) {
      return;
    }

    await this.campaignModel
      .updateOne(
        { _id: campaignId },
        {
          $inc: {
            'stats.failedRecipients': 1,
            'stats.queuedRecipients': -1,
          },
        },
      )
      .exec();

    await this.tryMarkCampaignCompleted(campaignId);
  }

  private async loadContext(input: EmailSendWorkerInput): Promise<EmailSendContext | null> {
    const campaignId = this.toObjectId(input.campaignId, 'INVALID_CAMPAIGN_ID');
    const campaignRecipientId = this.toObjectId(
      input.campaignRecipientId,
      'INVALID_CAMPAIGN_RECIPIENT_ID',
    );
    const senderAccountId = this.toObjectId(input.senderAccountId, 'INVALID_SENDER_ACCOUNT_ID');
    const contactId = this.toObjectId(input.contactId, 'INVALID_CONTACT_ID');

    const recipient = await this.campaignRecipientModel.findById(campaignRecipientId).exec();
    if (!recipient) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'CAMPAIGN_RECIPIENT_NOT_FOUND',
        'Campaign recipient not found',
      );
    }

    if (recipient.campaignId.toString() !== campaignId.toString()) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'CAMPAIGN_RECIPIENT_CAMPAIGN_MISMATCH',
        'Campaign recipient does not belong to campaign',
      );
    }

    // A resume requeues pending recipients at the new profile's pace. Ignore
    // delayed jobs from the old schedule, including jobs for a previous sender.
    if (input.queuedAt !== undefined && recipient.queuedAt?.getTime() !== input.queuedAt) {
      return null;
    }

    if (recipient.senderAccountId.toString() !== senderAccountId.toString()) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'CAMPAIGN_RECIPIENT_SENDER_MISMATCH',
        'Campaign recipient sender mismatch',
      );
    }

    if (recipient.contactId.toString() !== contactId.toString()) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'CAMPAIGN_RECIPIENT_CONTACT_MISMATCH',
        'Campaign recipient contact mismatch',
      );
    }

    const campaign = await this.campaignModel.findById(campaignId).exec();
    if (!campaign) {
      throw new AppException(HttpStatus.NOT_FOUND, 'CAMPAIGN_NOT_FOUND', 'Campaign not found');
    }

    if (campaign.channel !== CampaignChannel.EMAIL) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'CAMPAIGN_CHANNEL_NOT_EMAIL',
        'Email worker received non-email campaign',
      );
    }

    const senderAccount = await this.senderAccountModel
      .findOne({
        _id: senderAccountId,
        workspaceId: campaign.workspaceId,
        channelType: SenderChannelType.EMAIL,
      })
      .select('+secrets.smtpPassEncrypted')
      .exec();

    if (!senderAccount || !senderAccount.email || !senderAccount.secrets?.smtpPassEncrypted) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'EMAIL_SENDER_CONFIG_INVALID',
        'Email sender account configuration is missing',
      );
    }

    if (senderAccount.status !== SenderAccountStatus.ACTIVE) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'EMAIL_SENDER_INACTIVE',
        'Email sender account is not active',
      );
    }

    const template = await this.templateModel
      .findOne({
        _id: campaign.templateId,
        workspaceId: campaign.workspaceId,
        channelType: TemplateChannelType.EMAIL,
      })
      .exec();

    if (!template || !template.email) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'EMAIL_TEMPLATE_NOT_FOUND',
        'Email template not found for campaign',
      );
    }

    const contact = await this.contactModel
      .findOne({
        _id: contactId,
        workspaceId: campaign.workspaceId,
      })
      .exec();

    if (!contact || !contact.email) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'EMAIL_CONTACT_INVALID',
        'Contact is missing a valid email address',
      );
    }

    return {
      workspaceId: campaign.workspaceId,
      campaign,
      recipient,
      senderAccount,
      template,
      contact,
    };
  }

  private createTransporter(senderAccount: SenderAccountDocument): Transporter {
    const cacheKey = senderAccount._id.toString();
    if (this.transporters.has(cacheKey)) {
      return this.transporters.get(cacheKey)!;
    }

    const emailConfig = senderAccount.email;
    const encryptedSmtpPass = senderAccount.secrets.smtpPassEncrypted;

    if (!emailConfig || !encryptedSmtpPass) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'EMAIL_SENDER_CREDENTIALS_MISSING',
        'Sender SMTP configuration is incomplete',
      );
    }

    const smtpPass = this.senderAccountSecretsService.decrypt(encryptedSmtpPass);
    const transportOptions: any = {
      host: emailConfig.smtpHost,
      port: emailConfig.smtpPort,
      secure: emailConfig.smtpPort === 465,
      auth: {
        user: emailConfig.smtpUser,
        pass: smtpPass,
      },
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 20000,
      pool: true,
      maxConnections: 1,
      idleTimeout: 300000,
      maxMessages: 100,
    };

    const transporter = createTransport(transportOptions);
    this.transporters.set(cacheKey, transporter);
    return transporter;
  }

  /**
   * Sends one preview of a template through a real sender account. Deliberately
   * skips tracking, suppression, send limits and send-event history, so tests
   * never skew campaign stats or eat into a sender's daily quota.
   */
  async sendTestEmail(input: {
    workspaceId: string;
    senderAccountId: string;
    templateId?: string;
    customSubject?: string;
    customHtml?: string;
    to: string;
    campaignName?: string;
    sampleContactId?: string;
  }): Promise<{ status: 'SENT'; to: string; unresolvedVariables: string[] }> {
    const workspaceId = new Types.ObjectId(input.workspaceId);

    // Custom-message mode: the builder sends the written message inline so
    // the test previews exactly what was typed, never an auto-picked template.
    const customHtml = input.customHtml?.trim();
    const hasInlineBody = Boolean(customHtml);
    if (!hasInlineBody && !input.templateId) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'TEST_EMAIL_BODY_REQUIRED',
        'Write a message or pick a template first.',
      );
    }

    const [senderAccount, template, contact] = await Promise.all([
      this.senderAccountModel
        .findOne({
          _id: new Types.ObjectId(input.senderAccountId),
          workspaceId,
          channelType: SenderChannelType.EMAIL,
        })
        .select('+secrets.smtpPassEncrypted')
        .exec(),
      input.templateId
        ? this.templateModel.findOne({ _id: new Types.ObjectId(input.templateId), workspaceId }).exec()
        : Promise.resolve(null),
      input.sampleContactId
        ? this.contactModel
            .findOne({ _id: new Types.ObjectId(input.sampleContactId), workspaceId })
            .exec()
        : Promise.resolve(null),
    ]);

    if (!senderAccount) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'SENDER_ACCOUNT_NOT_FOUND',
        'Email sender account not found',
      );
    }
    if (!template && !hasInlineBody) {
      throw new AppException(HttpStatus.NOT_FOUND, 'TEMPLATE_NOT_FOUND', 'Template not found');
    }

    let rendered;
    if (hasInlineBody) {
      // Build a throwaway template-shaped object so the exact same rendering
      // (contact merge tags, unresolved-variable reporting) applies.
      const inlineTemplate = {
        _id: template?._id ?? new Types.ObjectId(),
        name: template?.name ?? 'Custom message',
        email: {
          subject: input.customSubject?.trim() || input.campaignName?.trim() || template?.email?.subject || 'Test campaign',
          htmlBody: customHtml as string,
          textBody: (customHtml as string).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(),
        },
      } as unknown as TemplateDocument;
      rendered = this.renderTemplate({
        template: inlineTemplate,
        contact,
        campaign: { id: 'test', name: input.campaignName?.trim() || 'Test campaign' },
      });
    } else {
      rendered = this.renderTemplate({
        template: template as TemplateDocument,
        contact,
        campaign: { id: 'test', name: input.campaignName?.trim() || 'Test campaign' },
      });
    }

    try {
      await this.createTransporter(senderAccount).sendMail({
        from: this.buildFromAddress(senderAccount),
        to: input.to,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
      });
    } catch (error) {
      throw new AppException(
        HttpStatus.BAD_GATEWAY,
        'TEST_EMAIL_FAILED',
        `Could not send the test email: ${error instanceof Error ? error.message : 'SMTP error'}`,
      );
    }

    return { status: 'SENT', to: input.to, unresolvedVariables: rendered.unresolvedVariables };
  }

  private renderTemplate(context: {
    template: TemplateDocument;
    contact: ContactDocument | null;
    campaign: { id: string; name: string };
    unsubscribeUrl?: string;
  }): {
    subject: string;
    html: string;
    text: string;
    unresolvedVariables: string[];
  } {
    const template = context.template.email;
    if (!template) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'EMAIL_TEMPLATE_CONTENT_MISSING',
        'Email template content is missing',
      );
    }

    const contactData = {
      // Top-level contact fields
      firstName: context.contact?.firstName,
      lastName: context.contact?.lastName,
      fullName: context.contact?.fullName,
      email: context.contact?.email,
      phone: context.contact?.phone, // "Mobile" field in Add Contact form
      company: context.contact?.company,
      category: context.contact?.category,
      labels: context.contact?.labels,
      // Custom fields from Add Contact form
      country: context.contact?.customFields?.country ?? '',
      telephone: context.contact?.customFields?.telephone ?? '',
      additionalNumber: context.contact?.customFields?.additionalNumber ?? '',
      designation: context.contact?.customFields?.designation ?? '',
      department: context.contact?.customFields?.department ?? '',
      city: context.contact?.customFields?.city ?? '',
      leadSource: context.contact?.customFields?.leadSource ?? '', // "Source" field in Add Contact form
      // Raw customFields object (for advanced access)
      customFields: context.contact?.customFields,
      // Campaign context
      campaign: {
        id: context.campaign.id,
        name: context.campaign.name,
      },
      unsubscribeUrl: context.unsubscribeUrl,
      contactData: {
        unsubscribeUrl: context.unsubscribeUrl,
      },
      // Template metadata
      template: {
        id: context.template._id.toString(),
        name: context.template.name,
      },
      templateName: context.template.name,
    } as Record<string, unknown>;

    // Campaign emails use the campaign name as the subject line. Test sends
    // (campaign.id === 'test') keep the template's own subject.
    const effectiveSubject =
      context.campaign.id === 'test' ? template.subject : context.campaign.name || template.subject;

    return renderEmailTemplateWithContact(
      effectiveSubject,
      template.htmlBody,
      template.textBody || '',
      contactData,
    );
  }

  private buildFromAddress(senderAccount: SenderAccountDocument): string {
    const senderEmail = senderAccount.email?.email;
    if (!senderEmail) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'EMAIL_SENDER_FROM_MISSING',
        'Sender account email is missing',
      );
    }

    return `"${senderAccount.name}" <${senderEmail}>`;
  }

  private countTrackedLinks(content: string): number {
    const matches = content.match(/\/tracking\/click\//g);
    return matches?.length ?? 0;
  }

  private async markRecipientSuppressed(context: EmailSendContext): Promise<void> {
    await this.campaignRecipientModel
      .updateOne(
        { _id: context.recipient._id },
        {
          $set: {
            status: CampaignRecipientStatus.SKIPPED,
            providerMessageId: null,
            failureReason: 'Suppressed recipient',
            failedAt: null,
          },
        },
      )
      .exec();

    await this.campaignModel
      .updateOne(
        { _id: context.campaign._id },
        {
          $inc: {
            'stats.skippedRecipients': 1,
            'stats.queuedRecipients': -1,
          },
        },
      )
      .exec();

    await this.tryMarkCampaignCompleted(context.campaign._id);
  }

  private isDailyLimitError(failure: EmailFailureClassification): boolean {
    return DAILY_LIMIT_FAILURE_PATTERN.test(`${failure.code} ${failure.message}`);
  }

  /**
   * Mirrors a successful campaign send into the Mail → Sent folder as an OUTGOING
   * inbox message, so the user can see what went out. Best-effort: never throws,
   * so a mirror failure can't fail the actual email send.
   */
  private async mirrorSendToSentFolder(
    context: EmailSendContext,
    subject: string,
    textBody: string,
    htmlBody: string,
    messageId: string | null,
  ): Promise<void> {
    try {
      const toAddress = String(context.contact.email ?? '')
        .trim()
        .toLowerCase();
      if (!toAddress) {
        return;
      }

      const fromAddress = context.senderAccount.email?.email ?? '';
      const fromName = context.senderAccount.name || fromAddress;
      const toName = [context.contact.firstName, context.contact.lastName]
        .filter((part): part is string => Boolean(part))
        .join(' ')
        .trim();

      const normalizedSubject = (subject ?? '')
        .replace(/^(re|fwd|fw):\s*/gi, '')
        .trim()
        .toLowerCase();
      const threadId = createHash('sha1')
        .update(`${toAddress}::${normalizedSubject}`)
        .digest('hex');

      const displayText = normalizeInboxText(textBody);
      const clean = displayText.replace(/\s+/g, ' ').trim();
      const snippet = clean.length > 140 ? `${clean.slice(0, 140)}…` : clean;

      await this.inboxMessageModel.create({
        workspaceId: context.workspaceId,
        senderAccountId: context.senderAccount._id,
        direction: MessageDirection.OUTGOING,
        threadId,
        messageId,
        inReplyTo: null,
        references: [],
        prospectEmail: toAddress,
        prospectName: toName,
        fromAddress,
        fromName,
        toAddress,
        subject: subject || '(no subject)',
        textBody: displayText,
        htmlBody: isHtmlContent(htmlBody) ? htmlBody : null,
        snippet,
        receivedAt: new Date(),
        read: true,
        contactId: context.contact._id,
        aiGenerated: false,
      });
    } catch (error) {
      this.logger.warn(
        `Failed to mirror campaign send into Sent folder for recipient=${context.recipient._id.toString()}: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
    }
  }

  private async resolveDailyLimitResumeAt(context: EmailSendContext, now: Date): Promise<Date> {
    const latest = await this.campaignModel
      .findById(context.campaign._id)
      .select('limitResumeAt')
      .exec();
    if (latest && latest.limitResumeAt) {
      return new Date(latest.limitResumeAt);
    }

    // Try to find the oldest successful send event in the last 24 hours
    const twentyFourHoursAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const oldestEvent = await this.sendEventModel
      .findOne({
        senderAccountId: context.senderAccount._id,
        eventType: EmailSendEventType.SEND_SUCCESS,
        createdAt: { $gte: twentyFourHoursAgo },
      })
      .sort({ createdAt: 1 })
      .exec();

    const oldestTime = oldestEvent?.createdAt
      ? new Date(oldestEvent.createdAt)
      : twentyFourHoursAgo;
    return new Date(oldestTime.getTime() + 24 * 60 * 60 * 1000);
  }

  private async handleDailyLimitReached(
    context: EmailSendContext,
    failure: EmailFailureClassification,
  ): Promise<Date> {
    const now = new Date();
    const resumeAt = await this.resolveDailyLimitResumeAt(context, now);
    const failureReason = `${failure.code}: ${failure.message}`;

    await this.campaignRecipientModel
      .updateOne(
        {
          _id: context.recipient._id,
          status: CampaignRecipientStatus.SENDING,
        },
        {
          $set: {
            status: CampaignRecipientStatus.PENDING,
            providerMessageId: null,
            failureReason,
            failedAt: null,
          },
        },
      )
      .exec();

    await this.campaignRecipientModel
      .updateMany(
        {
          campaignId: context.campaign._id,
          status: CampaignRecipientStatus.QUEUED,
        },
        {
          $set: {
            status: CampaignRecipientStatus.PENDING,
            failedAt: null,
          },
        },
      )
      .exec();

    const remainingCount = await this.campaignRecipientModel
      .countDocuments({
        campaignId: context.campaign._id,
        status: {
          $in: [
            CampaignRecipientStatus.PENDING,
            CampaignRecipientStatus.QUEUED,
            CampaignRecipientStatus.SENDING,
          ],
        },
      })
      .exec();

    const setFields: Record<string, unknown> = {
      status: CampaignStatus.PAUSED,
      stoppedAt: now,
      stopReason: CAMPAIGN_STOP_REASON_DAILY_LIMIT,
      limitResumeAt: resumeAt,
      'stats.limitFailedRecipients': remainingCount,
      'stats.queuedRecipients': remainingCount,
    };

    if (!context.campaign.limitFailedAt) {
      setFields.limitFailedAt = now;
    }

    await this.campaignModel
      .updateOne(
        {
          _id: context.campaign._id,
          status: { $in: [CampaignStatus.RUNNING, CampaignStatus.PAUSED] },
        },
        { $set: setFields },
      )
      .exec();

    return resumeAt;
  }

  // Decide once per sender and campaign day. Persist held days across worker
  // restarts, manual pauses and automatic hourly/daily resumes.
  private async balancedIncreases(context: EmailSendContext, now: Date): Promise<number> {
    const { campaign, senderAccount, workspaceId } = context;
    const senderId = senderAccount._id.toString();
    const { dayIndex, previousStart, todayStart } = sendingProfileDay(campaign, now);
    const previous = campaign.balancedRampBySender?.get(senderId);
    const increases = previous?.increases ?? 0;
    const limits = BALANCED_CAMPAIGN_SENDING_LIMITS;
    if (
      !dayIndex ||
      previous?.dayIndex === dayIndex ||
      limits.startDaily + increases * limits.dailyStep >= limits.maxDaily
    ) {
      return increases;
    }

    const sender = {
      workspaceId,
      senderAccountId: senderAccount._id,
      channel: CampaignChannel.EMAIL,
    };
    const [sent, bounce, issues] = await Promise.all([
      this.sendEventModel
        .exists({
          ...sender,
          campaignId: campaign._id,
          eventType: EmailSendEventType.SEND_SUCCESS,
          createdAt: { $gte: previousStart, $lt: todayStart },
        })
        .exec(),
      this.sendEventModel
        .exists({
          ...sender,
          hardBounceCandidate: true,
          createdAt: { $gte: previousStart },
        })
        .exec(),
      this.suppressionService.emailDeliveryIssuesSince(workspaceId, previousStart),
    ]);

    // Suppressions belong to the business. Only hold senders that actually
    // mailed an affected contact, including reports for an earlier campaign.
    const reported =
      issues.length > 0 &&
      (await this.sendEventModel
        .exists({
          ...sender,
          eventType: EmailSendEventType.SEND_SUCCESS,
          $or: [
            { address: { $in: issues.map((issue) => issue.address) } },
            {
              contactId: {
                $in: issues.flatMap((issue) => (issue.contactId ? [issue.contactId] : [])),
              },
            },
          ],
        })
        .exec());
    const next = sent && !bounce && !reported ? increases + 1 : increases;
    const key = `balancedRampBySender.${senderId}`;
    await this.campaignModel
      .updateOne(
        {
          _id: campaign._id,
          sendingProfile: CampaignSendingProfile.BALANCED,
          sendingProfileStartedAt: campaign.sendingProfileStartedAt,
        },
        { $set: { [key]: { dayIndex, increases: next } } },
      )
      .exec();

    if (bounce || reported) {
      this.auditService.record({
        source: ActivityLogSource.SYSTEM,
        level: ActivityLogLevel.WARNING,
        category: 'sending',
        action: `Balanced limit held for "${campaign.name}" after a bounce or complaint`,
        success: true,
        workspaceId: workspaceId.toString(),
        details: { campaignId: campaign.id, senderAccountId: senderId, dayIndex },
      });
    }
    return next;
  }

  private async checkLimitsAndPauseIfNeeded(
    context: EmailSendContext,
  ): Promise<{ reason: 'hourly' | 'daily'; message: string; resumeAt: Date } | null> {
    const settings = await this.workspaceSettingsModel
      .findOne({ workspaceId: context.workspaceId })
      .lean()
      .exec();

    const channel = context.campaign.channel;
    const channelLimits = settings?.sendingLimits?.[channel as 'email' | 'whatsapp' | 'sms'];

    const defaultDailyLimit =
      channelLimits?.dailyLimit ?? settings?.sendingLimits?.dailyLimit ?? 275;
    const defaultHourlyLimit =
      channelLimits?.hourlyLimit ?? settings?.sendingLimits?.hourlyLimit ?? 50;
    const respectSenderLimits = settings?.sendingLimits?.respectSenderLimits ?? true;

    const senderDaily = respectSenderLimits ? context.senderAccount.email?.dailyLimit : undefined;
    const senderHourly = respectSenderLimits ? context.senderAccount.email?.hourlyLimit : undefined;

    let dailyLimit = senderDaily ?? context.campaign.dailyCap ?? defaultDailyLimit;
    let hourlyLimit = senderHourly ?? context.campaign.dailyCap ?? defaultHourlyLimit;

    const now = new Date();
    const increases =
      context.campaign.sendingProfile === CampaignSendingProfile.BALANCED
        ? await this.balancedIncreases(context, now)
        : undefined;
    const preset = resolveEmailPreset(context.campaign, now, increases);
    if (preset) {
      dailyLimit = Math.min(defaultDailyLimit, senderDaily ?? Infinity, preset.dailyLimit);
      hourlyLimit = Math.min(defaultHourlyLimit, senderHourly ?? Infinity, preset.hourlyLimit);
    } else if (context.campaign.rampEnabled) {
      const launchedAt = context.campaign.startedAt ?? context.campaign.createdAt ?? now;
      const daysElapsed = Math.max(
        0,
        Math.floor((now.getTime() - new Date(launchedAt).getTime()) / (24 * 60 * 60 * 1000)),
      );
      const rampCap = Math.min(
        context.campaign.rampStartCap + context.campaign.rampStepPerDay * daysElapsed,
        context.campaign.rampMaxCap,
      );
      dailyLimit = Math.min(senderDaily ?? rampCap, rampCap);
      hourlyLimit = senderHourly ?? defaultHourlyLimit;
    }

    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);
    const twentyFourHoursAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    const [hourlySendCount, dailySendCount] = await Promise.all([
      this.sendEventModel
        .countDocuments({
          senderAccountId: context.senderAccount._id,
          eventType: EmailSendEventType.SEND_SUCCESS,
          createdAt: { $gte: oneHourAgo },
        })
        .exec(),
      this.sendEventModel
        .countDocuments({
          senderAccountId: context.senderAccount._id,
          eventType: EmailSendEventType.SEND_SUCCESS,
          createdAt: { $gte: twentyFourHoursAgo },
        })
        .exec(),
    ]);

    if (hourlySendCount >= hourlyLimit) {
      const oldestEvent = await this.sendEventModel
        .findOne({
          senderAccountId: context.senderAccount._id,
          eventType: EmailSendEventType.SEND_SUCCESS,
          createdAt: { $gte: oneHourAgo },
        })
        .sort({ createdAt: 1 })
        .exec();

      const oldestTime = oldestEvent?.createdAt ? new Date(oldestEvent.createdAt) : oneHourAgo;
      const resumeAt = new Date(oldestTime.getTime() + 60 * 60 * 1000);

      await this.pauseCampaignOnLimit(
        context,
        `Hourly sending limit of ${hourlyLimit} reached for sender ${context.senderAccount.email?.email}`,
        'hourly sending limit reached',
        resumeAt,
      );

      return {
        reason: 'hourly',
        message: `Hourly sending limit reached: ${hourlyLimit}`,
        resumeAt,
      };
    }

    if (dailySendCount >= dailyLimit) {
      const oldestEvent = await this.sendEventModel
        .findOne({
          senderAccountId: context.senderAccount._id,
          eventType: EmailSendEventType.SEND_SUCCESS,
          createdAt: { $gte: twentyFourHoursAgo },
        })
        .sort({ createdAt: 1 })
        .exec();

      const oldestTime = oldestEvent?.createdAt
        ? new Date(oldestEvent.createdAt)
        : twentyFourHoursAgo;
      const resumeAt = new Date(oldestTime.getTime() + 24 * 60 * 60 * 1000);

      await this.pauseCampaignOnLimit(
        context,
        `Daily sending limit of ${dailyLimit} reached for sender ${context.senderAccount.email?.email}`,
        CAMPAIGN_STOP_REASON_DAILY_LIMIT,
        resumeAt,
      );

      return {
        reason: 'daily',
        message: `Daily sending limit reached: ${dailyLimit}`,
        resumeAt,
      };
    }

    return null;
  }

  private async pauseCampaignOnLimit(
    context: EmailSendContext,
    failureReason: string,
    stopReason: string,
    resumeAt: Date,
  ): Promise<void> {
    const now = new Date();

    await this.campaignRecipientModel
      .updateOne(
        {
          _id: context.recipient._id,
          status: { $in: [CampaignRecipientStatus.QUEUED, CampaignRecipientStatus.SENDING] },
        },
        {
          $set: {
            status: CampaignRecipientStatus.PENDING,
            providerMessageId: null,
            failureReason,
            failedAt: null,
          },
        },
      )
      .exec();

    await this.campaignRecipientModel
      .updateMany(
        {
          campaignId: context.campaign._id,
          status: CampaignRecipientStatus.QUEUED,
        },
        {
          $set: {
            status: CampaignRecipientStatus.PENDING,
            failedAt: null,
          },
        },
      )
      .exec();

    const remainingCount = await this.campaignRecipientModel
      .countDocuments({
        campaignId: context.campaign._id,
        status: {
          $in: [
            CampaignRecipientStatus.PENDING,
            CampaignRecipientStatus.QUEUED,
            CampaignRecipientStatus.SENDING,
          ],
        },
      })
      .exec();

    const setFields: Record<string, unknown> = {
      status: CampaignStatus.PAUSED,
      stoppedAt: now,
      stopReason,
      limitResumeAt: resumeAt,
      'stats.limitFailedRecipients': remainingCount,
      'stats.queuedRecipients': remainingCount,
    };

    if (!context.campaign.limitFailedAt) {
      setFields.limitFailedAt = now;
    }

    await this.campaignModel
      .updateOne(
        {
          _id: context.campaign._id,
          status: { $in: [CampaignStatus.RUNNING, CampaignStatus.PAUSED] },
        },
        { $set: setFields },
      )
      .exec();
  }

  private async triggerCircuitBreaker(
    context: EmailSendContext,
    resumeAt: Date,
    errorMsg: string,
  ): Promise<void> {
    const campaignIdStr = context.campaign._id.toString();
    this.consecutiveFailures.set(campaignIdStr, 0);

    await this.pauseCampaignOnLimit(
      context,
      `Circuit breaker triggered: 3 consecutive SMTP failures. Last error: ${errorMsg}`,
      'circuit breaker triggered',
      resumeAt,
    );
  }

  /**
   * Atomically flip a RUNNING campaign to COMPLETED once queuedRecipients
   * reaches zero.  The condition on both `status` and `stats.queuedRecipients`
   * ensures only one concurrent worker wins the race.
   */
  private async tryMarkCampaignCompleted(campaignId: Types.ObjectId): Promise<void> {
    const campaign = await this.campaignModel.findById(campaignId).exec();
    if (!campaign) return;

    if (
      campaign.status === CampaignStatus.PAUSED ||
      campaign.status === CampaignStatus.CANCELLED ||
      campaign.status === CampaignStatus.COMPLETED
    ) {
      return;
    }

    const [sent, failed, skipped] = await Promise.all([
      this.campaignRecipientModel.countDocuments({
        campaignId,
        status: CampaignRecipientStatus.SENT,
      }),
      this.campaignRecipientModel.countDocuments({
        campaignId,
        status: CampaignRecipientStatus.FAILED,
      }),
      this.campaignRecipientModel.countDocuments({
        campaignId,
        status: CampaignRecipientStatus.SKIPPED,
      }),
    ]);

    const stats = campaign.stats || {};
    const total = stats.totalRecipients || campaign.contactIds.length || 0;
    const processed = sent + failed + skipped;

    if (processed >= total && total > 0) {
      const now = new Date();
      campaign.status = CampaignStatus.COMPLETED;
      campaign.stats.queuedRecipients = 0;
      campaign.completedAt = now;
      const result = await this.campaignModel
        .updateOne(
          {
            _id: campaignId,
            status: CampaignStatus.RUNNING,
          },
          {
            $set: {
              status: CampaignStatus.COMPLETED,
              'stats.queuedRecipients': 0,
              completedAt: now,
            },
          },
        )
        .exec();

      if (result.modifiedCount > 0) {
        if (campaign.sendingProfile === CampaignSendingProfile.PRIORITY) {
          await this.priorityCampaignService.resumePriorityCampaign(campaignId);
        }
        this.auditService.record({
          source: ActivityLogSource.SYSTEM,
          level: failed > 0 ? ActivityLogLevel.WARNING : ActivityLogLevel.INFO,
          category: 'campaigns',
          action: `Campaign "${campaign.name}" completed — ${sent} sent, ${failed} failed, ${skipped} skipped`,
          success: true,
          workspaceId: campaign.workspaceId.toString(),
          details: { campaignId: campaignId.toString(), sent, failed, skipped, total },
        });
      }
    }
  }

  private async recordSendEvent(input: {
    context: EmailSendContext;
    eventType: EmailSendEventType;
    failureCategory?: EmailFailureCategory;
    failureCode?: string;
    failureMessage?: string;
    smtpResponseCode?: number | null;
    providerMessageId?: string | null;
    attempt: number;
    maxAttempts: number;
    retryScheduled?: boolean;
    hardBounceCandidate?: boolean;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    await this.sendEventModel.create({
      workspaceId: input.context.workspaceId,
      campaignId: input.context.campaign._id,
      campaignRecipientId: input.context.recipient._id,
      senderAccountId: input.context.senderAccount._id,
      contactId: input.context.contact._id,
      channel: CampaignChannel.EMAIL,
      address: input.context.recipient.address,
      eventType: input.eventType,
      failureCategory: input.failureCategory ?? null,
      failureCode: input.failureCode ?? '',
      failureMessage: input.failureMessage ?? '',
      smtpResponseCode: input.smtpResponseCode ?? null,
      providerMessageId: input.providerMessageId ?? null,
      attempt: input.attempt,
      maxAttempts: input.maxAttempts,
      retryScheduled: input.retryScheduled ?? false,
      hardBounceCandidate: input.hardBounceCandidate ?? false,
      metadata: input.metadata ?? {},
    });
  }

  private toObjectId(id: string, code: string): Types.ObjectId {
    if (!Types.ObjectId.isValid(id)) {
      throw new AppException(HttpStatus.BAD_REQUEST, code, 'Invalid ObjectId');
    }

    return new Types.ObjectId(id);
  }
}
