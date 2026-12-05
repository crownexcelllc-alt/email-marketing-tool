'use client';

import {
  AtSign,
  ChevronLeft,
  Inbox,
  Loader2,
  Mail,
  MailOpen,
  RefreshCw,
  Reply,
  Search,
  Send,
  Sparkles,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { HttpClientError } from '@/lib/api/errors';
import {
  getAiStatus,
  getThread,
  listThreads,
  sendReply,
  suggestReply,
  syncInbox,
  type InboxThreadDetail,
  type InboxThreadSummary,
} from '@/lib/api/inbox';
import { getSenderAccounts } from '@/lib/api/sender-accounts';
import type { EmailSenderAccount } from '@/lib/types/sender-account';

function errorMessage(error: unknown): string {
  if (error instanceof HttpClientError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Something went wrong. Please try again.';
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.round(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.round(hrs / 24);
  if (days < 7) return `${days}d`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function fullDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function initials(name: string, email: string): string {
  const base = (name || '').trim() || email;
  const parts = base.split(/[\s@.]+/).filter(Boolean);
  return (parts[0]?.[0] ?? '?').toUpperCase() + (parts[1]?.[0]?.toUpperCase() ?? '');
}

// Deterministic, friendly avatar tints keyed off the address.
const AVATAR_TINTS = [
  { bg: '#e0f2fe', fg: '#0369a1' },
  { bg: '#dcfce7', fg: '#15803d' },
  { bg: '#ede9fe', fg: '#6d28d9' },
  { bg: '#ffedd5', fg: '#c2410c' },
  { bg: '#fce7f3', fg: '#be185d' },
  { bg: '#fef9c3', fg: '#a16207' },
  { bg: '#cffafe', fg: '#0e7490' },
  { bg: '#e2e8f0', fg: '#334155' },
];

function avatarTint(seed: string): { bg: string; fg: string } {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return AVATAR_TINTS[h % AVATAR_TINTS.length];
}

type Folder = string; // 'inbox' | 'unread' | `mbx:<id>`

export default function InboxPage() {
  const [threads, setThreads] = useState<InboxThreadSummary[]>([]);
  const [mailboxes, setMailboxes] = useState<EmailSenderAccount[]>([]);
  const [folder, setFolder] = useState<Folder>('inbox');
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [thread, setThread] = useState<InboxThreadDetail | null>(null);
  const [isThreadLoading, setIsThreadLoading] = useState(false);

  const [body, setBody] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isSuggesting, setIsSuggesting] = useState(false);
  const [usedAi, setUsedAi] = useState(false);
  const [aiEnabled, setAiEnabled] = useState(false);

  const selectedIdRef = useRef<string | null>(null);
  const prevUnreadRef = useRef(0);
  const pollingRef = useRef(false);

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  const loadThreads = useCallback(async () => {
    setIsLoading(true);
    try {
      // Always pull the full set; unread/mailbox filtering happens client-side so
      // the folder rail can show accurate counts without extra round-trips.
      const fresh = await listThreads({ filter: 'all', search: search.trim() || undefined });
      prevUnreadRef.current = fresh.reduce((acc, t) => acc + t.unreadCount, 0);
      setThreads(fresh);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setIsLoading(false);
    }
  }, [search]);

  useEffect(() => {
    void loadThreads();
  }, [loadThreads]);

  useEffect(() => {
    getSenderAccounts('email')
      .then((accts) => setMailboxes(accts.filter((a): a is EmailSenderAccount => a.type === 'email')))
      .catch(() => setMailboxes([]));
  }, []);

  // Background refresh — reflects replies the server captured. Never touches the
  // composer, and only re-renders the open thread when a message was actually added.
  useEffect(() => {
    const POLL_MS = 25_000;
    const tick = async () => {
      if (pollingRef.current || document.hidden) return;
      pollingRef.current = true;
      try {
        const fresh = await listThreads({ filter: 'all', search: search.trim() || undefined });
        const unread = fresh.reduce((acc, t) => acc + t.unreadCount, 0);
        if (unread > prevUnreadRef.current) toast.message('New reply received');
        prevUnreadRef.current = unread;
        setThreads(fresh);

        const openId = selectedIdRef.current;
        if (openId) {
          const detail = await getThread(openId);
          setThread((prev) => {
            if (!prev || prev.threadId !== detail.threadId) return prev;
            const known = new Set(prev.messages.map((m) => m.id));
            const added = detail.messages.filter((m) => !known.has(m.id));
            if (added.length === 0) return prev;
            return { ...prev, messages: [...prev.messages, ...added] };
          });
        }
      } catch {
        // Silent — a background refresh must never interrupt the user.
      } finally {
        pollingRef.current = false;
      }
    };
    const id = setInterval(tick, POLL_MS);
    return () => clearInterval(id);
  }, [search]);

  useEffect(() => {
    getAiStatus()
      .then((s) => setAiEnabled(s.enabled))
      .catch(() => setAiEnabled(false));
  }, []);

  const openThread = useCallback(async (threadId: string) => {
    setSelectedId(threadId);
    setIsThreadLoading(true);
    setBody('');
    setUsedAi(false);
    try {
      const detail = await getThread(threadId);
      setThread(detail);
      setThreads((prev) =>
        prev.map((t) => (t.threadId === threadId ? { ...t, unreadCount: 0 } : t)),
      );
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setIsThreadLoading(false);
    }
  }, []);

  const closeThread = () => {
    setSelectedId(null);
    setThread(null);
  };

  const handleSync = async () => {
    setIsSyncing(true);
    try {
      const result = await syncInbox();
      toast.success(
        result.newMessages > 0
          ? `${result.newMessages} new repl${result.newMessages === 1 ? 'y' : 'ies'} fetched.`
          : 'No new replies. You are all caught up.',
      );
      if (result.mailboxesFailed > 0) {
        toast.warning(`${result.mailboxesFailed} mailbox(es) could not be reached.`);
      }
      await loadThreads();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSuggest = async () => {
    if (!thread) return;
    setIsSuggesting(true);
    try {
      const { suggestion } = await suggestReply({ threadId: thread.threadId });
      setBody(suggestion);
      setUsedAi(true);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setIsSuggesting(false);
    }
  };

  const handleSend = async () => {
    if (!thread || !body.trim()) return;
    setIsSending(true);
    try {
      const message = await sendReply({
        threadId: thread.threadId,
        body: body.trim(),
        aiGenerated: usedAi,
      });
      setThread((prev) => (prev ? { ...prev, messages: [...prev.messages, message] } : prev));
      setBody('');
      setUsedAi(false);
      toast.success('Reply sent.');
      await loadThreads();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setIsSending(false);
    }
  };

  const unreadTotal = useMemo(
    () => threads.reduce((acc, t) => acc + t.unreadCount, 0),
    [threads],
  );

  const mailboxById = useMemo(() => {
    const map = new Map<string, EmailSenderAccount>();
    for (const m of mailboxes) map.set(m.id, m);
    return map;
  }, [mailboxes]);

  const unreadByMailbox = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of threads) {
      if (t.unreadCount > 0) {
        map.set(t.senderAccountId, (map.get(t.senderAccountId) ?? 0) + t.unreadCount);
      }
    }
    return map;
  }, [threads]);

  const visibleThreads = useMemo(() => {
    let list = threads;
    if (folder === 'unread') list = list.filter((t) => t.unreadCount > 0);
    else if (folder.startsWith('mbx:')) {
      const id = folder.slice(4);
      list = list.filter((t) => t.senderAccountId === id);
    }
    return list;
  }, [threads, folder]);

  const activeMailbox = thread ? mailboxById.get(thread.senderAccountId) : undefined;

  const folderTitle =
    folder === 'unread'
      ? 'Unread'
      : folder.startsWith('mbx:')
        ? (mailboxById.get(folder.slice(4))?.name ?? 'Mailbox')
        : 'Inbox';

  return (
    <section className="flex h-full flex-col gap-4">
      {/* Top bar */}
      <header className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-semibold text-gray-900">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/10 text-sky-600">
              <Mail className="h-4 w-4" />
            </span>
            Mail
          </h2>
          <p className="mt-0.5 text-sm text-gray-500">
            Read and reply to prospect responses — right here, like your own inbox.
          </p>
        </div>
        <Button onClick={handleSync} disabled={isSyncing}>
          {isSyncing ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="mr-2 h-4 w-4" />
          )}
          Sync
        </Button>
      </header>

      {/* Email client */}
      <div className="flex min-h-0 flex-1 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        {/* ── Folder / mailbox rail ─────────────────────────────── */}
        <aside className="hidden w-56 shrink-0 flex-col border-r border-gray-200 bg-gray-50/70 lg:flex">
          <nav className="flex-1 space-y-0.5 overflow-y-auto p-3">
            <RailItem
              icon={Inbox}
              label="Inbox"
              count={threads.length}
              active={folder === 'inbox'}
              onClick={() => setFolder('inbox')}
            />
            <RailItem
              icon={MailOpen}
              label="Unread"
              count={unreadTotal}
              highlight
              active={folder === 'unread'}
              onClick={() => setFolder('unread')}
            />

            <p className="px-2 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
              Mailboxes
            </p>
            {mailboxes.length === 0 ? (
              <p className="px-2 py-1 text-xs text-gray-400">No inboxes connected</p>
            ) : (
              mailboxes.map((m) => (
                <RailItem
                  key={m.id}
                  icon={AtSign}
                  label={m.name}
                  sub={m.email}
                  count={unreadByMailbox.get(m.id) ?? 0}
                  highlight
                  active={folder === `mbx:${m.id}`}
                  onClick={() => setFolder(`mbx:${m.id}`)}
                />
              ))
            )}
          </nav>
          <div className="border-t border-gray-200 p-3">
            <p className="text-[11px] text-gray-400">
              Replies sync automatically every few minutes.
            </p>
          </div>
        </aside>

        {/* ── Thread list ───────────────────────────────────────── */}
        <div
          className={`${selectedId ? 'hidden md:flex' : 'flex'} w-full shrink-0 flex-col border-r border-gray-200 md:w-[340px]`}
        >
          <div className="shrink-0 space-y-2.5 border-b border-gray-200 p-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-gray-900">{folderTitle}</span>
              <span className="text-xs text-gray-400">
                {visibleThreads.length} {visibleThreads.length === 1 ? 'thread' : 'threads'}
              </span>
            </div>
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search mail…"
                className="w-full rounded-lg border border-gray-200 bg-gray-50 py-2 pl-8 pr-3 text-sm text-gray-900 outline-none placeholder:text-gray-400 focus:border-sky-400 focus:bg-white"
              />
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {isLoading ? (
              <div className="flex items-center justify-center py-16 text-sm text-gray-400">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading…
              </div>
            ) : visibleThreads.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-gray-100">
                  <Mail className="h-6 w-6 text-gray-400" />
                </div>
                <p className="text-sm font-medium text-gray-700">Nothing here yet</p>
                <p className="text-xs text-gray-400">
                  {folder === 'unread'
                    ? 'No unread messages — you’re all caught up.'
                    : 'When prospects reply, their messages land here. Hit Sync to check now.'}
                </p>
              </div>
            ) : (
              <ul>
                {visibleThreads.map((t) => {
                  const unread = t.unreadCount > 0;
                  const tint = avatarTint(t.prospectEmail || t.prospectName);
                  const selected = selectedId === t.threadId;
                  return (
                    <li key={t.threadId}>
                      <button
                        onClick={() => openThread(t.threadId)}
                        className={`relative flex w-full gap-3 border-b border-gray-100 px-3 py-3 text-left transition-colors ${
                          selected ? 'bg-sky-50' : 'hover:bg-gray-50'
                        }`}
                      >
                        {selected && (
                          <span className="absolute inset-y-0 left-0 w-0.5 bg-sky-500" />
                        )}
                        <span
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                          style={{ backgroundColor: tint.bg, color: tint.fg }}
                        >
                          {initials(t.prospectName, t.prospectEmail)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center justify-between gap-2">
                            <span
                              className={`truncate text-sm ${unread ? 'font-semibold text-gray-900' : 'font-medium text-gray-700'}`}
                            >
                              {t.prospectName || t.prospectEmail}
                            </span>
                            <span className="shrink-0 text-[11px] text-gray-400">
                              {timeAgo(t.lastAt)}
                            </span>
                          </span>
                          <span
                            className={`block truncate text-xs ${unread ? 'font-medium text-gray-800' : 'text-gray-600'}`}
                          >
                            {t.subject || '(no subject)'}
                          </span>
                          <span className="mt-0.5 flex items-center gap-1.5">
                            <span className="min-w-0 flex-1 truncate text-xs text-gray-400">
                              {t.snippet}
                            </span>
                            {t.messageCount > 1 && (
                              <span className="shrink-0 rounded bg-gray-100 px-1 text-[10px] font-medium text-gray-500">
                                {t.messageCount}
                              </span>
                            )}
                            {unread && (
                              <span className="h-2 w-2 shrink-0 rounded-full bg-sky-500" />
                            )}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* ── Reading pane ──────────────────────────────────────── */}
        <main
          className={`${selectedId ? 'flex' : 'hidden md:flex'} min-w-0 flex-1 flex-col bg-white`}
        >
          {!thread ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-10 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-sky-50 text-sky-500">
                <Mail className="h-8 w-8" />
              </div>
              <p className="text-sm font-medium text-gray-700">Select a conversation</p>
              <p className="max-w-xs text-xs text-gray-400">
                Pick a message from the list to read the full thread and reply.
              </p>
            </div>
          ) : (
            <>
              {/* Thread header */}
              <div className="shrink-0 border-b border-gray-200 px-4 py-3.5 sm:px-6">
                <div className="mb-2 flex items-center gap-2">
                  <button
                    onClick={closeThread}
                    className="-ml-1 rounded-md p-1 text-gray-500 hover:bg-gray-100 md:hidden"
                    aria-label="Back to list"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <h3 className="min-w-0 flex-1 truncate text-base font-semibold text-gray-900 sm:text-lg">
                    {thread.subject || '(no subject)'}
                  </h3>
                </div>
                <div className="flex items-center gap-3">
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                    style={{
                      backgroundColor: avatarTint(thread.prospectEmail).bg,
                      color: avatarTint(thread.prospectEmail).fg,
                    }}
                  >
                    {initials(thread.prospectName, thread.prospectEmail)}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-gray-900">
                      {thread.prospectName || thread.prospectEmail}
                      <span className="ml-1.5 font-normal text-gray-400">
                        &lt;{thread.prospectEmail}&gt;
                      </span>
                    </div>
                    <div className="truncate text-xs text-gray-400">
                      to {activeMailbox?.email ?? 'your inbox'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Messages */}
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-gray-50/60 p-4 sm:p-6">
                {isThreadLoading ? (
                  <div className="flex items-center justify-center py-16 text-sm text-gray-400">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading…
                  </div>
                ) : (
                  thread.messages.map((m) => {
                    const outgoing = m.direction === 'outgoing';
                    const who = outgoing ? 'You' : m.fromName || m.fromAddress;
                    const tint = avatarTint(outgoing ? 'you-sender' : m.fromAddress || who);
                    return (
                      <article
                        key={m.id}
                        className={`rounded-xl border bg-white p-4 shadow-sm ${
                          outgoing ? 'border-sky-100 bg-sky-50/40' : 'border-gray-200'
                        }`}
                      >
                        <div className="mb-2 flex items-center gap-2.5">
                          <span
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold"
                            style={{ backgroundColor: tint.bg, color: tint.fg }}
                          >
                            {outgoing ? 'Y' : initials(m.fromName, m.fromAddress)}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-medium text-gray-900">
                              {who}
                              {m.aiGenerated && (
                                <span className="ml-2 inline-flex items-center gap-1 rounded bg-indigo-500/10 px-1.5 py-0.5 text-[10px] font-medium text-indigo-600">
                                  <Sparkles className="h-2.5 w-2.5" /> AI
                                </span>
                              )}
                            </div>
                            <div className="truncate text-[11px] text-gray-400">
                              {outgoing ? `to ${m.toAddress}` : m.fromAddress}
                            </div>
                          </div>
                          <span className="shrink-0 text-[11px] text-gray-400">
                            {fullDate(m.receivedAt)}
                          </span>
                        </div>
                        <div className="whitespace-pre-wrap break-words text-sm leading-relaxed text-gray-700">
                          {m.text || m.snippet}
                        </div>
                      </article>
                    );
                  })
                )}
              </div>

              {/* Composer */}
              <div className="shrink-0 border-t border-gray-200 bg-white p-3 sm:p-4">
                <div className="rounded-xl border border-gray-200 focus-within:border-sky-400 focus-within:ring-1 focus-within:ring-sky-200">
                  <div className="flex items-center gap-2 border-b border-gray-100 px-3 py-2 text-xs text-gray-500">
                    <Reply className="h-3.5 w-3.5 text-gray-400" />
                    Reply to{' '}
                    <span className="font-medium text-gray-700">
                      {thread.prospectName || thread.prospectEmail}
                    </span>
                  </div>
                  <textarea
                    value={body}
                    onChange={(e) => {
                      setBody(e.target.value);
                      setUsedAi(false);
                    }}
                    placeholder="Write your reply…"
                    rows={3}
                    className="w-full resize-none bg-transparent px-3 py-2.5 text-sm text-gray-900 outline-none placeholder:text-gray-400"
                  />
                  <div className="flex items-center justify-between gap-2 px-3 pb-2.5">
                    <Button
                      variant="outline"
                      size="sm"
                      className="border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                      onClick={handleSuggest}
                      disabled={!aiEnabled || isSuggesting}
                      title={aiEnabled ? 'Draft a reply with AI' : 'AI is not configured'}
                    >
                      {isSuggesting ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <Sparkles className="mr-2 h-4 w-4 text-indigo-500" />
                      )}
                      AI draft
                    </Button>
                    <Button size="sm" onClick={handleSend} disabled={isSending || !body.trim()}>
                      {isSending ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <Send className="mr-2 h-4 w-4" />
                      )}
                      Send
                    </Button>
                  </div>
                </div>
                {!aiEnabled && (
                  <p className="mt-1.5 px-1 text-[11px] text-gray-400">
                    AI drafts are off. Add an <code className="text-gray-500">AI_API_KEY</code> on the
                    server to enable them.
                  </p>
                )}
              </div>
            </>
          )}
        </main>
      </div>
    </section>
  );
}

function RailItem({
  icon: Icon,
  label,
  sub,
  count,
  active,
  highlight,
  onClick,
}: {
  icon: typeof Inbox;
  label: string;
  sub?: string;
  count?: number;
  active?: boolean;
  highlight?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
        active ? 'bg-sky-500/10 text-sky-700' : 'text-gray-700 hover:bg-gray-100'
      }`}
    >
      <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-sky-600' : 'text-gray-400'}`} />
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-sm ${active ? 'font-semibold' : 'font-medium'}`}>
          {label}
        </span>
        {sub && <span className="block truncate text-[11px] text-gray-400">{sub}</span>}
      </span>
      {count !== undefined && count > 0 && (
        <span
          className={`shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${
            highlight ? 'bg-sky-500 text-white' : 'bg-gray-200 text-gray-600'
          }`}
        >
          {count}
        </span>
      )}
    </button>
  );
}
