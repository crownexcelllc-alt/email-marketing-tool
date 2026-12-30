import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { InjectModel } from '@nestjs/mongoose';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { Model, Types } from 'mongoose';
import { AppException } from '../../../common/exceptions/app.exception';
import { WorkspaceSettings } from '../../settings/schemas/workspace-settings.schema';
import {
  CAMPAIGN_STOP_REASON_DAILY_LIMIT,
  CampaignDistributionStrategy,
  CampaignRecipientStatus,
  CampaignStatus,
} from '../../campaigns/constants/campaign.enums';
import {
  resolveEmailPreset,
  resolvePresetPacing,
} from '../../campaigns/campaign-sending-profile.utils';
import {
  DistributionRecipientInput,
  DistributionSenderInput,
  distributeRecipients,
  normalizeSenderCapacities,
} from '../../campaigns/campaign-distribution.utils';
import { CampaignRecipient } from '../../campaigns/schemas/campaign-recipient.schema';
import { Campaign, CampaignDocument } from '../../campaigns/schemas/campaign.schema';
import { ContactSubscriptionStatus } from '../../contacts/constants/contact.enums';
import { Contact } from '../../contacts/schemas/contact.schema';
import { SegmentType } from '../../segments/constants/segment.enums';
import { Segment, SegmentFilters } from '../../segments/schemas/segment.schema';
import {
  SenderAccountStatus,
  SenderChannelType,
} from '../../sender-accounts/constants/sender-account.enums';
import { SenderAccount } from '../../sender-accounts/schemas/sender-account.schema';
import {
  QUEUE_CONCURRENCY,
  QUEUE_NAMES,
  QUEUE_WORKER_SKIP_VERSION_CHECK,
  QUEUE_WORKER_SKIP_WAITING_FOR_READY,
} from '../queue.constants';
import { QueueService } from '../queue.service';
import { PriorityCampaignService } from '../../campaigns/priority/priority-campaign.service';
import { CampaignSendingProfile } from '../../campaigns/constants/campaign.enums';
import { AuditService } from '../../audit/audit.service';
import { ActivityLogLevel, ActivityLogSource } from '../../audit/schemas/activity-log.schema';

interface CampaignSchedulerPayload {
  campaignId: string;
  workspaceId: string;
}

@Injectable()
@Processor(QUEUE_NAMES.CAMPAIGN_SCHEDULER, {
  concurrency: QUEUE_CONCURRENCY[QUEUE_NAMES.CAMPAIGN_SCHEDULER],
  skipVersionCheck: QUEUE_WORKER_SKIP_VERSION_CHECK,
  skipWaitingForReady: QUEUE_WORKER_SKIP_WAITING_FOR_READY,
})
export class CampaignSchedulerProcessor extends WorkerHost {
  private readonly logger = new Logger(CampaignSchedulerProcessor.name);
  private readonly limitResetDelayMs =
    Math.max(1, Number(process.env.CAMPAIGN_LIMIT_RESET_DELAY_MINUTES ?? 24 * 60)) * 60 * 1000;

  constructor(
    @InjectModel(Campaign.name)
    private readonly campaignModel: Model<Campaign>,
    @InjectModel(CampaignRecipient.name)
    private readonly campaignRecipientModel: Model<CampaignRecipient>,
    @InjectModel(SenderAccount.name)
    private readonly senderAccountModel: Model<SenderAccount>,
    @InjectModel(Contact.name)
    private readonly contactModel: Model<Contact>,
    @InjectModel(Segment.name)
    private readonly segmentModel: Model<Segment>,
    @InjectModel(WorkspaceSettings.name)
    private readonly workspaceSettingsModel: Model<WorkspaceSettings>,
    private readonly queueService: QueueService,
    private readonly auditService: AuditService,
    private readonly priorityCampaignService: PriorityCampaignService,
  ) {
    super();
  }

  async process(job: Job<CampaignSchedulerPayload>): Promise<void> {
    const payload = job.data;
    if (!payload?.campaignId || !payload?.workspaceId) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'INVALID_CAMPAIGN_SCHEDULER_JOB',
        'campaignId and workspaceId are required',
      );
    }

    const workspaceId = this.toObjectId(payload.workspaceId);
    const campaignId = this.toObjectId(payload.campaignId);

    let campaign = await this.campaignModel
      .findOne({
        _id: campaignId,
        workspaceId,
      })
      .exec();

    if (!campaign) {
      this.logger.warn(`Campaign not found for scheduler job id=${job.id}`);
      return;
    }

    campaign = await this.tryResumePausedCampaignAfterLimit(campaign);
    if (!campaign) {
      return;
    }

    if (
      campaign.status !== CampaignStatus.RUNNING &&
      campaign.status !== CampaignStatus.SCHEDULED
    ) {
      this.logger.warn(
        `Skipping scheduler for campaign=${campaign.id} status=${campaign.status} job=${job.id}`,
      );
      return;
    }

    if (
      campaign.status === CampaignStatus.SCHEDULED &&
      campaign.startAt &&
      campaign.startAt.getTime() > Date.now()
    ) {
      const delay = Math.max(0, campaign.startAt.getTime() - Date.now());
      await this.queueService.enqueueCampaignScheduler(
        {
          campaignId: campaign.id,
          workspaceId: campaign.workspaceId.toString(),
        },
        { delay },
      );
      return;
    }

    // A priority campaign waits (re-checks itself) while another priority
    // campaign is sending; non-priority campaigns are PAUSED, so they never
    // reach this point.
    if (campaign.sendingProfile === CampaignSendingProfile.PRIORITY) {
      const blocker = await this.campaignModel
        .findOne({
          workspaceId: campaign.workspaceId,
          _id: { $ne: campaign._id },
          sendingProfile: CampaignSendingProfile.PRIORITY,
          status: CampaignStatus.RUNNING,
        })
        .select('_id')
        .lean()
        .exec();
      if (blocker) {
        await this.queueService.enqueueCampaignScheduler(
          {
            campaignId: campaign.id,
            workspaceId: campaign.workspaceId.toString(),
          },
          { delay: 30_000, jobId: `campaign-priority-wait-${campaign.id}` },
        );
        return;
      }
      await this.priorityCampaignService.pauseOtherCampaigns(campaign._id);
    }

    const recipients = await this.resolveAudienceRecipients(campaign);
    if (!recipients.length) {
      const now = new Date();
      campaign.stats.queuedRecipients = 0;
      campaign.status = CampaignStatus.COMPLETED;
      campaign.completedAt = now;
      await this.campaignModel
        .updateOne(
          {
            _id: campaignId,
            status: { $in: [CampaignStatus.SCHEDULED, CampaignStatus.RUNNING] },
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
      if (campaign.sendingProfile === CampaignSendingProfile.PRIORITY) {
        await this.priorityCampaignService.resumePriorityCampaign(campaignId);
      }
      return;
    }

    const settings = await this.workspaceSettingsModel
      .findOne({ workspaceId: campaign.workspaceId })
      .lean()
      .exec();

    const channel = campaign.channel; // 'email' or 'whatsapp'
    const channelLimits = settings?.sendingLimits?.[channel as 'email' | 'whatsapp' | 'sms'];

    let dailyLimit = channelLimits?.dailyLimit ?? settings?.sendingLimits?.dailyLimit ?? 275;
    let hourlyLimit = channelLimits?.hourlyLimit ?? settings?.sendingLimits?.hourlyLimit ?? 50;
    let minDelay = channelLimits?.minDelaySeconds ?? settings?.sendingLimits?.minDelaySeconds ?? 50;
    let maxDelay = channelLimits?.maxDelaySeconds ?? settings?.sendingLimits?.maxDelaySeconds ?? 80;
    const respectSenderLimits = settings?.sendingLimits?.respectSenderLimits ?? true;
    const preset = resolveEmailPreset(campaign);

    if (preset) {
      dailyLimit = Math.min(dailyLimit, preset.dailyLimit);
      hourlyLimit = Math.min(hourlyLimit, preset.hourlyLimit);
      ({ minDelaySeconds: minDelay, maxDelaySeconds: maxDelay } = resolvePresetPacing(
        preset,
        minDelay,
        maxDelay,
      ));
    }

    const senderInputs = await this.resolveEligibleSenderCapacityInputs(
      campaign,
      dailyLimit,
      hourlyLimit,
      respectSenderLimits,
      Boolean(preset),
    );
    const normalizedSenders = normalizeSenderCapacities(senderInputs);
    if (!normalizedSenders.length) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'NO_ACTIVE_SENDERS_WITH_CAPACITY',
        'No active sender accounts with capacity for campaign scheduling',
      );
    }

    const strategy =
      campaign.settings?.distributionStrategy ?? CampaignDistributionStrategy.ROUND_ROBIN;

    const distribution = distributeRecipients({
      strategy,
      senders: normalizedSenders,
      recipients,
    });

    if (distribution.assignments.length === 0) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'RECIPIENT_ASSIGNMENT_FAILED',
        'No recipients could be assigned to sender accounts',
      );
    }

    const now = new Date();
    const recipientWrites = distribution.assignments.map((assignment) => ({
      updateOne: {
        filter: {
          campaignId,
          contactId: this.toObjectId(assignment.contactId),
          channel: campaign.channel,
        },
        update: {
          $set: {
            workspaceId,
            campaignId,
            contactId: this.toObjectId(assignment.contactId),
            channel: campaign.channel,
            address: assignment.address,
            senderAccountId: this.toObjectId(assignment.senderAccountId),
            templateId: campaign.templateId,
            status: CampaignRecipientStatus.QUEUED,
            failureReason: '',
            queuedAt: now,
            sentAt: null,
            providerMessageId: null,
            failedAt: null,
            lastAttemptAt: null,
          },
        },
        upsert: true,
      },
    }));

    if (recipientWrites.length) {
      await this.campaignRecipientModel.bulkWrite(recipientWrites);
    }

    const assignedContactIds = distribution.assignments.map((assignment) =>
      this.toObjectId(assignment.contactId),
    );

    const persistedRecipients = await this.campaignRecipientModel
      .find({
        campaignId,
        channel: campaign.channel,
        contactId: { $in: assignedContactIds },
      })
      .select('_id contactId senderAccountId')
      .lean()
      .exec();

    const recipientByContactId = new Map<string, { id: string; senderAccountId: string }>();
    for (const persisted of persistedRecipients) {
      recipientByContactId.set(String(persisted.contactId), {
        id: String(persisted._id),
        senderAccountId: String(persisted.senderAccountId),
      });
    }

    let accumulatedDelayMs = 0;
    let currentBatchSize = Math.floor(10 + Math.random() * 11); // Random integer between 10 and 20 (inclusive)
    let processedInCurrentBatch = 0;

    const enqueueResults = await Promise.all(
      distribution.assignments.map((assignment, index) => {
        const recipient = recipientByContactId.get(assignment.contactId);
        if (!recipient) {
          throw new AppException(
            HttpStatus.INTERNAL_SERVER_ERROR,
            'CAMPAIGN_RECIPIENT_ASSIGNMENT_MISSING',
            'Campaign recipient assignment could not be persisted',
          );
        }

        const payloadBase = {
          campaignId: campaign.id,
          campaignRecipientId: recipient.id,
          senderAccountId: recipient.senderAccountId,
          contactId: assignment.contactId,
        };

        const delay = index === 0 ? 0 : accumulatedDelayMs;
        const randomDelaySeconds = minDelay + Math.random() * (maxDelay - minDelay);
        accumulatedDelayMs += Math.round(randomDelaySeconds * 1000);

        processedInCurrentBatch++;
        if (
          processedInCurrentBatch >= currentBatchSize &&
          index < distribution.assignments.length - 1
        ) {
          // Extra randomized batch cooldown delay (90-180 seconds)
          const batchCooldownSeconds = 90 + Math.random() * 90;
          accumulatedDelayMs += Math.round(batchCooldownSeconds * 1000);

          processedInCurrentBatch = 0;
          currentBatchSize = Math.floor(10 + Math.random() * 11);
        }

        if (campaign.channel === 'email') {
          return this.queueService.enqueueEmailSend(
            { ...payloadBase, queuedAt: now.getTime() },
            { delay },
          );
        }

        return this.queueService.enqueueWhatsappSend(payloadBase, { delay });
      }),
    );

    const totalRecipients = campaign.stats.totalRecipients || recipients.length;
    const queuedRecipients = distribution.assignments.length;
    const skippedRecipients = distribution.remainingRecipientCount;
    const lastStartedAt = campaign.stats.lastStartedAt ?? now;

    await this.campaignModel
      .updateOne(
        { _id: campaignId },
        {
          $set: {
            'stats.totalRecipients': totalRecipients,
            'stats.queuedRecipients': queuedRecipients,
            'stats.skippedRecipients': skippedRecipients,
            'stats.lastStartedAt': lastStartedAt,
          },
        },
      )
      .exec();

    // Only update status to RUNNING if it wasn't paused, cancelled, or completed in the meantime
    await this.campaignModel
      .updateOne(
        {
          _id: campaignId,
          status: { $in: [CampaignStatus.SCHEDULED, CampaignStatus.RUNNING] },
        },
        {
          $set: { status: CampaignStatus.RUNNING },
        },
      )
      .exec();

    this.logger.log(
      `Scheduler created ${enqueueResults.length} send jobs for campaign=${campaign.id} with strategy=${strategy}`,
    );
    this.auditService.record({
      source: ActivityLogSource.SYSTEM,
      category: 'campaigns',
      action: `Campaign "${campaign.name}" sending — ${queuedRecipients} emails queued`,
      success: true,
      workspaceId: campaign.workspaceId.toString(),
      details: {
        campaignId: campaign.id,
        queued: queuedRecipients,
        waitingForTomorrow: skippedRecipients,
        totalRecipients,
      },
    });
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job<CampaignSchedulerPayload>, error: Error): void {
    this.logger.error(
      `Campaign scheduler job failed id=${job.id} name=${job.name}: ${error.message}`,
      error.stack,
    );
    this.auditService.record({
      source: ActivityLogSource.SYSTEM,
      level: ActivityLogLevel.ERROR,
      category: 'campaigns',
      action: 'Campaign could not be started by the scheduler',
      success: false,
      workspaceId: job.data?.workspaceId,
      errorMessage: error.message,
      details: { campaignId: job.data?.campaignId },
    });
  }

  private async tryResumePausedCampaignAfterLimit(
    campaign: CampaignDocument,
  ): Promise<CampaignDocument | null> {
    const legacyLimitStopReason = 'system limit reached';

    if (campaign.status !== CampaignStatus.PAUSED) {
      return campaign;
    }

    const isLimitPaused =
      campaign.stopReason === CAMPAIGN_STOP_REASON_DAILY_LIMIT ||
      campaign.stopReason === legacyLimitStopReason ||
      campaign.stopReason === 'hourly sending limit reached' ||
      campaign.stopReason === 'circuit breaker triggered';
    if (!isLimitPaused) {
      return null;
    }

    const now = new Date();
    const fallbackBase = campaign.limitFailedAt ?? now;
    const resumeAt =
      campaign.limitResumeAt ?? new Date(fallbackBase.getTime() + this.limitResetDelayMs);

    const timeRemainingMs = resumeAt.getTime() - now.getTime();
    if (timeRemainingMs > 0) {
      await this.queueService.enqueueCampaignScheduler(
        {
          campaignId: campaign.id,
          workspaceId: campaign.workspaceId.toString(),
        },
        {
          delay: Math.ceil(timeRemainingMs),
          jobId: `campaign-limit-resume-${campaign.id}-${resumeAt.getTime()}-${now.getTime()}`,
        },
      );
      return null;
    }

    const resumedAt = new Date();
    const updateResult = await this.campaignModel
      .updateOne(
        {
          _id: campaign._id,
          status: CampaignStatus.PAUSED,
          stopReason: {
            $in: [
              CAMPAIGN_STOP_REASON_DAILY_LIMIT,
              legacyLimitStopReason,
              'hourly sending limit reached',
              'circuit breaker triggered',
            ],
          },
        },
        {
          $set: {
            status: CampaignStatus.RUNNING,
            stoppedAt: null,
            stopReason: null,
            limitFailedAt: null,
            limitResumeAt: null,
            resentAt: resumedAt,
            'stats.lastStartedAt': resumedAt,
            'stats.limitFailedRecipients': 0,
          },
        },
      )
      .exec();

    if (updateResult.modifiedCount === 0) {
      const latest = await this.campaignModel
        .findOne({
          _id: campaign._id,
          workspaceId: campaign.workspaceId,
        })
        .exec();

      if (!latest) {
        return null;
      }

      if (latest.status === CampaignStatus.PAUSED) {
        return null;
      }

      return latest;
    }

    campaign.status = CampaignStatus.RUNNING;
    campaign.stoppedAt = null;
    campaign.stopReason = null;
    campaign.limitFailedAt = null;
    campaign.limitResumeAt = null;
    campaign.resentAt = resumedAt;
    if (!campaign.stats) {
      campaign.stats = {} as any;
    }
    campaign.stats.limitFailedRecipients = 0;
    campaign.stats.lastStartedAt = resumedAt;
    return campaign;
  }

  private async resolveEligibleSenderCapacityInputs(
    campaign: Campaign,
    dailyLimit: number,
    hourlyLimit: number,
    respectSenderLimits: boolean,
    hasPreset: boolean,
  ): Promise<DistributionSenderInput[]> {
    const channelType =
      campaign.channel === 'email' ? SenderChannelType.EMAIL : SenderChannelType.WHATSAPP;

    const senders = await this.senderAccountModel
      .find({
        workspaceId: campaign.workspaceId,
        _id: { $in: campaign.senderAccountIds },
        channelType,
        status: SenderAccountStatus.ACTIVE,
      })
      .select('_id email')
      .lean()
      .exec();

    return senders.map((sender) => {
      const senderDaily = respectSenderLimits ? sender.email?.dailyLimit : undefined;
      const senderHourly = respectSenderLimits ? sender.email?.hourlyLimit : undefined;

      if (hasPreset) {
        return {
          senderAccountId: String(sender._id),
          dailyLimit: Math.min(senderDaily ?? Number.MAX_SAFE_INTEGER, dailyLimit),
          hourlyLimit: Math.min(senderHourly ?? Number.MAX_SAFE_INTEGER, hourlyLimit),
        };
      }

      return {
        senderAccountId: String(sender._id),
        dailyLimit: senderDaily ?? campaign.dailyCap ?? dailyLimit,
        hourlyLimit: senderHourly ?? campaign.dailyCap ?? hourlyLimit,
      };
    });
  }

  private async resolveAudienceRecipients(
    campaign: Campaign,
  ): Promise<DistributionRecipientInput[]> {
    const contactIdSet = new Set<string>(campaign.contactIds.map((id) => String(id)));

    if (campaign.segmentId) {
      const segment = await this.segmentModel
        .findOne({
          _id: campaign.segmentId,
          workspaceId: campaign.workspaceId,
        })
        .lean()
        .exec();

      if (segment) {
        if (segment.type === SegmentType.STATIC) {
          for (const segmentContactId of segment.contactIds ?? []) {
            contactIdSet.add(String(segmentContactId));
          }
        } else {
          const dynamicContactIds = await this.findDynamicSegmentContactIds(
            campaign.workspaceId as Types.ObjectId,
            segment.filters as SegmentFilters,
          );
          for (const dynamicId of dynamicContactIds) {
            contactIdSet.add(dynamicId);
          }
        }
      }
    }

    if (!contactIdSet.size) {
      return [];
    }

    const contacts = await this.contactModel
      .find({
        workspaceId: campaign.workspaceId,
        _id: { $in: Array.from(contactIdSet).map((id) => this.toObjectId(id)) },
        subscriptionStatus: { $ne: ContactSubscriptionStatus.UNSUBSCRIBED },
      })
      .select('_id email phone')
      .lean()
      .exec();

    const existingRecipients = await this.campaignRecipientModel
      .find({
        campaignId: (campaign as any)._id,
        status: {
          $in: [
            CampaignRecipientStatus.QUEUED,
            CampaignRecipientStatus.SENDING,
            CampaignRecipientStatus.SENT,
            CampaignRecipientStatus.FAILED,
            CampaignRecipientStatus.SKIPPED,
            CampaignRecipientStatus.CANCELLED,
          ],
        },
      })
      .select('contactId')
      .lean()
      .exec();

    const excludedContactIds = new Set(existingRecipients.map((r) => String(r.contactId)));

    const recipients: DistributionRecipientInput[] = [];

    for (const contact of contacts) {
      if (excludedContactIds.has(String(contact._id))) {
        continue;
      }

      const address =
        campaign.channel === 'email'
          ? (contact.email ?? '').trim().toLowerCase()
          : this.normalizePhone(contact.phone ?? '');

      if (!address) {
        continue;
      }

      recipients.push({
        contactId: String(contact._id),
        address,
      });
    }

    return recipients;
  }

  private async findDynamicSegmentContactIds(
    workspaceId: Types.ObjectId,
    filters: SegmentFilters | undefined,
  ): Promise<string[]> {
    const query: Record<string, unknown> = { workspaceId };
    const tags = (filters?.tags ?? []).map((tag) => tag.trim().toLowerCase()).filter(Boolean);
    if (tags.length) {
      query.tags = { $all: tags };
    }
    if (filters?.subscriptionStatus) {
      query.subscriptionStatus = filters.subscriptionStatus;
    }
    if (filters?.emailStatus) {
      query.emailStatus = filters.emailStatus;
    }
    if (filters?.whatsappStatus) {
      query.whatsappStatus = filters.whatsappStatus;
    }

    const contacts = await this.contactModel.find(query).select('_id').lean().exec();
    return contacts.map((contact) => String(contact._id));
  }

  private normalizePhone(value: string): string {
    const trimmed = value.trim();
    if (!trimmed) {
      return '';
    }

    let normalized = trimmed.replace(/[^\d+]/g, '');
    if (normalized.startsWith('+')) {
      normalized = `+${normalized.slice(1).replace(/\+/g, '')}`;
    } else {
      normalized = normalized.replace(/\+/g, '');
    }

    return normalized;
  }

  private toObjectId(id: string): Types.ObjectId {
    if (!Types.ObjectId.isValid(id)) {
      throw new AppException(HttpStatus.BAD_REQUEST, 'INVALID_ID', 'Invalid ObjectId');
    }

    return new Types.ObjectId(id);
  }
}
