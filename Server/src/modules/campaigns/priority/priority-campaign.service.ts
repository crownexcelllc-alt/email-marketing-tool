import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AuditService } from '../../audit/audit.service';
import { ActivityLogLevel, ActivityLogSource } from '../../audit/schemas/activity-log.schema';
import { QueueService } from '../../queue/queue.service';
import {
  CAMPAIGN_STOP_REASON_PRIORITY,
  CampaignSendingProfile,
  CampaignStatus,
} from '../constants/campaign.enums';
import { Campaign } from '../schemas/campaign.schema';
import { CampaignRecipientStatus } from '../constants/campaign.enums';
import { CampaignRecipient } from '../schemas/campaign-recipient.schema';

/**
 * Priority Sending: while a priority campaign runs, every other RUNNING /
 * SCHEDULED campaign in the same workspace is paused (tagged so only those
 * auto-resume). Queued BullMQ send jobs are harmless: send workers already
 * no-op a PAUSED campaign and return its recipients to PENDING. When the
 * priority campaign reaches a terminal state (completed / cancelled /
 * failed), the tagged campaigns are resumed and their schedulers re-enqueued.
 */
@Injectable()
export class PriorityCampaignService {
  private readonly logger = new Logger(PriorityCampaignService.name);

  constructor(
    @InjectModel(Campaign.name)
    private readonly campaignModel: Model<Campaign>,
    @InjectModel(CampaignRecipient.name)
    private readonly campaignRecipientModel: Model<CampaignRecipient>,
    private readonly queueService: QueueService,
    private readonly auditService: AuditService,
  ) {}

  private log(
    workspaceId: string,
    campaignId: string,
    campaignName: string,
    action: string,
    details?: Record<string, unknown>,
  ): void {
    try {
      this.auditService.record({
        source: ActivityLogSource.SYSTEM,
        level: ActivityLogLevel.INFO,
        category: 'campaigns',
        action: action.replace('{campaign}', `"${campaignName}"`),
        success: true,
        workspaceId,
        details: { campaignId, ...details },
      });
    } catch {
      return;
    }
  }

  /** Pause all other active campaigns in the workspace; returns paused ids. */
  async pauseOtherCampaigns(priorityCampaignId: Types.ObjectId): Promise<string[]> {
    const priority = await this.campaignModel.findById(priorityCampaignId).exec();
    if (!priority) return [];

    const others = await this.campaignModel
      .find({
        workspaceId: priority.workspaceId,
        _id: { $ne: priority._id },
        status: { $in: [CampaignStatus.RUNNING, CampaignStatus.SCHEDULED] },
      })
      .select('_id name status')
      .lean()
      .exec();

    const pausedIds: string[] = [];
    const now = new Date();
    for (const other of others) {
      const result = await this.campaignModel
        .updateOne(
          {
            _id: other._id,
            status: { $in: [CampaignStatus.RUNNING, CampaignStatus.SCHEDULED] },
          },
          {
            $set: {
              status: CampaignStatus.PAUSED,
              stoppedAt: now,
              stopReason: CAMPAIGN_STOP_REASON_PRIORITY,
            },
          },
        )
        .exec();
      if (result.modifiedCount > 0) {
        pausedIds.push(String(other._id));
        this.log(
          priority.workspaceId.toString(),
          String(other._id),
          other.name,
          '{campaign} paused — priority campaign is sending',
        );
      }
    }

    const prior = (priority.priorityPausedCampaignIds ?? []).map((id) => String(id));
    const merged = Array.from(new Set([...prior, ...pausedIds]));
    // Only write when this call actually preempted someone: a resume that
    // re-enters start() must not erase the list resumePriorityCampaign
    // is about to consume.
    if (pausedIds.length) {
      await this.campaignModel
        .updateOne({ _id: priority._id }, { $set: { priorityPausedCampaignIds: merged } })
        .exec();
    }
    return merged;
  }

  /**
   * Resume every campaign this priority campaign paused. Call only after the
   * priority campaign is in a terminal state, so scheduler/send guards pass.
   * Guarded on the priority stopReason: a manually paused campaign keeps
   * its list until it is resumed and later finishes.
   */
  async resumePriorityCampaign(priorityCampaignId: Types.ObjectId): Promise<void> {
    const priority = await this.campaignModel.findById(priorityCampaignId).exec();
    if (!priority || priority.sendingProfile !== CampaignSendingProfile.PRIORITY) return;
    if (priority.stopReason === CAMPAIGN_STOP_REASON_PRIORITY) return;

    const pausedIds = (priority.priorityPausedCampaignIds ?? []).map((id) => String(id));
    if (!pausedIds.length) return;

    await this.campaignModel
      .updateOne({ _id: priority._id }, { $set: { priorityPausedCampaignIds: [] } })
      .exec();

    for (const pausedId of pausedIds) {
      const result = await this.campaignModel
        .updateOne(
          {
            _id: pausedId,
            workspaceId: priority.workspaceId,
            status: CampaignStatus.PAUSED,
            stopReason: CAMPAIGN_STOP_REASON_PRIORITY,
          },
          {
            $set: {
              status: CampaignStatus.RUNNING,
              stoppedAt: null,
              stopReason: null,
              limitFailedAt: null,
              limitResumeAt: null,
              'stats.limitFailedRecipients': 0,
            },
          },
        )
        .exec();
      if (result.modifiedCount === 0) continue;

      // Same recipient reset resume() performs for a paused campaign.
      await this.campaignRecipientModel
        .updateMany(
          {
            campaignId: pausedId,
            status: { $in: [CampaignRecipientStatus.QUEUED, CampaignRecipientStatus.SENDING] },
          },
          { $set: { status: CampaignRecipientStatus.PENDING } },
        )
        .exec();

      const paused = await this.campaignModel.findById(pausedId).select('name').lean().exec();
      this.log(
        priority.workspaceId.toString(),
        pausedId,
        paused?.name ?? pausedId,
        '{campaign} resumed — priority campaign finished',
      );
      try {
        await this.queueService.enqueueCampaignScheduler({
          campaignId: pausedId,
          workspaceId: priority.workspaceId.toString(),
        });
      } catch (error) {
        this.logger.warn(
          `Priority resume: scheduler enqueue failed campaign=${pausedId}: ${String(error)}`,
        );
      }
    }
  }
}
