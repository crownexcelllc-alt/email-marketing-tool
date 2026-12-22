export interface DashboardTotals {
  totalContacts: number;
  totalCampaigns: number;
  totalEmailsSent: number;
  totalWhatsAppMessages: number;
}

export interface DashboardQuickStat {
  id: string;
  label: string;
  value: string;
  helper: string;
}

export type DashboardActivityChannel = 'email' | 'whatsapp' | 'system';

export interface DashboardActivityItem {
  id: string;
  title: string;
  description: string;
  timestamp: string;
  channel: DashboardActivityChannel;
}

export interface DashboardMetrics {
  emailSent: number;
  emailOpened: number;
  emailClicked: number;
  uniqueOpeners: number | null;
  uniqueClickers: number | null;
  emailFailed: number;
  whatsappSent: number;
  whatsappDeliveredOrRead: number;
}

/** One day of sending activity, derived from campaign send dates + counts. */
export interface DashboardTrendPoint {
  date: string; // YYYY-MM-DD (UTC)
  emailSent: number;
  whatsappSent: number;
}

export interface DashboardOverview {
  availability: {
    contacts: boolean;
    campaigns: boolean;
    history: boolean;
  };
  totals: DashboardTotals;
  metrics: DashboardMetrics;
  quickStats: DashboardQuickStat[];
  recentActivity: DashboardActivityItem[];
  trend: DashboardTrendPoint[];
}

