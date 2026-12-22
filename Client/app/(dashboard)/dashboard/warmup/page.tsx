'use client';

import { Flame, Inbox, Loader2, Play, Plus, Settings2, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { SenderAccountFormDialog } from '@/components/sender-accounts/sender-account-form-dialog';
import { StatCard } from '@/components/dashboard/stat-card';
import { WarmupActivityLog } from '@/components/warmup/warmup-activity-log';
import { WarmupAddEmailDialog } from '@/components/warmup/warmup-add-email-dialog';
import { WarmupConfigDialog } from '@/components/warmup/warmup-config-dialog';
import { WarmupMailboxGrid } from '@/components/warmup/warmup-mailbox-grid';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { HttpClientError } from '@/lib/api/errors';
import { canEditFeature } from '@/lib/constants/permissions';
import { useAuthStore } from '@/lib/stores/auth-store';
import { createSenderAccount } from '@/lib/api/sender-accounts';
import {
  getWarmupEvents,
  getWarmupOverview,
  runWarmupNow,
  updateWarmupSender,
  type WarmupActivityItem,
  type WarmupOverview,
  type WarmupSender,
} from '@/lib/api/warmup';
import type { SenderAccountFormValues } from '@/lib/validators/sender-account';

function errorMessage(error: unknown): string {
  if (error instanceof HttpClientError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Something went wrong. Please try again.';
}

const STATUS_STYLES: Record<WarmupSender['warmupStatus'], string> = {
  inactive: 'border-zinc-700 bg-zinc-800 text-zinc-300',
  ramping: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  active: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  paused: 'border-zinc-600 bg-zinc-800 text-zinc-400',
};

export default function WarmupPage() {
  const currentUser = useAuthStore((state) => state.user);
  const canEditWarmup = canEditFeature(currentUser, 'warmup');
  const canEditSenderAccounts = canEditFeature(currentUser, 'sender_accounts');
  const [overview, setOverview] = useState<WarmupOverview | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRunning, setIsRunning] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [configSender, setConfigSender] = useState<WarmupSender | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isSavingSender, setIsSavingSender] = useState(false);
  const [events, setEvents] = useState<WarmupActivityItem[]>([]);
  const [eventsLoading, setEventsLoading] = useState(true);
  const pollingRef = useRef(false);

  const loadEvents = useCallback(async () => {
    try {
      setEvents(await getWarmupEvents());
    } catch {
      // Activity feed is best-effort — don't surface a toast on a silent poll.
    } finally {
      setEventsLoading(false);
    }
  }, []);

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setIsLoading(true);
      try {
        const [overviewData] = await Promise.all([getWarmupOverview(), loadEvents()]);
        setOverview(overviewData);
      } catch (error) {
        if (!silent) toast.error(errorMessage(error));
      } finally {
        if (!silent) setIsLoading(false);
      }
    },
    [loadEvents],
  );

  useEffect(() => {
    void load();
  }, [load]);

  // Auto-refresh the overview + activity feed so sends/receipts appear as they
  // fire. Staggered sends trickle out over the cycle window, so keep it polling.
  useEffect(() => {
    const tick = async () => {
      if (pollingRef.current || document.hidden) return;
      pollingRef.current = true;
      try {
        await load(true);
      } finally {
        pollingRef.current = false;
      }
    };
    const id = window.setInterval(tick, 12000);
    return () => window.clearInterval(id);
  }, [load]);

  const avgDeliverability = useMemo(() => {
    const enabled = overview?.senders.filter((s) => s.enabled) ?? [];
    if (!enabled.length) return null;
    const sum = enabled.reduce((acc, s) => acc + s.stats.deliverabilityScore, 0);
    return Math.round(sum / enabled.length);
  }, [overview]);

  const totalRescued = useMemo(
    () => overview?.senders.reduce((acc, s) => acc + s.stats.totalRescuedFromSpam, 0) ?? 0,
    [overview],
  );

  const handleToggle = async (sender: WarmupSender) => {
    setTogglingId(sender.id);
    try {
      await updateWarmupSender(sender.id, { enabled: !sender.enabled });
      toast.success(!sender.enabled ? 'Warm-up started.' : 'Warm-up paused.');
      await load();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setTogglingId(null);
    }
  };

  const handleRunNow = async () => {
    setIsRunning(true);
    try {
      const result = await runWarmupNow();
      toast.success(`Cycle queued: ${result.sendJobs} sends, ${result.scanJobs} inbox scans.`);
      await load();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setIsRunning(false);
    }
  };

  const openConfig = (sender: WarmupSender) => {
    setConfigSender(sender);
    setIsDialogOpen(true);
  };

  // Add an existing sender account to the warm-up pool (the picker).
  const handleAddExisting = async (senderId: string) => {
    setIsSavingSender(true);
    try {
      await updateWarmupSender(senderId, { enabled: true });
      toast.success('Added to warm-up.');
      setIsAddOpen(false);
      await load();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setIsSavingSender(false);
    }
  };

  // Create a brand-new email sender straight from the warm-up page (needs 2+ to
  // run the pool). Reuses the Sender Accounts form; the inbox shows up once saved.
  const handleAddSender = async (values: SenderAccountFormValues) => {
    setIsSavingSender(true);
    try {
      await createSenderAccount(values);
      toast.success('Email sender added.');
      setIsCreateOpen(false);
      await load();
    } catch (error) {
      toast.error(errorMessage(error));
      throw error;
    } finally {
      setIsSavingSender(false);
    }
  };

  return (
    <section className="space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="max-w-xl">
          <h2 className="flex items-center gap-2 text-base font-semibold text-zinc-100">
            <Flame className="h-5 w-5 text-orange-400" />
            Email Warm-up
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Build sender reputation so campaigns land in the inbox, not spam. Enabled inboxes email
            each other on a slowly rising schedule, rescue warm-up mail from spam, and auto-reply.
          </p>
        </div>
        {canEditWarmup ? <div className="flex shrink-0 items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            className="border-zinc-800 bg-zinc-900 text-zinc-200 hover:bg-zinc-800"
            onClick={() => setIsAddOpen(true)}
          >
            <Plus className="mr-2 h-4 w-4" />
            Add email
          </Button>
          <Button size="sm" onClick={handleRunNow} disabled={isRunning || !overview?.canRunFullLoop}>
            {isRunning ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Play className="mr-2 h-4 w-4" />
            )}
            Run cycle now
          </Button>
        </div> : null}
      </div>

      {!isLoading && overview && !overview.canRunFullLoop && (
        <Card className="border-amber-500/40 bg-amber-500/10 text-zinc-900">
          <CardContent className="flex items-start gap-2 py-3 text-sm text-zinc-900">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
            <span>
              Warm-up needs at least <strong>2 enabled email senders</strong> to exchange mail.
              Enable two or more inboxes below to start the pool.
            </span>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          icon={Flame}
          accent="amber"
          label="Pool size"
          value={overview ? String(overview.enabledCount) : '—'}
          helper="enabled inboxes"
        />
        <StatCard
          icon={ShieldCheck}
          accent="emerald"
          label="Avg deliverability"
          value={avgDeliverability === null ? '—' : `${avgDeliverability}%`}
          helper="inbox vs spam (7d)"
        />
        <StatCard
          icon={Inbox}
          accent="sky"
          label="Rescued from spam"
          value={String(totalRescued)}
          helper="all time"
        />
        <StatCard
          icon={Settings2}
          accent="violet"
          label="IMAP connected"
          value={overview ? `${overview.imapCount}/${overview.senders.length}` : '—'}
          helper="full-loop ready"
        />
      </div>

      <Card className="border-zinc-800 bg-zinc-900/60 text-zinc-100">
        <CardHeader>
          <CardTitle className="text-base">Inboxes</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="flex items-center justify-center py-10 text-zinc-400">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading…
            </div>
          ) : !overview || overview.senders.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-10 text-center text-sm text-zinc-400">
              <p>No email sender accounts yet. Add one to start warming up.</p>
              {canEditWarmup ? <Button onClick={() => setIsAddOpen(true)}>
                <Plus className="mr-2 h-4 w-4" />
                Add email
              </Button> : null}
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="border-zinc-800 hover:bg-transparent">
                  <TableHead className="text-zinc-400">Inbox</TableHead>
                  <TableHead className="text-zinc-400">Status</TableHead>
                  <TableHead className="text-zinc-400">Today&apos;s target</TableHead>
                  <TableHead className="text-zinc-400">Sent</TableHead>
                  <TableHead className="text-zinc-400">Inbox / Rescued</TableHead>
                  <TableHead className="text-zinc-400">Score</TableHead>
                  <TableHead className="text-zinc-400">IMAP</TableHead>
                  {canEditWarmup ? <TableHead className="text-right text-zinc-400">Actions</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {overview.senders.map((sender) => (
                  <TableRow key={sender.id} className="border-zinc-800">
                    <TableCell>
                      <div className="font-medium text-zinc-100">{sender.name}</div>
                      <div className="text-xs text-zinc-500">{sender.email ?? '—'}</div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={STATUS_STYLES[sender.warmupStatus]}>
                        {sender.warmupStatus}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-zinc-300">
                      {sender.enabled ? `${sender.currentDailyTarget}/day` : '—'}
                    </TableCell>
                    <TableCell className="text-zinc-300">{sender.stats.totalSent}</TableCell>
                    <TableCell className="text-zinc-300">
                      {sender.stats.totalReceivedInbox} / {sender.stats.totalRescuedFromSpam}
                    </TableCell>
                    <TableCell>
                      <span
                        className={
                          sender.stats.deliverabilityScore >= 80
                            ? 'text-emerald-400'
                            : sender.stats.deliverabilityScore >= 50
                              ? 'text-amber-400'
                              : 'text-red-400'
                        }
                      >
                        {sender.stats.deliverabilityScore}%
                      </span>
                    </TableCell>
                    <TableCell>
                      {sender.hasImap ? (
                        <Badge variant="outline" className="border-emerald-500/40 bg-emerald-500/10 text-emerald-300">
                          connected
                        </Badge>
                      ) : (
                        <span className="text-xs text-zinc-500">not set</span>
                      )}
                    </TableCell>
                    {canEditWarmup ? <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
                          onClick={() => openConfig(sender)}
                        >
                          <Settings2 className="mr-1.5 h-3.5 w-3.5" />
                          Configure
                        </Button>
                        <Button
                          size="sm"
                          variant={sender.enabled ? 'outline' : 'default'}
                          className={
                            sender.enabled
                              ? 'h-8 border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
                              : 'h-8'
                          }
                          onClick={() => handleToggle(sender)}
                          disabled={togglingId === sender.id}
                        >
                          {togglingId === sender.id && (
                            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                          )}
                          {sender.enabled ? 'Pause' : 'Start'}
                        </Button>
                      </div>
                    </TableCell> : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {overview && overview.senders.length > 0 && (
        <WarmupMailboxGrid
          senders={overview.senders.map((s) => ({ id: s.id, name: s.name, email: s.email }))}
        />
      )}

      <WarmupActivityLog
        items={events}
        cycleIntervalMinutes={overview?.cycleIntervalMinutes ?? 180}
        loading={eventsLoading}
      />

      {canEditWarmup ? <WarmupConfigDialog
        sender={configSender}
        open={isDialogOpen}
        onOpenChange={setIsDialogOpen}
        onSaved={load}
      /> : null}

      {canEditWarmup ? <WarmupAddEmailDialog
        open={isAddOpen}
        onOpenChange={setIsAddOpen}
        senders={overview?.senders ?? []}
        onAddExisting={handleAddExisting}
        onCreateNew={canEditSenderAccounts ? () => {
          setIsAddOpen(false);
          setIsCreateOpen(true);
        } : undefined}
        isSubmitting={isSavingSender}
      /> : null}

      {canEditWarmup && canEditSenderAccounts ? <SenderAccountFormDialog
        open={isCreateOpen}
        onOpenChange={setIsCreateOpen}
        onSubmit={handleAddSender}
        isSubmitting={isSavingSender}
      /> : null}
    </section>
  );
}
