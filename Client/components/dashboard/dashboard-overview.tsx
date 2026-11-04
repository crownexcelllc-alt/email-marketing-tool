'use client';

import { Activity, BarChart3, Mail, Megaphone, RefreshCw, Users } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { getDashboardOverview } from '@/lib/api/dashboard';
import { HttpClientError } from '@/lib/api/errors';
import type { DashboardOverview as DashboardOverviewData } from '@/lib/types/dashboard';
import { formatNumber } from '@/lib/utils';
import { DashboardOverviewSkeleton } from '@/components/dashboard/dashboard-overview-skeleton';
import { QuickStatCard } from '@/components/dashboard/quick-stat-card';
import { RecentActivityCard } from '@/components/dashboard/recent-activity-card';
import { StatCard } from '@/components/dashboard/stat-card';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

function getErrorMessage(error: unknown): string {
  if (error instanceof HttpClientError) {
    return error.message;
  }

  if (error instanceof Error) {
    return error.message;
  }

  return 'Unable to load dashboard data right now.';
}

function greetingFor(date: Date): string {
  const hour = date.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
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
    } catch (error: unknown) {
      const message = getErrorMessage(error);
      setError(message);
      if (!silent) {
        toast.error(message);
      }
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
    const interval = window.setInterval(() => {
      void loadDashboard(true);
    }, 15000);

    return () => {
      window.clearInterval(interval);
    };
  }, [loadDashboard]);

  if (loading) {
    return <DashboardOverviewSkeleton />;
  }

  if (!data || error) {
    return (
      <Card className="border-zinc-800 bg-zinc-900/70 text-zinc-100">
        <CardHeader>
          <CardTitle className="text-base">Dashboard Unavailable</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-zinc-400">{error ?? 'No dashboard data found.'}</p>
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

  return (
    <section className="space-y-6">
      {/* Hero banner — inline gradient survives the light-mode class normalization. */}
      <div
        className="relative overflow-hidden rounded-2xl p-6 text-white shadow-lg sm:p-8"
        style={{
          backgroundImage:
            'linear-gradient(120deg, #4f46e5 0%, #7c3aed 48%, #2563eb 100%)',
        }}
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
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" />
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

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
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
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.2fr_1fr]">
        <Card className="border-zinc-800 bg-zinc-900/70 text-zinc-100">
          <CardHeader className="flex flex-row items-center gap-2 space-y-0">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-500">
              <Activity className="h-4 w-4" />
            </div>
            <CardTitle className="text-base font-semibold">Quick Stats</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            {data.quickStats.map((item) => (
              <QuickStatCard
                key={item.id}
                label={item.label}
                value={item.value}
                helper={item.helper}
              />
            ))}
          </CardContent>
        </Card>

        <RecentActivityCard items={data.recentActivity} />
      </div>
    </section>
  );
}
