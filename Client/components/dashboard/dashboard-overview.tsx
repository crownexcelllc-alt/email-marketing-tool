'use client';

import {
  Activity,
  AlertTriangle,
  Eye,
  Mail,
  MessageCircleMore,
  MousePointerClick,
  RefreshCw,
  Send,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { AreaTrendChart } from '@/components/dashboard/charts/area-trend-chart';
import { SemiGauge } from '@/components/dashboard/charts/semi-gauge';
import { Sparkline } from '@/components/dashboard/charts/sparkline';
import { DashboardOverviewSkeleton } from '@/components/dashboard/dashboard-overview-skeleton';
import { getDashboardOverview } from '@/lib/api/dashboard';
import { getTeam } from '@/lib/api/team';
import { HttpClientError } from '@/lib/api/errors';
import { hasPermission } from '@/lib/constants/permissions';
import { useAuthStore } from '@/lib/stores/auth-store';
import type {
  DashboardActivityChannel,
  DashboardActivityItem,
  DashboardOverview as DashboardOverviewData,
} from '@/lib/types/dashboard';
import { formatNumber } from '@/lib/utils';

function getErrorMessage(error: unknown): string {
  if (error instanceof HttpClientError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Unable to load dashboard data right now.';
}

function greetingFor(date: Date, workspaceName: string | null): string {
  // Greet by workspace once we know it. Until then -- and for the rare
  // account a Super Admin has narrowed out of Settings -- fall back to the
  // time of day rather than showing a blank name or a placeholder.
  if (workspaceName) return `Hi ${workspaceName}`;

  const hour = date.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function rate(numerator: number, denominator: number): number {
  return denominator > 0 ? (numerator / denominator) * 100 : 0;
}

// Palette (brand-neutral, CVD-safe), saturated for light backgrounds.
const C = {
  indigo: '#6366f1',
  sky: '#0ea5e9',
  emerald: '#10b981',
  violet: '#8b5cf6',
  amber: '#f59e0b',
  rose: '#f43f5e',
};

// Soft tint + readable icon color per channel, for light cards.
const CHANNEL_ICON: Record<DashboardActivityChannel, LucideIcon> = {
  email: Mail,
  whatsapp: MessageCircleMore,
  system: Send,
};

const CHANNEL_STYLE: Record<DashboardActivityChannel, { bg: string; fg: string }> = {
  email: { bg: 'rgba(14,165,233,0.12)', fg: '#0284c7' },
  whatsapp: { bg: 'rgba(16,185,129,0.12)', fg: '#059669' },
  system: { bg: 'rgba(139,92,246,0.12)', fg: '#7c3aed' },
};

export function DashboardOverview() {
  const currentUser = useAuthStore((state) => state.user);
  const canViewContacts = hasPermission(currentUser, 'contacts');
  const canViewCampaigns = hasPermission(currentUser, 'campaigns');
  const canViewHistory = hasPermission(currentUser, 'history');
  const canViewTeam = hasPermission(currentUser, 'team');
  const [data, setData] = useState<DashboardOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [workspaceName, setWorkspaceName] = useState<string | null>(null);

  const loadDashboard = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      setData(
        await getDashboardOverview({
          contacts: canViewContacts,
          campaigns: canViewCampaigns,
          history: canViewHistory,
        }),
      );
    } catch (err: unknown) {
      const message = getErrorMessage(err);
      setError(message);
      if (!silent) toast.error(message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [canViewCampaigns, canViewContacts, canViewHistory]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    const interval = window.setInterval(() => void loadDashboard(true), 15000);
    return () => window.clearInterval(interval);
  }, [loadDashboard]);

  // Read once on mount, not on the 15s poll: the workspace name rarely
  // changes and the greeting is the only thing here that needs it.
  useEffect(() => {
    if (!canViewTeam) return;

    let active = true;
    void (async () => {
      try {
        const team = await getTeam();
        if (active) setWorkspaceName(team.workspace.name);
      } catch {
        // Keep the time-of-day greeting. A name we cannot read is not worth
        // an error message on a dashboard that is otherwise fine.
      }
    })();
    return () => {
      active = false;
    };
  }, [canViewTeam]);

  if (loading) return <DashboardOverviewSkeleton />;

  if (!data || error) {
    return (
      <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
        <h2 className="text-base font-semibold text-gray-900">Dashboard unavailable</h2>
        <p className="mt-1 text-sm text-gray-500">{error ?? 'No dashboard data found.'}</p>
        <button
          onClick={() => void loadDashboard()}
          className="mt-4 rounded-lg bg-gray-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-800"
        >
          Retry
        </button>
      </div>
    );
  }

  const m = data.metrics;
  const t = data.totals;
  const openRate = rate(m.emailOpened, m.emailSent);
  const clickRate = rate(m.emailClicked, m.emailSent);
  const failRate = rate(m.emailFailed, m.emailSent);
  const waRate = rate(m.whatsappDeliveredOrRead, m.whatsappSent);

  const emailSpark = data.trend.slice(-14).map((p) => p.emailSent);
  const waSpark = data.trend.slice(-14).map((p) => p.whatsappSent);
  const canViewAnyDashboardData =
    data.availability.contacts || data.availability.campaigns || data.availability.history;

  return (
    <div
      className="rounded-2xl border border-gray-200 p-4 sm:p-6"
      style={{ backgroundImage: 'linear-gradient(180deg, #f8fafc 0%, #f1f5f9 100%)' }}
    >
      <div className="space-y-4">
        {/* Header */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-xl font-semibold text-gray-900">
              {greetingFor(new Date(), workspaceName)}
              <span
                className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium"
                style={{ backgroundColor: 'rgba(16,185,129,0.12)', color: '#047857' }}
              >
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                Live
              </span>
            </h2>
            <p className="mt-0.5 text-sm text-gray-500">
              Your dashboard reflects the business data available to your account.
            </p>
          </div>
          <button
            onClick={() => void loadDashboard(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-2 self-start rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 shadow-sm transition-colors hover:bg-gray-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {data.availability.campaigns ? (
          <>
        {/* Hero: summary tiles + trend chart */}
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="flex flex-col gap-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <div>
              <p className="text-xs font-medium text-gray-500">Total Emails Sent</p>
              <div className="mt-1 flex items-center gap-2">
                <span className="text-3xl font-semibold tracking-tight tabular-nums text-gray-900">
                  {formatNumber(t.totalEmailsSent)}
                </span>
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"
                  style={{ backgroundColor: 'rgba(16,185,129,0.12)', color: '#047857' }}
                >
                  {openRate.toFixed(1)}% open
                </span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {data.availability.contacts ? (
                <MiniTile label="Contacts" value={formatNumber(t.totalContacts)} bar={C.sky} />
              ) : null}
              <MiniTile label="Campaigns" value={formatNumber(t.totalCampaigns)} bar={C.violet} />
              <MiniTile
                label={m.uniqueOpeners === null ? 'Emails opened' : 'Unique openers'}
                value={formatNumber(m.uniqueOpeners ?? m.emailOpened)}
                bar={C.emerald}
              />
              <MiniTile
                label={m.uniqueClickers === null ? 'Emails clicked' : 'Unique clickers'}
                value={formatNumber(m.uniqueClickers ?? m.emailClicked)}
                bar={C.amber}
              />
            </div>
            <p className="text-xs text-gray-500">
              {m.uniqueOpeners !== null && 'Each contact counts once across campaigns. '}
              Email apps can block or preload images, so open counts are estimates.
            </p>
          </div>

          <div className="min-w-0 lg:col-span-2">
            <AreaTrendChart points={data.trend} />
          </div>
        </div>

        {/* Channels + rates strip */}
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <SparkCard
            icon={Mail}
            tint={C.indigo}
            label="Email Sent"
            value={formatNumber(m.emailSent)}
            sub={`${openRate.toFixed(1)}% open rate`}
            spark={emailSpark}
            sparkColor={C.indigo}
            gradientId="spark-email"
          />
          <SparkCard
            icon={MessageCircleMore}
            tint={C.emerald}
            label="WhatsApp Sent"
            value={formatNumber(m.whatsappSent)}
            sub={`${waRate.toFixed(1)}% delivered`}
            spark={waSpark}
            sparkColor={C.emerald}
            gradientId="spark-wa"
          />
          <BarCard
            icon={Eye}
            label="Open Rate"
            value={`${openRate.toFixed(1)}%`}
            pct={openRate}
            color={C.emerald}
            sub={`${formatNumber(m.emailOpened)} of ${formatNumber(m.emailSent)} emails opened`}
          />
          <BarCard
            icon={MousePointerClick}
            label="Click Rate"
            value={`${clickRate.toFixed(1)}%`}
            pct={clickRate}
            color={C.violet}
            sub={`${formatNumber(m.emailClicked)} of ${formatNumber(m.emailSent)} emails clicked`}
          />
        </div>

        {/* Campaign engagement */}
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <div className="mb-4 flex items-center gap-2">
              <span
                className="flex h-7 w-7 items-center justify-center rounded-lg"
                style={{ backgroundColor: 'rgba(14,165,233,0.12)', color: C.sky }}
              >
                <Activity className="h-4 w-4" />
              </span>
              <h3 className="text-sm font-semibold text-gray-900">Engagement Funnel</h3>
            </div>
            <div className="space-y-3">
              <FunnelRow label="Sent" value={m.emailSent} total={m.emailSent} color={C.sky} />
              <FunnelRow label="Opened" value={m.emailOpened} total={m.emailSent} color={C.emerald} />
              <FunnelRow label="Clicked" value={m.emailClicked} total={m.emailSent} color={C.violet} />
              <FunnelRow label="Failed" value={m.emailFailed} total={m.emailSent} color={C.rose} />
            </div>
          </div>

          <div className="flex flex-col rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <div className="mb-2 flex items-center gap-2">
              <span
                className="flex h-7 w-7 items-center justify-center rounded-lg"
                style={{ backgroundColor: 'rgba(16,185,129,0.12)', color: C.emerald }}
              >
                <Sparkles className="h-4 w-4" />
              </span>
              <h3 className="text-sm font-semibold text-gray-900">Open Rate Score</h3>
            </div>
            <div className="flex flex-1 items-center justify-center">
              <SemiGauge
                value={openRate}
                label="Open rate"
                sublabel={`${failRate.toFixed(1)}% failure rate`}
                color={openRate >= 40 ? C.emerald : openRate >= 15 ? C.amber : C.rose}
              />
            </div>
          </div>

        </div>
          </>
        ) : data.availability.contacts ? (
          <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <p className="text-sm font-medium text-gray-500">Contacts in your business</p>
            <p className="mt-1 text-3xl font-semibold tabular-nums text-gray-900">
              {formatNumber(t.totalContacts)}
            </p>
          </div>
        ) : null}

        {data.availability.history ? (
          <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <div className="mb-4 flex items-center gap-2">
              <span
                className="flex h-7 w-7 items-center justify-center rounded-lg"
                style={{ backgroundColor: 'rgba(139,92,246,0.12)', color: C.violet }}
              >
                <Sparkles className="h-4 w-4" />
              </span>
              <h3 className="text-sm font-semibold text-gray-900">Recent Activity</h3>
            </div>
            {data.recentActivity.length === 0 ? (
              <p className="py-8 text-center text-sm text-gray-400">No recent activity yet.</p>
            ) : (
              <ul className="space-y-2.5">
                {data.recentActivity.map((item) => (
                  <ActivityRow key={item.id} item={item} />
                ))}
              </ul>
            )}
          </div>
        ) : null}

        {!canViewAnyDashboardData ? (
          <div className="rounded-2xl border border-gray-200 bg-white p-6 text-sm text-gray-600 shadow-sm">
            Your account does not currently have access to dashboard data. Ask a Super Admin to update your access.
          </div>
        ) : null}
      </div>
    </div>
  );
}

function MiniTile({ label, value, bar }: { label: string; value: string; bar: string }) {
  return (
    <div className="rounded-xl bg-gray-50 p-3">
      <div className="flex items-center gap-1.5">
        <span className="h-3 w-0.5 rounded-full" style={{ backgroundColor: bar }} />
        <span className="text-[11px] text-gray-500">{label}</span>
      </div>
      <div className="mt-1 text-lg font-semibold tabular-nums text-gray-900">{value}</div>
    </div>
  );
}

function SparkCard({
  icon: Icon,
  tint,
  label,
  value,
  sub,
  spark,
  sparkColor,
  gradientId,
}: {
  icon: LucideIcon;
  tint: string;
  label: string;
  value: string;
  sub: string;
  spark: number[];
  sparkColor: string;
  gradientId: string;
}) {
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-xs text-gray-500">
          <Icon className="h-3.5 w-3.5" style={{ color: tint }} />
          {label}
        </span>
      </div>
      <div className="mt-1 text-xl font-semibold tabular-nums text-gray-900">{value}</div>
      <div className="mt-1 text-[11px] text-gray-400">{sub}</div>
      <div className="mt-2">
        <Sparkline values={spark} color={sparkColor} gradientId={gradientId} />
      </div>
    </div>
  );
}

function BarCard({
  icon: Icon,
  label,
  value,
  pct,
  color,
  sub,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  pct: number;
  color: string;
  sub: string;
}) {
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-xs text-gray-500">
          <Icon className="h-3.5 w-3.5" style={{ color }} />
          {label}
        </span>
      </div>
      <div className="mt-1 text-xl font-semibold tabular-nums text-gray-900">{value}</div>
      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-gray-100">
        <div
          className="h-full rounded-full"
          style={{ width: `${Math.max(0, Math.min(100, pct))}%`, backgroundColor: color }}
        />
      </div>
      <div className="mt-1.5 text-[11px] text-gray-400">{sub}</div>
    </div>
  );
}

function FunnelRow({
  label,
  value,
  total,
  color,
}: {
  label: string;
  value: number;
  total: number;
  color: string;
}) {
  const pct = total > 0 ? (value / total) * 100 : 0;
  return (
    <div>
      <div className="flex items-center justify-between text-xs">
        <span className="text-gray-600">{label}</span>
        <span className="tabular-nums text-gray-900">
          {formatNumber(value)}
          <span className="ml-1 text-gray-400">{pct.toFixed(0)}%</span>
        </span>
      </div>
      <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-gray-100">
        <div
          className="h-full rounded-full transition-all"
          style={{ width: `${Math.max(pct, value > 0 ? 3 : 0)}%`, backgroundColor: color }}
        />
      </div>
    </div>
  );
}

function ActivityRow({ item }: { item: DashboardActivityItem }) {
  const Icon = CHANNEL_ICON[item.channel] ?? AlertTriangle;
  const style = CHANNEL_STYLE[item.channel] ?? CHANNEL_STYLE.system;
  return (
    <li className="flex items-start gap-2.5">
      <span
        className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
        style={{ backgroundColor: style.bg, color: style.fg }}
      >
        <Icon className="h-3.5 w-3.5" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <p className="truncate text-sm font-medium text-gray-900">{item.title}</p>
          <span className="shrink-0 text-[11px] text-gray-400">{item.timestamp}</span>
        </div>
        <p className="truncate text-xs text-gray-500">{item.description}</p>
      </div>
    </li>
  );
}
