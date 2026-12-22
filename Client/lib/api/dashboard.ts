import { apiRequest } from '@/lib/api/fetcher';
import { fetchAllPages } from '@/lib/api/pagination';
import { getCampaigns } from '@/lib/api/campaigns';
import { getContacts } from '@/lib/api/contacts';
import type { Campaign } from '@/lib/types/campaign';
import type {
  DashboardActivityItem,
  DashboardOverview,
  DashboardQuickStat,
  DashboardTotals,
  DashboardTrendPoint,
} from '@/lib/types/dashboard';

function getRecord(input: unknown): Record<string, unknown> | null {
  if (input !== null && typeof input === 'object' && !Array.isArray(input)) {
    return input as Record<string, unknown>;
  }

  return null;
}

function getString(record: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.length > 0) {
      return value;
    }
  }

  return undefined;
}

function getHistoryItems(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) {
    return payload.filter(
      (item): item is Record<string, unknown> =>
        item !== null && typeof item === 'object' && !Array.isArray(item),
    );
  }

  const record = getRecord(payload);
  if (!record) {
    return [];
  }

  const candidate =
    (Array.isArray(record.items) && record.items) ||
    (Array.isArray(record.results) && record.results) ||
    (Array.isArray(record.data) && record.data) ||
    [];

  return candidate.filter(
    (item): item is Record<string, unknown> =>
      item !== null && typeof item === 'object' && !Array.isArray(item),
  );
}

function formatPercent(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `${safe.toFixed(1)}%`;
}

function computeRate(numerator: number, denominator: number): number {
  if (denominator <= 0) {
    return 0;
  }

  return (numerator / denominator) * 100;
}

function toRelativeTime(isoTimestamp: string): string {
  const timestamp = new Date(isoTimestamp).getTime();
  if (Number.isNaN(timestamp)) {
    return 'Unknown time';
  }

  const seconds = Math.max(1, Math.floor((Date.now() - timestamp) / 1000));

  if (seconds < 60) {
    return `${seconds}s ago`;
  }

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `${minutes}m ago`;
  }

  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours}h ago`;
  }

  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function toActivityChannel(value: string | undefined): DashboardActivityItem['channel'] {
  if (value === 'email' || value === 'whatsapp') {
    return value;
  }

  return 'system';
}

function normalizeEventLabel(eventType: string): string {
  const normalized = eventType.trim().toLowerCase();
  if (normalized === 'open') {
    return 'opened';
  }

  if (normalized === 'click') {
    return 'clicked';
  }

  return normalized.replace(/_/g, ' ');
}

function formatEventTitle(eventType: string, channel: DashboardActivityItem['channel']): string {
  const eventLabel = normalizeEventLabel(eventType);

  if (eventLabel === 'sent') {
    return `Message sent (${channel})`;
  }

  if (eventLabel === 'opened') {
    return 'Email opened';
  }

  if (eventLabel === 'clicked') {
    return 'Email clicked';
  }

  if (eventLabel === 'failed') {
    return `Delivery failed (${channel})`;
  }

  return `${eventLabel[0]?.toUpperCase() ?? ''}${eventLabel.slice(1)} (${channel})`;
}

function shortenId(value: string | undefined): string {
  if (!value) {
    return 'N/A';
  }

  if (value.length <= 10) {
    return value;
  }

  return `${value.slice(0, 6)}...${value.slice(-4)}`;
}

async function getRecentHistory(limit = 5): Promise<Record<string, unknown>[]> {
  const payload = await apiRequest<unknown>({
    method: 'GET',
    url: '/history',
    params: {
      page: 1,
      limit,
    },
  });

  return getHistoryItems(payload);
}

type CampaignStatsSnapshot = {
  totalCampaigns: number;
  emailSent: number;
  emailOpened: number;
  emailClicked: number;
  emailFailed: number;
  whatsappSent: number;
  whatsappDeliveredOrRead: number;
};

function toSafeNumber(value: number | undefined): number {
  if (!Number.isFinite(value)) {
    return 0;
  }

  return value as number;
}

async function fetchAllCampaigns(): Promise<Campaign[]> {
  return fetchAllPages<Campaign>(async (page, limit) => getCampaigns({ page, limit }), {
    pageLimit: 100,
    maxPages: 1000,
  });
}

function computeCampaignSnapshot(campaigns: Campaign[]): CampaignStatsSnapshot {
  return campaigns.reduce<CampaignStatsSnapshot>(
    (acc, campaign) => {
      acc.totalCampaigns += 1;

      const stats = campaign.stats;
      if (!stats) {
        return acc;
      }

      if (campaign.channel === 'email') {
        const sent = toSafeNumber(stats.sentRecipients);
        acc.emailSent += sent;
        acc.emailOpened += Math.min(sent, toSafeNumber(stats.uniqueOpenCount));
        acc.emailClicked += Math.min(sent, toSafeNumber(stats.uniqueClickCount));
        acc.emailFailed += toSafeNumber(stats.failedRecipients);
      } else {
        acc.whatsappSent +=
          toSafeNumber(stats.whatsappSentCount) || toSafeNumber(stats.sentRecipients);
        acc.whatsappDeliveredOrRead += Math.max(
          toSafeNumber(stats.whatsappDeliveredCount),
          toSafeNumber(stats.whatsappReadCount),
        );
      }

      return acc;
    },
    {
      totalCampaigns: 0,
      emailSent: 0,
      emailOpened: 0,
      emailClicked: 0,
      emailFailed: 0,
      whatsappSent: 0,
      whatsappDeliveredOrRead: 0,
    },
  );
}

async function getCampaignStatsSnapshot(): Promise<CampaignStatsSnapshot> {
  return computeCampaignSnapshot(await fetchAllCampaigns());
}

/** Per-day sending activity, keyed off each campaign's send/created date. Powers
 *  the dashboard's sending-activity trend chart — all real, no synthetic points. */
function buildTrend(campaigns: Campaign[]): DashboardTrendPoint[] {
  const byDay = new Map<string, { emailSent: number; whatsappSent: number }>();

  for (const campaign of campaigns) {
    const dateStr = campaign.startedAt ?? campaign.completedAt ?? campaign.createdAt;
    if (!dateStr) continue;
    const date = new Date(dateStr);
    if (Number.isNaN(date.getTime())) continue;
    const key = date.toISOString().slice(0, 10);

    const stats = campaign.stats;
    const emailSent = campaign.channel === 'email' ? toSafeNumber(stats?.sentRecipients) : 0;
    const whatsappSent =
      campaign.channel === 'email'
        ? 0
        : toSafeNumber(stats?.whatsappSentCount) || toSafeNumber(stats?.sentRecipients);

    const current = byDay.get(key) ?? { emailSent: 0, whatsappSent: 0 };
    current.emailSent += emailSent;
    current.whatsappSent += whatsappSent;
    byDay.set(key, current);
  }

  return [...byDay.entries()]
    .map(([date, value]) => ({ date, emailSent: value.emailSent, whatsappSent: value.whatsappSent }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

function toDashboardQuickStats(snapshot: CampaignStatsSnapshot): DashboardQuickStat[] {
  const emailSent = snapshot.emailSent;
  const emailOpened = snapshot.emailOpened;
  const emailClicked = snapshot.emailClicked;
  const emailFailed = snapshot.emailFailed;
  const whatsappSent = snapshot.whatsappSent;
  const whatsappDelivered = snapshot.whatsappDeliveredOrRead;

  return [
    {
      id: 'email-open-rate',
      label: 'Email Open Rate',
      value: formatPercent(computeRate(emailOpened, emailSent)),
      helper: `${emailOpened} emails opened out of ${emailSent} sent`,
    },
    {
      id: 'email-click-rate',
      label: 'Email Click Rate',
      value: formatPercent(computeRate(emailClicked, emailSent)),
      helper: `${emailClicked} emails clicked out of ${emailSent} sent`,
    },
    {
      id: 'delivery-health',
      label: 'Email Failure Rate',
      value: formatPercent(computeRate(emailFailed, emailSent)),
      helper: `${emailFailed} failed sends`,
    },
    {
      id: 'whatsapp-delivery-rate',
      label: 'WhatsApp Delivery',
      value: formatPercent(computeRate(whatsappDelivered, whatsappSent)),
      helper: `${whatsappDelivered} delivered/read of ${whatsappSent} sent`,
    },
  ];
}

export async function getDashboardTotals(): Promise<DashboardTotals> {
  const [contacts, snapshot] = await Promise.all([
    getContacts({ page: 1, limit: 1 }),
    getCampaignStatsSnapshot(),
  ]);

  return {
    totalContacts: contacts.pagination.total,
    totalCampaigns: snapshot.totalCampaigns,
    totalEmailsSent: snapshot.emailSent,
    totalWhatsAppMessages: snapshot.whatsappSent,
  };
}

export async function getDashboardQuickStats(): Promise<DashboardQuickStat[]> {
  const snapshot = await getCampaignStatsSnapshot();
  return toDashboardQuickStats(snapshot);
}

export async function getDashboardRecentActivity(): Promise<DashboardActivityItem[]> {
  const events = await getRecentHistory(5);

  return events.map((item, index) => {
    const channel = toActivityChannel(getString(item, ['channel']));
    const eventType = getString(item, ['eventType']) ?? 'event';
    const campaignId = getString(item, ['campaignId']);
    const contactId = getString(item, ['contactId']);
    const timestamp = getString(item, ['timestamp']) ?? '';

    return {
      id: getString(item, ['id', '_id']) ?? `history-${index}`,
      title: formatEventTitle(eventType, channel),
      description: `Campaign ${shortenId(campaignId)} | Contact ${shortenId(contactId)}`,
      timestamp: toRelativeTime(timestamp),
      channel,
    };
  });
}

export async function getDashboardOverview(
  access: { contacts: boolean; campaigns: boolean; history: boolean } = {
    contacts: true,
    campaigns: true,
    history: true,
  },
): Promise<DashboardOverview> {
  const [contacts, campaigns, recentActivity, engagement] = await Promise.all([
    access.contacts ? getContacts({ page: 1, limit: 1 }) : Promise.resolve(null),
    access.campaigns ? fetchAllCampaigns() : Promise.resolve([]),
    access.history ? getDashboardRecentActivity() : Promise.resolve([]),
    access.campaigns
      ? apiRequest<{ openers: number; clickers: number }>({
          method: 'GET',
          url: '/campaigns/email-engagement',
        }).catch(() => null)
      : Promise.resolve(null),
  ]);

  const snapshot = computeCampaignSnapshot(campaigns);
  const trend = buildTrend(campaigns);

  const totals: DashboardTotals = {
    totalContacts: contacts?.pagination.total ?? 0,
    totalCampaigns: snapshot.totalCampaigns,
    totalEmailsSent: snapshot.emailSent,
    totalWhatsAppMessages: snapshot.whatsappSent,
  };

  const quickStats = toDashboardQuickStats(snapshot);

  return {
    availability: access,
    totals,
    metrics: {
      emailSent: snapshot.emailSent,
      emailOpened: snapshot.emailOpened,
      emailClicked: snapshot.emailClicked,
      uniqueOpeners: engagement?.openers ?? null,
      uniqueClickers: engagement?.clickers ?? null,
      emailFailed: snapshot.emailFailed,
      whatsappSent: snapshot.whatsappSent,
      whatsappDeliveredOrRead: snapshot.whatsappDeliveredOrRead,
    },
    quickStats,
    recentActivity,
    trend,
  };
}
