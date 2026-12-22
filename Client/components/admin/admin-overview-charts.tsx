'use client';

import { useMemo, useState } from 'react';
import { Activity, ChartNoAxesCombined, ShieldCheck, UsersRound } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { AdminBusinessSummary, AdminUser } from '@/lib/types/admin';

interface AdminOverviewChartsProps {
  users: AdminUser[];
  businesses: AdminBusinessSummary[];
  isLoading?: boolean;
}

interface RegistrationPoint {
  month: string;
  tooltipLabel: string;
  businesses: number;
  users: number;
}

const ACCESS_COLORS = ['#18181b', '#6366f1', '#0ea5e9'];

function buildRegistrationTrend(
  users: AdminUser[],
  businesses: AdminBusinessSummary[],
  monthCount: number,
): RegistrationPoint[] {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth() - monthCount + 1, 1);
  const points = Array.from({ length: monthCount }, (_, index) => {
    const month = new Date(start.getFullYear(), start.getMonth() + index, 1);
    return {
      key: `${month.getFullYear()}-${month.getMonth()}`,
      month,
      businesses: 0,
      users: 0,
    };
  });
  const pointByKey = new Map(points.map((point) => [point.key, point]));

  for (const business of businesses) {
    if (!business.createdAt) continue;
    const createdAt = new Date(business.createdAt);
    if (Number.isNaN(createdAt.getTime()) || createdAt < start) continue;
    const point = pointByKey.get(`${createdAt.getFullYear()}-${createdAt.getMonth()}`);
    if (point) point.businesses += 1;
  }

  for (const user of users) {
    if (!user.createdAt) continue;
    const createdAt = new Date(user.createdAt);
    if (Number.isNaN(createdAt.getTime()) || createdAt < start) continue;
    const point = pointByKey.get(`${createdAt.getFullYear()}-${createdAt.getMonth()}`);
    if (point) point.users += 1;
  }

  return points.map((point) => ({
    month: point.month.toLocaleDateString(undefined, { month: 'short' }),
    tooltipLabel: point.month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
    businesses: point.businesses,
    users: point.users,
  }));
}

function hasValidCreationDate(records: Array<{ createdAt?: string }>): boolean {
  return records.some((record) => {
    if (!record.createdAt) return false;
    return !Number.isNaN(new Date(record.createdAt).getTime());
  });
}

function AccessLegendItem({
  label,
  value,
  color,
}: {
  label: string;
  value: number;
  color: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <span className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
        <span className="truncate">{label}</span>
      </span>
      <span className="text-sm font-semibold tabular-nums text-foreground">{value}</span>
    </div>
  );
}

export function AdminOverviewCharts({ users, businesses, isLoading = false }: AdminOverviewChartsProps) {
  const [monthCount, setMonthCount] = useState<6 | 12>(6);
  const trend = useMemo(
    () => buildRegistrationTrend(users, businesses, monthCount),
    [users, businesses, monthCount],
  );
  const hasRegistrationHistory = trend.some((point) => point.users > 0 || point.businesses > 0);
  const hasAnyRegistrationDate =
    hasValidCreationDate(users) || hasValidCreationDate(businesses);
  const activeUserCount = users.filter((user) => user.status === 'active').length;

  const accessBreakdown = [
    { name: 'Super admins', value: users.filter((user) => user.isSuperAdmin).length },
    {
      name: 'Full access',
      value: users.filter(
        (user) => !user.isSuperAdmin && user.permissions.includes('*'),
      ).length,
    },
    {
      name: 'Limited access',
      value: users.filter(
        (user) => !user.isSuperAdmin && !user.permissions.includes('*'),
      ).length,
    },
  ];

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(300px,0.9fr)]">
      <Card className="min-w-0 border-border bg-card shadow-sm">
        <CardHeader className="flex flex-col items-start justify-between gap-3 space-y-0 pb-2 sm:flex-row sm:gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                <ChartNoAxesCombined className="h-4 w-4" />
              </span>
              <CardTitle className="text-base">Registration activity</CardTitle>
            </div>
            <p className="mt-2 text-sm text-muted-foreground">
              New businesses and user accounts over time.
            </p>
          </div>
          <div className="flex shrink-0 rounded-lg border border-border bg-muted/50 p-1" role="group" aria-label="Chart range">
            {[6, 12].map((range) => (
              <Button
                key={range}
                type="button"
                variant="ghost"
                size="sm"
                aria-pressed={monthCount === range}
                className={
                  monthCount === range
                    ? 'h-7 bg-background px-2.5 text-foreground shadow-sm hover:bg-background'
                    : 'h-7 px-2.5 text-muted-foreground'
                }
                onClick={() => setMonthCount(range as 6 | 12)}
              >
                {range}M
              </Button>
            ))}
          </div>
        </CardHeader>
        <CardContent className="pt-3">
          <div className="mb-2 flex items-center gap-5 text-xs text-muted-foreground">
            <span className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-indigo-500" /> Businesses
            </span>
            <span className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-sky-500" /> Users
            </span>
          </div>
          {isLoading ? (
            <div className="h-[250px] animate-pulse rounded-lg bg-muted/60" aria-label="Loading registration activity" />
          ) : hasRegistrationHistory ? (
            <div className="h-[250px] w-full" role="img" aria-label={`Business and user registrations over ${monthCount} months`}>
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trend} margin={{ top: 8, right: 4, left: -20, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="#e4e4e7" strokeDasharray="3 5" />
                  <XAxis
                    dataKey="month"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: '#71717a', fontSize: 12 }}
                    dy={8}
                  />
                  <YAxis
                    allowDecimals={false}
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: '#a1a1aa', fontSize: 11 }}
                    width={34}
                  />
                  <Tooltip
                    formatter={(value, name) => [Number(value).toLocaleString(), name]}
                    labelFormatter={(_, payload) => payload[0]?.payload.tooltipLabel ?? ''}
                    contentStyle={{
                      border: '1px solid #e4e4e7',
                      borderRadius: 10,
                      backgroundColor: '#ffffff',
                      boxShadow: '0 8px 24px rgba(24, 24, 27, 0.08)',
                      fontSize: 12,
                    }}
                    labelStyle={{ color: '#52525b', marginBottom: 4 }}
                  />
                  <Area
                    type="monotone"
                    dataKey="businesses"
                    name="Businesses"
                    stroke="#6366f1"
                    strokeWidth={2.5}
                    fill="#6366f1"
                    fillOpacity={0.1}
                    activeDot={{ r: 4, strokeWidth: 0 }}
                  />
                  <Area
                    type="monotone"
                    dataKey="users"
                    name="Users"
                    stroke="#0ea5e9"
                    strokeWidth={2.5}
                    fill="#0ea5e9"
                    fillOpacity={0.08}
                    activeDot={{ r: 4, strokeWidth: 0 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="flex h-[250px] flex-col items-center justify-center rounded-lg bg-muted/30 text-center">
              <Activity className="h-7 w-7 text-muted-foreground/60" />
              <p className="mt-2 text-sm font-medium text-foreground">
                {!users.length && !businesses.length
                  ? 'No registrations yet'
                  : !hasAnyRegistrationDate
                    ? 'Registration dates unavailable'
                    : 'No registrations in this period'}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {!users.length && !businesses.length
                  ? 'New businesses and users will appear here.'
                  : !hasAnyRegistrationDate
                    ? 'Activity will appear here when registration dates are available.'
                    : monthCount === 6
                      ? 'Try the 12-month range to view earlier activity.'
                      : 'Earlier activity is outside this range.'}
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="min-w-0 border-border bg-card shadow-sm">
        <CardHeader className="pb-2">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted text-foreground">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <CardTitle className="text-base">Account access</CardTitle>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">Users grouped by platform access level.</p>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="flex h-[210px] items-center gap-5" aria-label="Loading account access">
              <div className="h-36 w-36 animate-pulse rounded-full bg-muted/60" />
              <div className="flex-1 space-y-3">
                <div className="h-4 animate-pulse rounded bg-muted/60" />
                <div className="h-4 animate-pulse rounded bg-muted/60" />
                <div className="h-4 animate-pulse rounded bg-muted/60" />
              </div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-[minmax(125px,0.9fr)_minmax(0,1fr)] items-center gap-3">
                <div className="relative mx-auto h-[148px] w-full max-w-[160px]">
                  {users.length ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={accessBreakdown}
                          dataKey="value"
                          nameKey="name"
                          innerRadius={48}
                          outerRadius={65}
                          paddingAngle={3}
                          stroke="none"
                          isAnimationActive={false}
                        >
                          {accessBreakdown.map((item, index) => (
                            <Cell key={item.name} fill={ACCESS_COLORS[index]} />
                          ))}
                        </Pie>
                        <Tooltip
                          formatter={(value, name) => [Number(value).toLocaleString(), name]}
                          contentStyle={{
                            border: '1px solid #e4e4e7',
                            borderRadius: 10,
                            backgroundColor: '#ffffff',
                            fontSize: 12,
                          }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="absolute left-1/2 top-1/2 h-[130px] w-[130px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[12px] border-muted" />
                  )}
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-2xl font-semibold tabular-nums text-foreground">{users.length}</span>
                    <span className="text-[11px] text-muted-foreground">users</span>
                  </div>
                </div>
                <div className="min-w-0 divide-y divide-border">
                  {accessBreakdown.map((item, index) => (
                    <AccessLegendItem
                      key={item.name}
                      label={item.name}
                      value={item.value}
                      color={ACCESS_COLORS[index]}
                    />
                  ))}
                </div>
              </div>

              <div className="mt-4 rounded-lg border border-border bg-muted/40 p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                    <UsersRound className="h-3.5 w-3.5" /> Active accounts
                  </span>
                  <span className="text-xs font-semibold tabular-nums text-foreground">
                    {activeUserCount} / {users.length}
                  </span>
                </div>
                <div
                  className="h-1.5 overflow-hidden rounded-full bg-zinc-200"
                  role="progressbar"
                  aria-label="Active user accounts"
                  aria-valuemin={0}
                  aria-valuemax={Math.max(users.length, 1)}
                  aria-valuenow={activeUserCount}
                >
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-[width]"
                    style={{
                      width: `${users.length ? (activeUserCount / users.length) * 100 : 0}%`,
                    }}
                  />
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
