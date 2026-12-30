export enum CampaignChannel {
  EMAIL = 'email',
  WHATSAPP = 'whatsapp',
}

export enum CampaignStatus {
  DRAFT = 'draft',
  SCHEDULED = 'scheduled',
  RUNNING = 'running',
  PAUSED = 'paused',
  COMPLETED = 'completed',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
}

export enum CampaignDistributionStrategy {
  ROUND_ROBIN = 'round_robin',
  WEIGHTED_BY_DAILY_LIMIT = 'weighted_by_daily_limit',
}

export enum CampaignSendingProfile {
  CUSTOM = 'custom',
  SAFE = 'safe',
  BALANCED = 'balanced',
  PRIORITY = 'priority',
}

export const SAFE_CAMPAIGN_SENDING_LIMITS = {
  startDaily: 20,
  dailyGrowthRate: 0.1,
  maxDaily: 100,
  hourly: 50,
  minDelaySeconds: 50,
  maxDelaySeconds: 80,
} as const;

export const BALANCED_CAMPAIGN_SENDING_LIMITS = {
  startDaily: 50,
  dailyStep: 20,
  maxDaily: 200,
  hourly: 25,
  minDelaySeconds: 120,
  maxDelaySeconds: 180,
} as const;

export enum CampaignRecipientStatus {
  PENDING = 'pending',
  QUEUED = 'queued',
  SENDING = 'sending',
  SENT = 'sent',
  FAILED = 'failed',
  SKIPPED = 'skipped',
  CANCELLED = 'cancelled',
}

export const CAMPAIGN_STOP_REASON_MANUAL = 'manually stopped';
export const CAMPAIGN_STOP_REASON_PRIORITY = 'paused for priority sending';
export const CAMPAIGN_STOP_REASON_DAILY_LIMIT = 'daily sending limit reached';
export const DAILY_LIMIT_FAILURE_PATTERN = /daily sending limit|daily user sending limit exceeded/i;

export const CAMPAIGN_CHANNEL_VALUES = Object.values(CampaignChannel);
export const CAMPAIGN_STATUS_VALUES = Object.values(CampaignStatus);
export const CAMPAIGN_DISTRIBUTION_STRATEGY_VALUES = Object.values(CampaignDistributionStrategy);
export const CAMPAIGN_SENDING_PROFILE_VALUES = Object.values(CampaignSendingProfile);
export const CAMPAIGN_RECIPIENT_STATUS_VALUES = Object.values(CampaignRecipientStatus);
