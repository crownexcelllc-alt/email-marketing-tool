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
import { HttpClientError } from '@/lib/api/errors';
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

function greetingFor(date: Date): string {
  const hour = date.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function rate(numerator: number, denominator: number): number {
  return denominator > 0 ? (numerator / denominator) * 100 : 0;
}

// Palette (brand-neutral, CVD-safe): indigo / emerald / violet / amber / rose.
const C = {
  indigo: '#818cf8',
  sky: '#38bdf8',
  emerald: '#34d399',
  violet: '#a78bfa',
  amber: '#fbbf24',
  rose: '#fb7185',
};

export function DashboardOverview() {
  const [data, setData] = useState<DashboardOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      setData(await getDashboardOverview());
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

  useEffect(() => {
    const interval = window.setInterval(() => void loadDashboard(true), 15000);
    return () => window.clearInterval(interval);
  }, [loadDashboard]);

  if (loading) return <DashboardOverviewSkeleton />;

  if (!data || error) {
    return (
      <div
        className="rounded-2xl p-6 text-white"
        style={{ backgroundColor: '#0b1020' }}
      >
        <h2 className="text-base font-semibold">Dashboard unavailable</h2>
        <p className="mt-1 text-sm text-white/60">{error ?? 'No dashboard data found.'}</p>
        <button
          onClick={() => void loadDashboard()}
          className="mt-4 rounded-lg bg-white/10 px-3 py-1.5 text-sm font-medium text-white hover:bg-white/15"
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

  return (
    <div
      className="rounded-2xl p-4 sm:p-6"
      style={{ backgroundImage: 'linear-gradient(180deg, #0b1020 0%, #0a0e1a 100%)' }}
    >
      <div className="space-y-4">
        {/* Header */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-xl font-semibold text-white">
              {greetingFor(new Date())}
              <span
                className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium text-white/80"
                style={{ backgroundColor: 'rgba(255,255,255,0.08)' }}
              >
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                Live
              </span>
            </h2>
            <p className="mt-0.5 text-sm text-white/55">
              Your audience, campaign throughput and engagement — in one view.
            </p>
          </div>
          <button
            onClick={() => void loadDashboard(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-2 self-start rounded-lg bg-white/10 px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-white/15 disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {/* Hero: summary tiles + trend chart */}
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="flex flex-col gap-4 rounded-2xl border border-white/10 bg-white/[0.04] p-5">
            <div>
              <p className="text-xs font-medium text-white/60">Total Emails Sent</p>
              <div className="mt-1 flex items-center gap-2">
                <span className="text-3xl font-semibold tracking-tight tabular-nums text-white">
                  {formatNumber(t.totalEmailsSent)}
                </span>
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"
                  style={{ backgroundColor: 'rgba(52,211,153,0.15)', color: C.emerald }}
                >
                  {openRate.toFixed(1)}% open
                </span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <MiniTile label="Contacts" value={formatNumber(t.totalContacts)} bar={C.sky} />
              <MiniTile label="Campaigns" value={formatNumber(t.totalCampaigns)} bar={C.violet} />
              <MiniTile label="Opened" value={formatNumber(m.emailOpened)} bar={C.emerald} />
              <MiniTile label="Clicked" value={formatNumber(m.emailClicked)} bar={C.amber} />
            </div>
          </div>

          <div className="lg:col-span-2">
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
            sub={`${formatNumber(m.emailOpened)} opens`}
          />
          <BarCard
            icon={MousePointerClick}
            label="Click Rate"
            value={`${clickRate.toFixed(1)}%`}
            pct={clickRate}
            color={C.violet}
            sub={`${formatNumber(m.emailClicked)} clicks`}
          />
        </div>

        {/* Funnel + score + activity */}
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5">
            <div className="mb-4 flex items-center gap-2">
              <span
                className="flex h-7 w-7 items-center justify-center rounded-lg"
                style={{ backgroundColor: 'rgba(56,189,248,0.15)', color: C.sky }}
              >
                <Activity className="h-4 w-4" />
              </span>
              <h3 className="text-sm font-semibold text-white">Engagement Funnel</h3>
            </div>
            <div className="space-y-3">
              <FunnelRow label="Sent" value={m.emailSent} total={m.emailSent} color={C.sky} />
              <FunnelRow label="Opened" value={m.emailOpened} total={m.emailSent} color={C.emerald} />
              <FunnelRow label="Clicked" value={m.emailClicked} total={m.emailSent} color={C.violet} />
              <FunnelRow label="Failed" value={m.emailFailed} total={m.emailSent} color={C.rose} />
            </div>
          </div>

          <div className="flex flex-col rounded-2xl border border-white/10 bg-white/[0.04] p-5">
            <div className="mb-2 flex items-center gap-2">
              <span
                className="flex h-7 w-7 items-center justify-center rounded-lg"
                style={{ backgroundColor: 'rgba(52,211,153,0.15)', color: C.emerald }}
              >
                <Sparkles className="h-4 w-4" />
              </span>
              <h3 className="text-sm font-semibold text-white">Open Rate Score</h3>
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

          <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5">
            <div className="mb-4 flex items-center gap-2">
              <span
                className="flex h-7 w-7 items-center justify-center rounded-lg"
                style={{ backgroundColor: 'rgba(167,139,250,0.15)', color: C.violet }}
              >
                <Sparkles className="h-4 w-4" />
              </span>
              <h3 className="text-sm font-semibold text-white">Recent Activity</h3>
            </div>
            {data.recentActivity.length === 0 ? (
              <p className="py-8 text-center text-sm text-white/45">No recent activity yet.</p>
            ) : (
              <ul className="space-y-2.5">
                {data.recentActivity.map((item) => (
                  <ActivityRow key={item.id} item={item} />
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function MiniTile({ label, value, bar }: { label: string; value: string; bar: string }) {
  return (
    <div className="rounded-xl bg-white/[0.04] p-3">
      <div className="flex items-center gap-1.5">
        <span className="h-3 w-0.5 rounded-full" style={{ backgroundColor: bar }} />
        <span className="text-[11px] text-white/60">{label}</span>
      </div>
      <div className="mt-1 text-lg font-semibold tabular-nums text-white">{value}</div>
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
    <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-xs text-white/70">
          <Icon className="h-3.5 w-3.5" style={{ color: tint }} />
          {label}
        </span>
      </div>
      <div className="mt-1 text-xl font-semibold tabular-nums text-white">{value}</div>
      <div className="mt-1 text-[11px] text-white/50">{sub}</div>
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
    <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-xs text-white/70">
          <Icon className="h-3.5 w-3.5" style={{ color }} />
          {label}
        </span>
      </div>
      <div className="mt-1 text-xl font-semibold tabular-nums text-white">{value}</div>
      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
        <div
          className="h-full rounded-full"
          style={{ width: `${Math.max(0, Math.min(100, pct))}%`, backgroundColor: color }}
        />
      </div>
      <div className="mt-1.5 text-[11px] text-white/50">{sub}</div>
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
        <span className="text-white/70">{label}</span>
        <span className="tabular-nums text-white/90">
          {formatNumber(value)}
          <span className="ml-1 text-white/40">{pct.toFixed(0)}%</span>
        </span>
      </div>
      <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-white/10">
        <div
          className="h-full rounded-full transition-all"
          style={{ width: `${Math.max(pct, value > 0 ? 3 : 0)}%`, backgroundColor: color }}
        />
      </div>
    </div>
  );
}

const CHANNEL_ICON: Record<DashboardActivityChannel, LucideIcon> = {
  email: Mail,
  whatsapp: MessageCircleMore,
  system: Send,
};

const CHANNEL_TINT: Record<DashboardActivityChannel, string> = {
  email: 'rgba(56,189,248,0.15)',
  whatsapp: 'rgba(52,211,153,0.15)',
  system: 'rgba(167,139,250,0.15)',
};

function ActivityRow({ item }: { item: DashboardActivityItem }) {
  const Icon = CHANNEL_ICON[item.channel] ?? AlertTriangle;
  return (
    <li className="flex items-start gap-2.5">
      <span
        className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white"
        style={{ backgroundColor: CHANNEL_TINT[item.channel] }}
      >
        <Icon className="h-3.5 w-3.5" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <p className="truncate text-sm font-medium text-white/90">{item.title}</p>
          <span className="shrink-0 text-[11px] text-white/40">{item.timestamp}</span>
        </div>
        <p className="truncate text-xs text-white/50">{item.description}</p>
      </div>
    </li>
  );
}
