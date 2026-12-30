import { CheckCircle2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import {
  CAMPAIGN_SENDING_PROFILES,
  type Campaign,
  type CampaignSendingProfile,
} from '@/lib/types/campaign';

export const SENDING_PROFILES = {
  custom: {
    label: 'Custom limits',
    volume: 'Use your own daily cap and ramp settings.',
    pacing: 'Account pacing applies',
  },
  safe: {
    label: 'Safe limits',
    volume: 'Start at 20 per day, increase by 10% daily, up to 100.',
    pacing: '50/hour · 50–80 seconds apart',
  },
  balanced: {
    label: 'Balanced limits',
    volume: 'Start at 50 per day, add 20 daily, up to 200.',
    pacing: '25/hour · 120–180 seconds apart',
  },
  priority: {
    label: 'Priority Sending',
    volume: 'Pauses every other campaign, sends this one first, then resumes them.',
    pacing: 'Uses your own daily cap and pacing below',
  },
};

export function campaignPauseLabel(campaign: Campaign) {
  if (campaign.status !== 'paused') return null;
  switch (campaign.stopReason) {
    case 'hourly sending limit reached':
      return 'Hourly sending limit reached';
    case 'daily sending limit reached':
      return 'Daily sending limit reached';
    case 'circuit breaker triggered':
      return 'Repeated delivery failures';
    case 'paused for priority sending':
      return 'Paused for priority sending';
    default:
      return campaign.limitFailedAt || campaign.stopReason === 'system limit reached'
        ? 'Sending limit reached'
        : null;
  }
}

export function CampaignSendingProfilePicker({
  value,
  onChange,
  dailyCap,
}: {
  value: CampaignSendingProfile;
  dailyCap?: number | null;
  onChange: (profile: CampaignSendingProfile) => void;
}) {
  return (
    <fieldset className="@container min-w-0 space-y-2">
      <legend className="text-sm font-semibold text-zinc-900">Sending limits</legend>
      <div className="grid gap-2 @2xl:grid-cols-4">
        {CAMPAIGN_SENDING_PROFILES.map((profile) => {
          const selected = value === profile;
          const { label, volume, pacing } = SENDING_PROFILES[profile];
          return (
            <button
              key={profile}
              type="button"
              aria-pressed={selected}
              onClick={() => onChange(profile)}
              className={`flex flex-col gap-1.5 rounded-lg border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 ${
                selected
                  ? 'border-sky-600 bg-sky-50 ring-1 ring-sky-600'
                  : 'border-zinc-200 bg-white hover:border-sky-300'
              }`}
            >
              <span className="flex w-full items-center justify-between gap-2 text-sm font-semibold text-zinc-900">
                {label}
                {selected && <CheckCircle2 aria-hidden className="size-4 text-sky-700" />}
              </span>
              <span className="text-xs leading-5 text-zinc-600">{volume}</span>
              <span className="mt-auto text-xs font-medium text-slate-700">{pacing}</span>
            </button>
          );
        })}
      </div>
      {value === 'priority' && (
        <p className="text-xs leading-5 text-amber-700" aria-live="polite">
          Starting this campaign pauses every other running or scheduled campaign in this
          workspace. They resume automatically when this campaign completes, is cancelled, or
          fails. Manually paused campaigns are not touched.
        </p>
      )}
      {value !== 'custom' && value !== 'priority' && (
        <p className="text-xs leading-5 text-zinc-600" aria-live="polite">
          Limits apply per sender over a rolling 24 hours. Lower business and sender limits apply.
          {value === 'safe' && dailyCap && dailyCap < 100 && (
            <> This campaign also has a daily cap of {dailyCap}.</>
          )}
          {value === 'balanced' && (
            <>
              {' '}
              Each sender earns an increase after a day of sending without a recorded hard bounce or
              spam complaint.
            </>
          )}
        </p>
      )}
    </fieldset>
  );
}

export function CampaignSendingProfileBadge({
  campaign,
}: {
  campaign: Pick<Campaign, 'channel' | 'sendingProfile'>;
}) {
  const profile = campaign.sendingProfile;
  if (campaign.channel !== 'email' || !profile || profile === 'custom') return null;
  if (profile === 'priority') {
    return (
      <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-800">
        {SENDING_PROFILES.priority.label}
      </Badge>
    );
  }
  return (
    <Badge
      variant="outline"
      className={
        profile === 'balanced'
          ? 'border-sky-200 bg-sky-50 text-sky-800'
          : 'border-emerald-200 bg-emerald-50 text-emerald-800'
      }
    >
      {SENDING_PROFILES[profile].label}
    </Badge>
  );
}
