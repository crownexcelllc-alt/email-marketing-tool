'use client';

import { BarChart3, Gauge, Mail, Megaphone, PieChart, RefreshCw, Users } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ChannelDonutChart } from '@/components/dashboard/charts/channel-donut-chart';
import { EngagementBarChart } from '@/components/dashboard/charts/engagement-bar-chart';
import { RateGauge } from '@/components/dashboard/charts/rate-gauge';
import { DashboardOverviewSkeleton } from '@/components/dashboard/dashboard-overview-skeleton';
import { RecentActivityCard } from '@/components/dashboard/recent-activity-card';
import { StatCard } from '@/components/dashboard/stat-card';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getDashboardOverview } from '@/lib/api/dashboard';
import { HttpClientError } from '@/lib/api/errors';
import type { DashboardOverview as DashboardOverviewData } from '@/lib/types/dashboard';
import { formatNumber } from '@/lib/utils';

function getErrorMessage(error: unknown): string {
  if (error instanceof HttpClientError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Unable to load dashboard data right now.';
}

function greetingFor(date: Date): string {
  const hour = date.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function rate(numerator: number, denominator: number): number {
  return denominator > 0 ? (numerator / denominator) * 100 : 0;
}

// Section wrapper that applies a subtle staggered entrance.
function Rise({
  delay,
  className,
  children,
}: {
  delay: number;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`dash-rise ${className ?? ''}`} style={{ animationDelay: `${delay}ms` }}>
      {children}
    </div>
  );
}

export function DashboardOverview() {
  const [data, setData] = useState<DashboardOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async (silent = false) => {
    if (silent) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);

    try {
      const response = await getDashboardOverview();
      setData(response);
    } catch (err: unknown) {
      const message = getErrorMessage(err);
      setError(message);
      if (!silent) toast.error(message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  // Background refresh — silent, so it never flashes the loading skeleton.
  useEffect(() => {
    const interval = window.setInterval(() => void loadDashboard(true), 15000);
    return () => window.clearInterval(interval);
  }, [loadDashboard]);

  if (loading) {
    return <DashboardOverviewSkeleton />;
  }

  if (!data || error) {
    return (
      <Card className="border-zinc-800 bg-zinc-900/70 text-zinc-100">
        <CardHeader>
          <CardTitle className="text-base">Dashboard unavailable</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-zinc-600">{error ?? 'No dashboard data found.'}</p>
          <Button
            variant="outline"
            className="border-zinc-700 text-zinc-200 hover:bg-zinc-800"
            onClick={() => void loadDashboard()}
          >
            Retry
          </Button>
        </CardContent>
      </Card>
    );
  }

  const m = data.metrics;
  const engagementData = [
    { name: 'Sent', value: m.emailSent, color: '#0ea5e9' },
    { name: 'Opened', value: m.emailOpened, color: '#10b981' },
    { name: 'Clicked', value: m.emailClicked, color: '#8b5cf6' },
    { name: 'Failed', value: m.emailFailed, color: '#f43f5e' },
  ];
  const channelData = [
    { name: 'Email', value: m.emailSent, color: '#6366f1' },
    { name: 'WhatsApp', value: m.whatsappSent, color: '#f59e0b' },
  ];

  return (
    <section className="space-y-6">
      {/* Hero banner — inline gradient survives the light-mode class normalization. */}
      <Rise delay={0}>
        <div
          className="relative overflow-hidden rounded-2xl p-6 text-white shadow-lg sm:p-8"
          style={{ backgroundImage: 'linear-gradient(120deg, #4f46e5 0%, #7c3aed 48%, #2563eb 100%)' }}
        >
          <div
            aria-hidden
            className="pointer-events-none absolute -right-16 -top-16 h-52 w-52 rounded-full"
            style={{ background: 'radial-gradient(circle, rgba(255,255,255,0.22), transparent 70%)' }}
          />
          <div
            aria-hidden
            className="pointer-events-none absolute -bottom-20 left-24 h-48 w-48 rounded-full"
            style={{ background: 'radial-gradient(circle, rgba(255,255,255,0.14), transparent 70%)' }}
          />
          <div className="relative flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-medium backdrop-blur">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-300" />
                Live · updates every 15s
              </div>
              <h2 className="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl">
                {greetingFor(new Date())}, welcome back 👋
              </h2>
              <p className="mt-1 max-w-xl text-sm text-white/70">
                Your audience reach, campaign throughput, and cross-channel performance — all in one
                place.
              </p>
            </div>
            <Button
              variant="outline"
              className="shrink-0 border-white/30 bg-white/10 text-white hover:bg-white/20"
              onClick={() => void loadDashboard(true)}
              disabled={refreshing}
            >
              <RefreshCw className={`mr-2 h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
          </div>
        </div>
      </Rise>

      {/* Top KPIs */}
      <Rise delay={60} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Total Contacts"
          value={formatNumber(data.totals.totalContacts)}
          helper="Audience records in workspace"
          icon={Users}
          accent="sky"
        />
        <StatCard
          label="Total Campaigns"
          value={formatNumber(data.totals.totalCampaigns)}
          helper="All-time created campaigns"
          icon={Megaphone}
          accent="violet"
        />
        <StatCard
          label="Emails Sent"
          value={formatNumber(data.totals.totalEmailsSent)}
          helper="Delivered + attempted sends"
          icon={Mail}
          accent="emerald"
        />
        <StatCard
          label="WhatsApp Messages"
          value={formatNumber(data.totals.totalWhatsAppMessages)}
          helper="Template and session sends"
          icon={BarChart3}
          accent="amber"
        />
      </Rise>

      {/* Charts: engagement funnel + channel mix */}
      <Rise delay={120} className="grid gap-4 xl:grid-cols-3">
        <Card className="border-zinc-800 bg-zinc-900/70 text-zinc-100 xl:col-span-2">
          <CardHeader className="flex flex-row items-center gap-2 space-y-0">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-500/10 text-sky-600">
              <Mail className="h-4 w-4" />
            </div>
            <div>
              <CardTitle className="text-base">Email Engagement</CardTitle>
              <p className="text-xs text-zinc-600">Sent → opened → clicked, plus failures</p>
            </div>
          </CardHeader>
          <CardContent>
            <EngagementBarChart data={engagementData} />
          </CardContent>
        </Card>

        <Card className="border-zinc-800 bg-zinc-900/70 text-zinc-100">
          <CardHeader className="flex flex-row items-center gap-2 space-y-0">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-violet-500/10 text-violet-600">
              <PieChart className="h-4 w-4" />
            </div>
            <div>
              <CardTitle className="text-base">Channel Mix</CardTitle>
              <p className="text-xs text-zinc-600">Share of total sends</p>
            </div>
          </CardHeader>
          <CardContent>
            <ChannelDonutChart data={channelData} />
          </CardContent>
        </Card>
      </Rise>

      {/* Rates (gauges) + recent activity */}
      <Rise delay={180} className="grid gap-4 xl:grid-cols-3">
        <Card className="border-zinc-800 bg-zinc-900/70 text-zinc-100 xl:col-span-2">
          <CardHeader className="flex flex-row items-center gap-2 space-y-0">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600">
              <Gauge className="h-4 w-4" />
            </div>
            <div>
              <CardTitle className="text-base">Delivery &amp; Rates</CardTitle>
              <p className="text-xs text-zinc-600">Engagement and deliverability health</p>
            </div>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-6 py-2 sm:grid-cols-4">
            <RateGauge
              label="Open Rate"
              value={rate(m.emailOpened, m.emailSent)}
              helper={`${formatNumber(m.emailOpened)} of ${formatNumber(m.emailSent)}`}
              color="#10b981"
            />
            <RateGauge
              label="Click Rate"
              value={rate(m.emailClicked, m.emailSent)}
              helper={`${formatNumber(m.emailClicked)} of ${formatNumber(m.emailSent)}`}
              color="#8b5cf6"
            />
            <RateGauge
              label="Failure Rate"
              value={rate(m.emailFailed, m.emailSent)}
              helper={`${formatNumber(m.emailFailed)} failed`}
              color="#f43f5e"
            />
            <RateGauge
              label="WhatsApp Delivery"
              value={rate(m.whatsappDeliveredOrRead, m.whatsappSent)}
              helper={`${formatNumber(m.whatsappDeliveredOrRead)} of ${formatNumber(m.whatsappSent)}`}
              color="#f59e0b"
            />
          </CardContent>
        </Card>

        <RecentActivityCard items={data.recentActivity} />
      </Rise>
    </section>
  );
}
