'use client';

import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CornerUpLeft,
  Inbox,
  Loader2,
  Mail,
  Send,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { getWarmupMailbox, type WarmupMailItem, type WarmupSender } from '@/lib/api/warmup';

interface WarmupMailboxDialogProps {
  sender: WarmupSender | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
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
  rescued_from_spam: {
    icon: ShieldCheck,
    label: 'Rescued',
    chip: 'bg-amber-500/10 text-amber-600',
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

function MailRow({ item, direction }: { item: WarmupMailItem; direction: 'out' | 'in' }) {
  const meta = MAIL_META[item.eventType] ?? MAIL_META.sent;
  const Icon = meta.icon;
  const counterpart = item.peerName ?? item.peerEmail ?? 'a warm-up peer';
  const subject = item.subject?.trim() || '(no subject)';

  return (
    <li className="rounded-lg border border-zinc-200 bg-white px-3 py-2.5 transition-colors hover:bg-zinc-50">
      <div className="flex items-start gap-2.5">
        <span
          className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${meta.chip}`}
        >
          <Icon className="h-3.5 w-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-sm font-medium text-zinc-900">{subject}</p>
            <span className="shrink-0 text-[11px] text-zinc-500">{timeAgo(item.createdAt)}</span>
          </div>
          <p className="mt-0.5 truncate text-xs text-zinc-600">
            <span className="font-medium text-zinc-500">
              {direction === 'out' ? 'To' : 'From'}:
            </span>{' '}
            {counterpart}
            <span
              className={`ml-2 inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium ${meta.chip}`}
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

function MailColumn({
  title,
  icon: Icon,
  accent,
  items,
  direction,
  emptyText,
}: {
  title: string;
  icon: LucideIcon;
  accent: string;
  items: WarmupMailItem[];
  direction: 'out' | 'in';
  emptyText: string;
}) {
  return (
    <div className="flex flex-col rounded-xl border border-zinc-200 bg-zinc-50">
      <div className="flex items-center justify-between border-b border-zinc-200 px-3 py-2.5">
        <span className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
          <span className={`flex h-6 w-6 items-center justify-center rounded-md ${accent}`}>
            <Icon className="h-3.5 w-3.5" />
          </span>
          {title}
        </span>
        <span className="rounded-full bg-white px-2 py-0.5 text-xs font-medium text-zinc-600">
          {items.length}
        </span>
      </div>
      {items.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-4 py-10 text-center">
          <Mail className="h-5 w-5 text-zinc-300" />
          <p className="text-xs text-zinc-500">{emptyText}</p>
        </div>
      ) : (
        <ul className="max-h-[380px] space-y-1.5 overflow-y-auto p-2">
          {items.map((item) => (
            <MailRow key={item.id} item={item} direction={direction} />
          ))}
        </ul>
      )}
    </div>
  );
}

export function WarmupMailboxDialog({ sender, open, onOpenChange }: WarmupMailboxDialogProps) {
  const [outgoing, setOutgoing] = useState<WarmupMailItem[]>([]);
  const [incoming, setIncoming] = useState<WarmupMailItem[]>([]);
  const [loading, setLoading] = useState(true);
  const pollingRef = useRef(false);

  const load = useCallback(
    async (senderId: string, silent = false) => {
      if (!silent) setLoading(true);
      try {
        const data = await getWarmupMailbox(senderId, 100);
        setOutgoing(data.outgoing);
        setIncoming(data.incoming);
      } catch {
        // Best-effort — the dialog keeps whatever it last showed.
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [],
  );

  // Fetch when the dialog opens, then keep it fresh while it stays open.
  useEffect(() => {
    if (!open || !sender) return;
    void load(sender.id);
    const tick = async () => {
      if (pollingRef.current || document.hidden) return;
      pollingRef.current = true;
      try {
        await load(sender.id, true);
      } finally {
        pollingRef.current = false;
      }
    };
    const id = window.setInterval(tick, 12000);
    return () => window.clearInterval(id);
  }, [open, sender, load]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Mail className="h-4 w-4 text-zinc-500" />
            {sender?.name ?? 'Mailbox'}
          </DialogTitle>
          <DialogDescription>
            Warm-up mail for{' '}
            <span className="font-medium text-zinc-700">{sender?.email ?? 'this inbox'}</span> —
            everything this inbox has sent and received, updating live.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center py-16 text-zinc-500">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading mail…
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            <MailColumn
              title="Outgoing"
              icon={ArrowUpRight}
              accent="bg-emerald-500/10 text-emerald-600"
              items={outgoing}
              direction="out"
              emptyText="No sent warm-up emails yet. Sends are staggered, so the first ones take a little while to appear."
            />
            <MailColumn
              title="Incoming"
              icon={ArrowDownLeft}
              accent="bg-sky-500/10 text-sky-600"
              items={incoming}
              direction="in"
              emptyText="No received warm-up emails yet. Incoming mail shows up after an inbox scan runs (IMAP required)."
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
