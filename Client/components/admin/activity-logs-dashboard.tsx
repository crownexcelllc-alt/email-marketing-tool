'use client';

import { ChevronDown, ChevronRight, RefreshCw, Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Fragment, useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { listActivityLogs } from '@/lib/api/activity-logs';
import { HttpClientError } from '@/lib/api/errors';
import { ROUTES } from '@/lib/constants/routes';
import { useAuthStore } from '@/lib/stores/auth-store';
import type {
  ActivityLog,
  ActivityLogListResponse,
  ActivityLogSource,
} from '@/lib/types/activity-log';

const PAGE_SIZE = 50;
const AUTO_REFRESH_MS = 10_000;

const RANGE_OPTIONS = [
  { value: '1h', label: 'Last hour', ms: 60 * 60 * 1000 },
  { value: '24h', label: 'Last 24 hours', ms: 24 * 60 * 60 * 1000 },
  { value: '7d', label: 'Last 7 days', ms: 7 * 24 * 60 * 60 * 1000 },
  { value: '30d', label: 'Last 30 days', ms: 30 * 24 * 60 * 60 * 1000 },
  { value: 'all', label: 'All (90 days kept)', ms: 0 },
] as const;
type RangeValue = (typeof RANGE_OPTIONS)[number]['value'];

const SELECT_CLASS =
  'h-9 rounded-md border border-zinc-800 bg-zinc-900 px-3 text-sm text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40';

function getErrorMessage(error: unknown): string {
  if (error instanceof HttpClientError || error instanceof Error) return error.message;
  return 'Could not load logs.';
}

function formatRelative(iso: string): string {
  const seconds = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return `${days}d ago`;
}

function formatAbsolute(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function humanizeCategory(category: string): string {
  const words = category.replace(/[-_]+/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function ResultBadge({ log }: { log: ActivityLog }) {
  if (!log.success) {
    return (
      <Badge variant="danger">
        Failed{log.statusCode ? ` · ${log.statusCode}` : ''}
      </Badge>
    );
  }
  if (log.level === 'warning') return <Badge variant="warning">Warning</Badge>;
  return <Badge variant="success">OK</Badge>;
}

function DetailRow({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return null;
  return (
    <div className="grid grid-cols-[120px_1fr] gap-3 text-xs">
      <span className="text-zinc-500">{label}</span>
      <span className="break-all text-zinc-200">{value}</span>
    </div>
  );
}

function LogDetails({ log }: { log: ActivityLog }) {
  return (
    <div className="space-y-1.5 rounded-md border border-zinc-800 bg-zinc-950/60 p-3">
      <DetailRow label="Time" value={new Date(log.createdAt).toLocaleString()} />
      <DetailRow label="Type" value={log.source === 'system' ? 'System (background)' : 'User action'} />
      <DetailRow label="Request" value={log.method && log.path ? `${log.method} ${log.path}` : null} />
      <DetailRow label="Status code" value={log.statusCode ? String(log.statusCode) : null} />
      <DetailRow label="Duration" value={log.durationMs !== null ? `${log.durationMs} ms` : null} />
      <DetailRow label="User" value={log.userEmail} />
      <DetailRow label="User ID" value={log.userId} />
      <DetailRow label="Workspace" value={log.workspaceName ?? log.workspaceId} />
      <DetailRow label="IP address" value={log.ip} />
      <DetailRow label="Device" value={log.userAgent} />
      <DetailRow label="Error code" value={log.errorCode} />
      <DetailRow label="Error" value={log.errorMessage} />
      {log.details ? (
        <div className="grid grid-cols-[120px_1fr] gap-3 text-xs">
          <span className="text-zinc-500">Details</span>
          <pre className="overflow-x-auto whitespace-pre-wrap break-all text-zinc-300">
            {JSON.stringify(log.details, null, 2)}
          </pre>
        </div>
      ) : null}
    </div>
  );
}

export function ActivityLogsDashboard() {
  const router = useRouter();
  const currentUser = useAuthStore((state) => state.user);

  const [data, setData] = useState<ActivityLogListResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [range, setRange] = useState<RangeValue>('24h');
  const [outcome, setOutcome] = useState<'' | 'success' | 'failure'>('');
  const [source, setSource] = useState<'' | ActivityLogSource>('');
  const [category, setCategory] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(true);

  useEffect(() => {
    if (currentUser && !currentUser.isSuperAdmin) router.replace(ROUTES.dashboard.root);
  }, [currentUser, router]);

  const loadLogs = useCallback(
    async (silent = false) => {
      if (silent) setIsRefreshing(true);
      else setIsLoading(true);
      try {
        const rangeMs = RANGE_OPTIONS.find((option) => option.value === range)?.ms ?? 0;
        const result = await listActivityLogs({
          page,
          limit: PAGE_SIZE,
          search: search || undefined,
          category: category || undefined,
          outcome: outcome || undefined,
          source: source || undefined,
          from: rangeMs ? new Date(Date.now() - rangeMs).toISOString() : undefined,
        });
        setData(result);
      } catch (error: unknown) {
        if (!silent) toast.error(getErrorMessage(error));
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [page, search, category, outcome, source, range],
  );

  useEffect(() => {
    if (currentUser?.isSuperAdmin) void loadLogs();
  }, [currentUser, loadLogs]);

  useEffect(() => {
    // Auto-refresh only the first page; on later pages new rows would shift what you're reading.
    if (!autoRefresh || page !== 1 || !currentUser?.isSuperAdmin) return;
    const interval = window.setInterval(() => void loadLogs(true), AUTO_REFRESH_MS);
    return () => window.clearInterval(interval);
  }, [autoRefresh, page, currentUser, loadLogs]);

  if (!currentUser?.isSuperAdmin) return null;

  const resetToFirstPage = () => {
    setPage(1);
    setExpandedId(null);
  };

  const summary = data?.summary;
  const pagination = data?.pagination;

  return (
    <section className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold text-zinc-100">Activity Logs</h2>
          <p className="text-sm text-zinc-400">
            Everything happening across the platform: logins, campaigns, contacts, team changes,
            sending and errors. Logs are kept for 90 days.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex cursor-pointer items-center gap-2 text-sm text-zinc-300">
            <input
              type="checkbox"
              className="h-4 w-4 accent-indigo-600"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
            />
            Live (every 10s)
          </label>
          <Button
            type="button"
            variant="outline"
            className="border-zinc-700 text-zinc-200 hover:bg-zinc-800"
            onClick={() => void loadLogs(true)}
            disabled={isLoading || isRefreshing}
          >
            <RefreshCw className={`mr-1.5 h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {[
          { label: 'Events (last 24h)', value: summary?.last24h },
          { label: 'Failures (last 24h)', value: summary?.failures24h, danger: true },
          { label: 'Active users (last 24h)', value: summary?.activeUsers24h },
        ].map((tile) => (
          <Card key={tile.label} className="border-zinc-800 bg-zinc-900/60 text-zinc-100">
            <CardContent className="py-4">
              <p className="text-xs text-zinc-500">{tile.label}</p>
              <p
                className={`mt-1 text-2xl font-semibold ${
                  tile.danger && (tile.value ?? 0) > 0 ? 'text-rose-500' : ''
                }`}
              >
                {tile.value ?? '—'}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="border-zinc-800 bg-zinc-900/60 text-zinc-100">
        <CardHeader className="space-y-3">
          <CardTitle className="text-base">Log Entries</CardTitle>
          <form
            className="flex flex-col gap-2 lg:flex-row lg:items-center"
            onSubmit={(e) => {
              e.preventDefault();
              setSearch(searchInput.trim());
              resetToFirstPage();
            }}
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <Input
                placeholder="Search email, action, error, IP… (press Enter)"
                className="border-zinc-800 bg-zinc-900 pl-9 text-zinc-100"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
              />
            </div>
            <select
              className={SELECT_CLASS}
              value={range}
              onChange={(e) => {
                setRange(e.target.value as RangeValue);
                resetToFirstPage();
              }}
            >
              {RANGE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <select
              className={SELECT_CLASS}
              value={outcome}
              onChange={(e) => {
                setOutcome(e.target.value as typeof outcome);
                resetToFirstPage();
              }}
            >
              <option value="">All results</option>
              <option value="success">Successful</option>
              <option value="failure">Failed only</option>
            </select>
            <select
              className={SELECT_CLASS}
              value={source}
              onChange={(e) => {
                setSource(e.target.value as typeof source);
                resetToFirstPage();
              }}
            >
              <option value="">Users + system</option>
              <option value="http">User actions</option>
              <option value="system">System (sending)</option>
            </select>
            <select
              className={SELECT_CLASS}
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                resetToFirstPage();
              }}
            >
              <option value="">All areas</option>
              {(data?.categories ?? []).map((value) => (
                <option key={value} value={value}>
                  {humanizeCategory(value)}
                </option>
              ))}
            </select>
          </form>
        </CardHeader>

        <CardContent className="space-y-3">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-8" />
                <TableHead>Time</TableHead>
                <TableHead>Who</TableHead>
                <TableHead>What happened</TableHead>
                <TableHead>Result</TableHead>
                <TableHead className="text-right">Duration</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                Array.from({ length: 6 }).map((_, idx) => (
                  <TableRow key={idx}>
                    <TableCell colSpan={6}>
                      <Skeleton className="h-5 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              ) : !data || data.items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-10 text-center text-sm text-zinc-500">
                    No activity matches these filters yet.
                  </TableCell>
                </TableRow>
              ) : (
                data.items.map((log) => {
                  const expanded = expandedId === log.id;
                  return (
                    <Fragment key={log.id}>
                      <TableRow
                        className={`cursor-pointer ${!log.success ? 'bg-rose-500/5' : ''}`}
                        onClick={() => setExpandedId(expanded ? null : log.id)}
                      >
                        <TableCell className="text-zinc-500">
                          {expanded ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap" title={formatAbsolute(log.createdAt)}>
                          <span className="block text-sm">{formatRelative(log.createdAt)}</span>
                          <span className="block text-xs text-zinc-500">
                            {formatAbsolute(log.createdAt)}
                          </span>
                        </TableCell>
                        <TableCell>
                          <span className="block max-w-[220px] truncate text-sm">
                            {log.userEmail ?? (log.source === 'system' ? 'System' : 'Unknown')}
                          </span>
                          {log.workspaceName ? (
                            <span className="block text-xs text-zinc-500">{log.workspaceName}</span>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="neutral">{humanizeCategory(log.category)}</Badge>
                            <span className="text-sm">{log.action}</span>
                          </div>
                          {!log.success && log.errorMessage ? (
                            <span className="mt-1 block max-w-[520px] truncate text-xs text-rose-500">
                              {log.errorMessage}
                            </span>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <ResultBadge log={log} />
                        </TableCell>
                        <TableCell className="text-right text-xs text-zinc-500">
                          {log.durationMs !== null ? `${log.durationMs} ms` : '—'}
                        </TableCell>
                      </TableRow>
                      {expanded ? (
                        <TableRow>
                          <TableCell colSpan={6}>
                            <LogDetails log={log} />
                          </TableCell>
                        </TableRow>
                      ) : null}
                    </Fragment>
                  );
                })
              )}
            </TableBody>
          </Table>

          {pagination && pagination.total > 0 ? (
            <div className="flex items-center justify-between border-t border-zinc-800 pt-3 text-sm text-zinc-400">
              <span>
                {pagination.total.toLocaleString()} entries · page {pagination.page} of{' '}
                {pagination.totalPages}
                {page !== 1 && autoRefresh ? ' · live updates pause off page 1' : ''}
              </span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="border-zinc-700 text-zinc-200 hover:bg-zinc-800"
                  disabled={page <= 1 || isLoading}
                  onClick={() => {
                    setPage((value) => Math.max(1, value - 1));
                    setExpandedId(null);
                  }}
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="border-zinc-700 text-zinc-200 hover:bg-zinc-800"
                  disabled={page >= pagination.totalPages || isLoading}
                  onClick={() => {
                    setPage((value) => value + 1);
                    setExpandedId(null);
                  }}
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </section>
  );
}
