import {
  CampaignChannel,
  CampaignSendingProfile,
  SAFE_CAMPAIGN_SENDING_LIMITS,
} from './constants/campaign.enums';

interface CampaignSendingProfileInput {
  channel: CampaignChannel;
  sendingProfile?: CampaignSendingProfile;
  sendingProfileStartedAt?: Date | null;
  startedAt?: Date | null;
  createdAt?: Date;
}

export function isSafeEmailCampaign(campaign: CampaignSendingProfileInput): boolean {
  return (
    campaign.channel === CampaignChannel.EMAIL &&
    campaign.sendingProfile === CampaignSendingProfile.SAFE
  );
}

export function resolveSafeCampaignDailyLimit(
  campaign: CampaignSendingProfileInput,
  now = new Date(),
): number {
  const rampStartedAt =
    campaign.sendingProfileStartedAt ?? campaign.startedAt ?? campaign.createdAt ?? now;
  const daysElapsed = Math.max(
    0,
    Math.floor((now.getTime() - new Date(rampStartedAt).getTime()) / (24 * 60 * 60 * 1000)),
  );

  return Math.min(
    Math.ceil(
      SAFE_CAMPAIGN_SENDING_LIMITS.startDaily *
        (1 + SAFE_CAMPAIGN_SENDING_LIMITS.dailyGrowthRate) ** daysElapsed,
    ),
    SAFE_CAMPAIGN_SENDING_LIMITS.maxDaily,
  );
}

export function resolveSafeCampaignPacing(
  configuredMinDelaySeconds: number,
  configuredMaxDelaySeconds: number,
): { minDelaySeconds: number; maxDelaySeconds: number } {
  if (configuredMaxDelaySeconds < SAFE_CAMPAIGN_SENDING_LIMITS.minDelaySeconds) {
    return {
      minDelaySeconds: SAFE_CAMPAIGN_SENDING_LIMITS.minDelaySeconds,
      maxDelaySeconds: SAFE_CAMPAIGN_SENDING_LIMITS.maxDelaySeconds,
    };
  }

  const minDelaySeconds = Math.max(
    configuredMinDelaySeconds,
    SAFE_CAMPAIGN_SENDING_LIMITS.minDelaySeconds,
  );
  const maxDelaySeconds =
    configuredMinDelaySeconds >= SAFE_CAMPAIGN_SENDING_LIMITS.maxDelaySeconds
      ? Math.max(configuredMaxDelaySeconds, minDelaySeconds)
      : Math.max(
          minDelaySeconds,
          Math.min(configuredMaxDelaySeconds, SAFE_CAMPAIGN_SENDING_LIMITS.maxDelaySeconds),
        );

  return { minDelaySeconds, maxDelaySeconds };
}
