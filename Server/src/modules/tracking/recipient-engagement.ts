import type { PipelineStage, Types } from 'mongoose';
import { CampaignRecipientStatus } from '../campaigns/constants/campaign.enums';
import { TrackingEventType } from './constants/tracking.enums';

// Only count activity for a current, successfully sent recipient. Restarting a
// cancelled campaign can replace its recipient rows while retaining older events.
export function recipientEngagement(
  recipients: string,
  workspaceId: Types.ObjectId,
  campaignIds: Types.ObjectId[],
): PipelineStage[] {
  return [
    { $match: { campaignId: { $in: campaignIds } } },
    {
      $group: {
        _id: '$campaignRecipientId',
        opens: { $sum: { $cond: [{ $eq: ['$eventType', TrackingEventType.OPEN] }, 1, 0] } },
        clicks: { $sum: { $cond: [{ $eq: ['$eventType', TrackingEventType.CLICK] }, 1, 0] } },
      },
    },
    {
      $lookup: {
        from: recipients,
        localField: '_id',
        foreignField: '_id',
        as: 'recipient',
      },
    },
    { $unwind: '$recipient' },
    {
      $match: {
        'recipient.workspaceId': workspaceId,
        'recipient.status': CampaignRecipientStatus.SENT,
        'recipient.campaignId': { $in: campaignIds },
      },
    },
  ];
}

export function engagementTotals(
  recipients: string,
  workspaceId: Types.ObjectId,
  campaignId: Types.ObjectId,
): PipelineStage[] {
  return [
    ...recipientEngagement(recipients, workspaceId, [campaignId]),
    {
      $group: {
        _id: null,
        openCount: { $sum: '$opens' },
        clickCount: { $sum: '$clicks' },
        uniqueOpenCount: { $sum: { $cond: ['$opens', 1, 0] } },
        uniqueClickCount: { $sum: { $cond: ['$clicks', 1, 0] } },
      },
    },
  ];
}
