'use client';

import { TrendingDown, TrendingUp } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { DashboardTrendPoint } from '@/lib/types/dashboard';
import { formatNumber } from '@/lib/utils';

interface AreaTrendChartProps {
  points: DashboardTrendPoint[];
}

interface CumulativePoint {
  date: string;
  value: number;
}

const RANGES: { key: string; days: number | null }[] = [
  { key: '7D', days: 7 },
  { key: '30D', days: 30 },
  { key: '90D', days: 90 },
  { key: 'All', days: null },
];

const DAY_MS = 24 * 60 * 60 * 1000;

/** Build a continuous, cumulative daily series from sparse campaign-day points,
 *  so the chart reads as steady growth up to the all-time total. */
function buildCumulative(points: DashboardTrendPoint[]): CumulativePoint[] {
  if (points.length === 0) return [];

  const perDay = new Map<string, number>();
  for (const p of points) perDay.set(p.date, (perDay.get(p.date) ?? 0) + p.emailSent + p.whatsappSent);

  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const earliest = new Date(`${points[0].date}T00:00:00Z`);
  const cap = new Date(today.getTime() - 540 * DAY_MS); // keep the series bounded
  const start = earliest < cap ? cap : earliest;

  // Baseline: everything sent before the (possibly capped) window start.
  let cumulative = 0;
  for (const p of points) {
    if (new Date(`${p.date}T00:00:00Z`) < start) cumulative += p.emailSent + p.whatsappSent;
  }

  const out: CumulativePoint[] = [];
  for (let t = start.getTime(); t <= today.getTime(); t += DAY_MS) {
    const key = new Date(t).toISOString().slice(0, 10);
    cumulative += perDay.get(key) ?? 0;
    out.push({ date: key, value: cumulative });
  }
  return out;
}

function formatTick(date: string, compact: boolean): string {
  const d = new Date(`${date}T00:00:00Z`);
  return d.toLocaleDateString(undefined, compact ? { day: 'numeric', month: 'short' } : { month: 'short' });
}

function TrendTooltip({ active, payload }: { active?: boolean; payload?: { payload: CumulativePoint }[] }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div
      className="rounded-lg px-3 py-2 text-xs shadow-lg"
      style={{ backgroundColor: 'rgba(17,24,39,0.92)', border: '1px solid rgba(255,255,255,0.12)' }}
    >
      <div className="font-medium text-white">{formatNumber(p.value)} sent</div>
      <div className="text-white/60">
        {new Date(`${p.date}T00:00:00Z`).toLocaleDateString(undefined, {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        })}
      </div>
    </div>
  );
}

/**
 * The dashboard's hero: cumulative messages-sent over time on a saturated
 * gradient panel, with a range selector. All points are real (campaign send
 * dates + counts); when there's no activity yet it shows an honest empty state.
 */
export function AreaTrendChart({ points }: AreaTrendChartProps) {
  const [rangeKey, setRangeKey] = useState('90D');

  const full = useMemo(() => buildCumulative(points), [points]);
  const range = RANGES.find((r) => r.key === rangeKey) ?? RANGES[2];
  const view = range.days ? full.slice(-range.days) : full;

  const total = full.at(-1)?.value ?? 0;
  const first = view[0]?.value ?? 0;
  const last = view.at(-1)?.value ?? 0;
  const pct = first > 0 ? ((last - first) / first) * 100 : last > 0 ? 100 : 0;
  const up = pct >= 0;
  const compactTicks = view.length <= 45;
  const hasData = total > 0 && view.length > 1;

  return (
    <div
      className="relative flex min-h-[340px] flex-col overflow-hidden rounded-2xl p-5 text-white"
      style={{ backgroundImage: 'linear-gradient(160deg, #6366f1 0%, #4f46e5 55%, #4338ca 100%)' }}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute -right-20 -top-20 h-56 w-56 rounded-full"
        style={{ background: 'radial-gradient(circle, rgba(255,255,255,0.18), transparent 70%)' }}
      />

      <div className="relative flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-white/70">Sending Activity</p>
          <div className="mt-1 flex items-center gap-2">
            <span className="text-3xl font-semibold tracking-tight tabular-nums">
              {formatNumber(total)}
            </span>
            <span
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"
              style={{ backgroundColor: 'rgba(255,255,255,0.18)' }}
            >
              {up ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
              {Math.abs(pct).toFixed(1)}%
            </span>
          </div>
          <p className="mt-0.5 text-xs text-white/60">messages sent · {range.key.toLowerCase()}</p>
        </div>

        <div
          className="flex shrink-0 items-center gap-0.5 rounded-lg p-0.5"
          style={{ backgroundColor: 'rgba(255,255,255,0.12)' }}
        >
          {RANGES.map((r) => (
            <button
              key={r.key}
              onClick={() => setRangeKey(r.key)}
              className="rounded-md px-2 py-1 text-[11px] font-medium transition-colors"
              style={
                r.key === rangeKey
                  ? { backgroundColor: '#ffffff', color: '#4338ca' }
                  : { color: 'rgba(255,255,255,0.8)' }
              }
            >
              {r.key}
            </button>
          ))}
        </div>
      </div>

      <div className="relative mt-4 h-[220px] min-h-[220px] w-full flex-none">
        {hasData ? (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={view} margin={{ top: 8, right: 4, left: -8, bottom: 0 }}>
              <defs>
                <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#ffffff" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="#ffffff" stopOpacity={0} />
                </linearGradient>
              </defs>
              <XAxis
                dataKey="date"
                tickLine={false}
                axisLine={false}
                minTickGap={28}
                tick={{ fontSize: 11, fill: 'rgba(255,255,255,0.65)' }}
                tickFormatter={(v: string) => formatTick(v, compactTicks)}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                width={40}
                tick={{ fontSize: 11, fill: 'rgba(255,255,255,0.6)' }}
                tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))}
                allowDecimals={false}
              />
              <Tooltip content={<TrendTooltip />} cursor={{ stroke: 'rgba(255,255,255,0.4)' }} />
              <Area
                type="monotone"
                dataKey="value"
                stroke="#ffffff"
                strokeWidth={2}
                fill="url(#trendFill)"
                dot={false}
                activeDot={{ r: 4, fill: '#ffffff', stroke: '#4338ca', strokeWidth: 2 }}
              />
            </AreaChart>
          </ResponsiveContainer>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-1 text-center">
            <p className="text-sm font-medium text-white/90">No sending activity yet</p>
            <p className="max-w-xs text-xs text-white/60">
              Once your campaigns start sending, their volume charts here over time.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
