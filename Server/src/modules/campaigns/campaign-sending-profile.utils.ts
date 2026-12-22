import {
  BALANCED_CAMPAIGN_SENDING_LIMITS,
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
  dailyCap?: number | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function sendingProfileDay(campaign: CampaignSendingProfileInput, now: Date) {
  const start = campaign.sendingProfileStartedAt ?? campaign.startedAt ?? campaign.createdAt ?? now;
  const startMs = new Date(start).getTime();
  const dayIndex = Math.max(0, Math.floor((now.getTime() - startMs) / DAY_MS));
  const today = startMs + dayIndex * DAY_MS;
  return { dayIndex, previousStart: new Date(today - DAY_MS), todayStart: new Date(today) };
}

export function resolveEmailPreset(
  campaign: CampaignSendingProfileInput,
  now = new Date(),
  balancedIncreases?: number,
) {
  if (campaign.channel !== CampaignChannel.EMAIL) return null;

  if (campaign.sendingProfile === CampaignSendingProfile.BALANCED) {
    const limits = BALANCED_CAMPAIGN_SENDING_LIMITS;
    // The scheduler uses the nominal ceiling. The worker supplies the sender's
    // earned increases, so a held day never causes a catch-up jump.
    const { dayIndex } = sendingProfileDay(campaign, now);
    const steps = Math.min(dayIndex, balancedIncreases ?? dayIndex);
    return {
      ...limits,
      dailyLimit: Math.min(limits.startDaily + steps * limits.dailyStep, limits.maxDaily),
      hourlyLimit: limits.hourly,
    };
  }

  if (campaign.sendingProfile === CampaignSendingProfile.SAFE) {
    const limits = SAFE_CAMPAIGN_SENDING_LIMITS;
    const { dayIndex } = sendingProfileDay(campaign, now);
    const campaignCap = campaign.dailyCap ?? Number.MAX_SAFE_INTEGER;
    return {
      ...limits,
      dailyLimit: Math.min(
        Math.ceil(limits.startDaily * (1 + limits.dailyGrowthRate) ** dayIndex),
        limits.maxDaily,
        campaignCap,
      ),
      hourlyLimit: Math.min(limits.hourly, campaignCap),
    };
  }

  return null;
}

export function resolvePresetPacing(
  limits: { minDelaySeconds: number; maxDelaySeconds: number },
  configuredMinDelaySeconds: number,
  configuredMaxDelaySeconds: number,
): { minDelaySeconds: number; maxDelaySeconds: number } {
  if (configuredMaxDelaySeconds < limits.minDelaySeconds) {
    return {
      minDelaySeconds: limits.minDelaySeconds,
      maxDelaySeconds: limits.maxDelaySeconds,
    };
  }

  const minDelaySeconds = Math.max(configuredMinDelaySeconds, limits.minDelaySeconds);
  const maxDelaySeconds =
    configuredMinDelaySeconds >= limits.maxDelaySeconds
      ? Math.max(configuredMaxDelaySeconds, minDelaySeconds)
      : Math.max(minDelaySeconds, Math.min(configuredMaxDelaySeconds, limits.maxDelaySeconds));

  return { minDelaySeconds, maxDelaySeconds };
}
