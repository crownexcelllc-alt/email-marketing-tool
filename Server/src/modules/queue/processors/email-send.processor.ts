import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Job } from 'bullmq';
import { Model, Types } from 'mongoose';
import { AppException } from '../../../common/exceptions/app.exception';
import { EmailSendWorkerInput, EmailService } from '../../email/email.service';
import { QueueService } from '../queue.service';
import { AuditService } from '../../audit/audit.service';
import { ActivityLogLevel, ActivityLogSource } from '../../audit/schemas/activity-log.schema';
import { Campaign } from '../../campaigns/schemas/campaign.schema';
import {
  QUEUE_CONCURRENCY,
  QUEUE_NAMES,
  QUEUE_WORKER_SKIP_VERSION_CHECK,
  QUEUE_WORKER_SKIP_WAITING_FOR_READY,
} from '../queue.constants';

@Injectable()
@Processor(QUEUE_NAMES.EMAIL_SEND, {
  concurrency: QUEUE_CONCURRENCY[QUEUE_NAMES.EMAIL_SEND],
  skipVersionCheck: QUEUE_WORKER_SKIP_VERSION_CHECK,
  skipWaitingForReady: QUEUE_WORKER_SKIP_WAITING_FOR_READY,
})
export class EmailSendProcessor extends WorkerHost {
  private readonly logger = new Logger(EmailSendProcessor.name);

  constructor(
    private readonly emailService: EmailService,
    private readonly queueService: QueueService,
    private readonly auditService: AuditService,
    @InjectModel(Campaign.name)
    private readonly campaignModel: Model<Campaign>,
  ) {
    super();
  }

  /** Writes a background-sending event to the Super Admin activity log. */
  private async logSendEvent(
    campaignId: string | undefined,
    input: {
      level: ActivityLogLevel;
      action: string;
      success: boolean;
      error?: string;
      details?: Record<string, unknown>;
    },
  ): Promise<void> {
    try {
      const campaign =
        campaignId && Types.ObjectId.isValid(campaignId)
          ? await this.campaignModel
              .findById(campaignId)
              .select({ name: 1, workspaceId: 1 })
              .lean()
              .exec()
          : null;
      const label = campaign?.name ? `"${campaign.name}"` : 'campaign';
      this.auditService.record({
        source: ActivityLogSource.SYSTEM,
        level: input.level,
        category: 'sending',
        action: input.action.replace('{campaign}', label),
        success: input.success,
        workspaceId: campaign?.workspaceId?.toString(),
        errorMessage: input.error,
        details: { campaignId, ...input.details },
      });
    } catch {
      // Logging must never affect sending.
    }
  }

  async process(job: Job<EmailSendWorkerInput>): Promise<void> {
    try {
      const payload = job.data;

      if (
        !payload?.campaignId ||
        !payload?.campaignRecipientId ||
        !payload?.senderAccountId ||
        !payload?.contactId
      ) {
        throw new AppException(
          HttpStatus.BAD_REQUEST,
          'INVALID_EMAIL_SEND_JOB',
          'campaignId, campaignRecipientId, senderAccountId, and contactId are required',
        );
      }

      const outcome = await this.emailService.processSendJob(payload, {
        attempt: job.attemptsMade + 1,
        maxAttempts: job.opts.attempts ?? 1,
      });

      if (outcome.type === 'retryable_failure') {
        throw new AppException(
          HttpStatus.SERVICE_UNAVAILABLE,
          'EMAIL_SEND_RETRYABLE_FAILURE',
          outcome.message,
        );
      }

      if (outcome.type === 'permanent_failure') {
        this.logger.warn(
          `Permanent email failure for campaignRecipient=${payload.campaignRecipientId}: ${outcome.message}`,
        );
        await this.logSendEvent(payload.campaignId, {
          level: ActivityLogLevel.ERROR,
          action: 'Email from {campaign} failed to send',
          success: false,
          error: outcome.message,
          details: { contactId: payload.contactId, senderAccountId: payload.senderAccountId },
        });
        return;
      }

      if (outcome.type === 'rate_limited') {
        const resumeAt = new Date(outcome.resumeAt);
        const delay = Math.max(0, resumeAt.getTime() - Date.now());

        await this.queueService.enqueueCampaignScheduler(
          {
            campaignId: outcome.campaignId,
            workspaceId: outcome.workspaceId,
          },
          {
            delay,
            jobId: `campaign-limit-resume-${outcome.campaignId}-${resumeAt.getTime()}`,
          },
        );

        const reason =
          outcome.reason === 'circuit_breaker'
            ? 'repeated delivery failures'
            : `${outcome.reason} sending limit reached`;
        this.logger.log(
          `Scheduled campaign resume campaign=${outcome.campaignId} reason=${reason} resumeAt=${outcome.resumeAt}`,
        );
        await this.logSendEvent(outcome.campaignId, {
          level: ActivityLogLevel.WARNING,
          action: `{campaign} paused — ${reason}, resumes ${resumeAt.toISOString()}`,
          success: true,
          details: { resumeAt: outcome.resumeAt },
        });
      }
    } catch (error) {
      if (error instanceof AppException) {
        const response = error.getResponse() as { code?: string; message?: string };
        if (response.code === 'EMAIL_SEND_RETRYABLE_FAILURE') {
          throw error;
        }

        await this.emailService.markJobAsFailedForNonRetryableError(
          job.data,
          `${response.code ?? 'APP_EXCEPTION'}: ${response.message ?? error.message}`,
        );

        this.logger.warn(
          `Non-retryable email send job failure id=${job.id}: ${response.code ?? 'APP_EXCEPTION'} ${response.message ?? error.message}`,
        );
        await this.logSendEvent(job.data?.campaignId, {
          level: ActivityLogLevel.ERROR,
          action: 'Email from {campaign} failed to send',
          success: false,
          error: `${response.code ?? 'APP_EXCEPTION'}: ${response.message ?? error.message}`,
          details: { contactId: job.data?.contactId, senderAccountId: job.data?.senderAccountId },
        });
        return;
      }

      throw error;
    }
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job<EmailSendWorkerInput>, error: Error): void {
    this.logger.error(
      `Email send job failed id=${job.id} name=${job.name}: ${error.message}`,
      error.stack,
    );
    // Only the final attempt is a real failure; earlier ones are retried.
    if (job.attemptsMade >= (job.opts.attempts ?? 1)) {
      void this.logSendEvent(job.data?.campaignId, {
        level: ActivityLogLevel.ERROR,
        action: 'Email from {campaign} failed after all retries',
        success: false,
        error: error.message,
        details: {
          contactId: job.data?.contactId,
          senderAccountId: job.data?.senderAccountId,
          attempts: job.attemptsMade,
        },
      });
    }
  }
}
