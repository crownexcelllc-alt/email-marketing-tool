'use client';

import {
  AlertTriangle,
  CornerUpLeft,
  Inbox,
  Loader2,
  Send,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { WarmupActivityItem, WarmupEventType } from '@/lib/api/warmup';

interface WarmupActivityLogProps {
  items: WarmupActivityItem[];
  cycleIntervalMinutes: number;
  loading?: boolean;
}

interface EventMeta {
  icon: LucideIcon;
  label: string;
  chip: string;
  isError?: boolean;
}

const EVENT_META: Record<WarmupEventType, EventMeta> = {
  sent: { icon: Send, label: 'Sent warm-up email', chip: 'bg-emerald-500/10 text-emerald-600' },
  received_inbox: { icon: Inbox, label: 'Landed in inbox', chip: 'bg-sky-500/10 text-sky-600' },
  rescued_from_spam: {
    icon: ShieldCheck,
    label: 'Rescued from spam',
    chip: 'bg-amber-500/10 text-amber-600',
  },
  replied: { icon: CornerUpLeft, label: 'Auto-replied', chip: 'bg-violet-500/10 text-violet-600' },
  send_failed: {
    icon: AlertTriangle,
    label: 'Send failed',
    chip: 'bg-red-500/10 text-red-600',
    isError: true,
  },
  scan_failed: {
    icon: AlertTriangle,
    label: 'Scan failed',
    chip: 'bg-red-500/10 text-red-600',
    isError: true,
  },
};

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

export function WarmupActivityLog({
  items,
  cycleIntervalMinutes,
  loading = false,
}: WarmupActivityLogProps) {
  return (
    <Card className="border-zinc-800 bg-zinc-900/60 text-zinc-100">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
          </span>
          Warm-up Activity
        </CardTitle>
        <span className="text-[11px] text-zinc-500">live · auto-refresh</span>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center text-sm text-zinc-500">
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <>
                <Inbox className="h-6 w-6 text-zinc-400" />
                <p className="max-w-sm">
                  No activity yet. Sends are staggered over up to{' '}
                  <strong className="text-zinc-700">{cycleIntervalMinutes} min</strong> to look
                  natural, so a cycle you just ran trickles out over time — events appear here as
                  they fire.
                </p>
              </>
            )}
          </div>
        ) : (
          <ul className="max-h-[420px] space-y-1 overflow-y-auto pr-1">
            {items.map((item) => {
              const meta = EVENT_META[item.eventType];
              const Icon = meta.icon;
              return (
                <li
                  key={item.id}
                  className="flex items-start gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-zinc-800/40"
                >
                  <span
                    className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${meta.chip}`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-sm font-medium text-zinc-800">{meta.label}</p>
                      <span className="shrink-0 text-[11px] text-zinc-500">
                        {timeAgo(item.createdAt)}
                      </span>
                    </div>
                    <p className="truncate text-xs text-zinc-500">
                      <span className="text-zinc-600">{item.senderName}</span>
                      {item.peerName ? (
                        <>
                          {' '}
                          <span className="text-zinc-400">→</span>{' '}
                          <span className="text-zinc-600">{item.peerName}</span>
                        </>
                      ) : null}
                    </p>
                    {meta.isError && item.detail ? (
                      <p className="mt-0.5 truncate text-xs text-red-600">{item.detail}</p>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
