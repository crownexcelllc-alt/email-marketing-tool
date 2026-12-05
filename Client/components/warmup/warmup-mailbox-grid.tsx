'use client';

import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CornerUpLeft,
  Inbox,
  Loader2,
  Mailbox,
  Send,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getWarmupMailbox, type WarmupMailItem, type WarmupMailbox } from '@/lib/api/warmup';

interface MailboxSender {
  id: string;
  name: string;
  email: string | null;
}

interface WarmupMailboxGridProps {
  senders: MailboxSender[];
}

interface MailMeta {
  icon: LucideIcon;
  label: string;
  chip: string;
  isError?: boolean;
}

const MAIL_META: Record<string, MailMeta> = {
  sent: { icon: Send, label: 'Sent', chip: 'bg-emerald-500/10 text-emerald-600' },
  replied: { icon: CornerUpLeft, label: 'Reply', chip: 'bg-violet-500/10 text-violet-600' },
  send_failed: {
    icon: AlertTriangle,
    label: 'Failed',
    chip: 'bg-red-500/10 text-red-600',
    isError: true,
  },
  received_inbox: { icon: Inbox, label: 'Inbox', chip: 'bg-sky-500/10 text-sky-600' },
  rescued_from_spam: { icon: ShieldCheck, label: 'Rescued', chip: 'bg-amber-500/10 text-amber-600' },
};

type MailRow = WarmupMailItem & { dir: 'out' | 'in' };

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const sec = Math.round(diff / 1000);
  if (sec < 10) return 'just now';
  if (sec < 60) return `${sec}s ago`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return `${Math.round(hr / 24)}d ago`;
}

function Row({ item }: { item: MailRow }) {
  const meta = MAIL_META[item.eventType] ?? MAIL_META.sent;
  const Icon = meta.icon;
  const counterpart = item.peerName ?? item.peerEmail ?? 'a warm-up peer';
  const subject = item.subject?.trim() || '(no subject)';

  return (
    <li className="rounded-lg border border-gray-200 bg-white px-3 py-2.5 transition-colors hover:bg-gray-50">
      <div className="flex items-start gap-2.5">
        <span
          className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${meta.chip}`}
        >
          <Icon className="h-3.5 w-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-sm font-medium text-gray-900">{subject}</p>
            <span className="shrink-0 text-[11px] text-gray-400">{timeAgo(item.createdAt)}</span>
          </div>
          <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-gray-600">
            {item.dir === 'out' ? (
              <ArrowUpRight className="h-3 w-3 shrink-0 text-emerald-500" />
            ) : (
              <ArrowDownLeft className="h-3 w-3 shrink-0 text-sky-500" />
            )}
            <span className="truncate">
              <span className="text-gray-400">{item.dir === 'out' ? 'To' : 'From'}:</span>{' '}
              {counterpart}
            </span>
            <span
              className={`ml-auto shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${meta.chip}`}
            >
              {meta.label}
            </span>
          </p>
          {meta.isError && item.detail ? (
            <p className="mt-0.5 truncate text-[11px] text-red-600">{item.detail}</p>
          ) : null}
        </div>
      </div>
    </li>
  );
}

function MailboxCard({
  sender,
  box,
  loading,
}: {
  sender: MailboxSender;
  box: WarmupMailbox | undefined;
  loading: boolean;
}) {
  const rows = useMemo<MailRow[]>(() => {
    if (!box) return [];
    const merged: MailRow[] = [
      ...box.outgoing.map((m) => ({ ...m, dir: 'out' as const })),
      ...box.incoming.map((m) => ({ ...m, dir: 'in' as const })),
    ];
    merged.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return merged;
  }, [box]);

  const sentCount = box?.outgoing.length ?? 0;
  const recvCount = box?.incoming.length ?? 0;

  return (
    <Card className="flex min-w-0 flex-col border-zinc-800 bg-zinc-900/60 text-zinc-100">
      <CardHeader className="gap-1 space-y-0 pb-3">
        <CardTitle className="flex items-center gap-2 text-sm">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sky-500/10 text-sky-600">
            <Mailbox className="h-4 w-4" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold text-gray-900">{sender.name}</span>
            <span className="block truncate text-xs font-normal text-gray-500">
              {sender.email ?? '—'}
            </span>
          </span>
        </CardTitle>
        <div className="flex items-center gap-3 pl-9 text-[11px] text-gray-500">
          <span className="flex items-center gap-1">
            <ArrowUpRight className="h-3 w-3 text-emerald-500" /> {sentCount} sent
          </span>
          <span className="flex items-center gap-1">
            <ArrowDownLeft className="h-3 w-3 text-sky-500" /> {recvCount} received
          </span>
        </div>
      </CardHeader>
      <CardContent className="flex-1">
        {loading && !box ? (
          <div className="flex items-center justify-center py-12 text-sm text-gray-400">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading…
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-12 text-center">
            <Inbox className="h-6 w-6 text-gray-300" />
            <p className="text-xs text-gray-500">
              No warm-up mail yet. Sends are staggered to look natural, and incoming mail appears
              after an inbox scan runs.
            </p>
          </div>
        ) : (
          <ul className="max-h-[440px] space-y-1.5 overflow-y-auto pr-1">
            {rows.map((item) => (
              <Row key={`${item.dir}-${item.id}`} item={item} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Side-by-side mailboxes: one column per inbox, each showing all of that
 * inbox's warm-up mail (outgoing + incoming) in one live stream. Replaces the
 * per-row "View mail" dialog so both inboxes are visible at a glance.
 */
export function WarmupMailboxGrid({ senders }: WarmupMailboxGridProps) {
  const [boxes, setBoxes] = useState<Record<string, WarmupMailbox>>({});
  const [loading, setLoading] = useState(true);

  const idsKey = senders.map((s) => s.id).join(',');

  useEffect(() => {
    const ids = idsKey ? idsKey.split(',') : [];
    if (ids.length === 0) return;
    let active = true;

    const run = async (silent: boolean) => {
      const entries = await Promise.all(
        ids.map(async (id) => {
          try {
            return [id, await getWarmupMailbox(id, 100)] as const;
          } catch {
            return [id, null] as const;
          }
        }),
      );
      if (!active) return;
      setBoxes((prev) => {
        const next = { ...prev };
        for (const [id, data] of entries) if (data) next[id] = data;
        return next;
      });
      if (!silent) setLoading(false);
    };

    void run(false);
    const timer = window.setInterval(() => void run(true), 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [idsKey]);

  if (senders.length === 0) return null;

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 px-1">
        <h3 className="text-sm font-semibold text-gray-900">Mailboxes</h3>
        <span className="flex items-center gap-1 text-[11px] text-gray-400">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
          </span>
          live · auto-refresh
        </span>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {senders.map((sender) => (
          <MailboxCard key={sender.id} sender={sender} box={boxes[sender.id]} loading={loading} />
        ))}
      </div>
    </div>
  );
}
