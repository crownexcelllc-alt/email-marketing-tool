'use client';

import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Inbox,
  Loader2,
  Mail,
  MailOpen,
  PenSquare,
  Reply,
  Search,
  Send,
  Sparkles,
  Star,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ComposeDialog } from '@/components/inbox/compose-dialog';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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

type Folder = 'inbox' | 'unread' | 'read' | 'starred';

const PAGE_SIZE = 12;
const STAR_KEY = 'inbox:starred';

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

export default function InboxPage() {
  const [threads, setThreads] = useState<InboxThreadSummary[]>([]);
  const [mailboxes, setMailboxes] = useState<EmailSenderAccount[]>([]);
  const [mailboxFilter, setMailboxFilter] = useState<string>('all'); // 'all' | senderAccountId
  const [folder, setFolder] = useState<Folder>('inbox');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<'newest' | 'oldest'>('newest');
  const [page, setPage] = useState(1);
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

  const [starred, setStarred] = useState<Set<string>>(new Set());
  const [selectedThreadIds, setSelectedThreadIds] = useState<Set<string>>(new Set());
  const [composeOpen, setComposeOpen] = useState(false);

  const selectedIdRef = useRef<string | null>(null);
  const prevUnreadRef = useRef(0);
  const pollingRef = useRef(false);

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  // Starred lives in the browser (no server flag yet) — load/persist locally.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STAR_KEY);
      if (raw) setStarred(new Set(JSON.parse(raw) as string[]));
    } catch {
      // ignore corrupt storage
    }
  }, []);

  const persistStars = useCallback((next: Set<string>) => {
    try {
      localStorage.setItem(STAR_KEY, JSON.stringify([...next]));
    } catch {
      // storage unavailable — stars stay in-memory for the session
    }
  }, []);

  const loadThreads = useCallback(async () => {
    setIsLoading(true);
    try {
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

  // Reset pagination when the view changes.
  useEffect(() => {
    setPage(1);
  }, [folder, mailboxFilter, search, sort]);

  // Background refresh — reflects synced replies without disturbing the composer.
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
        // silent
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

  const toggleStar = (threadId: string) => {
    setStarred((prev) => {
      const next = new Set(prev);
      if (next.has(threadId)) next.delete(threadId);
      else next.add(threadId);
      persistStars(next);
      return next;
    });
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

  const mailboxById = useMemo(() => {
    const map = new Map<string, EmailSenderAccount>();
    for (const m of mailboxes) map.set(m.id, m);
    return map;
  }, [mailboxes]);

  // Threads scoped to the chosen mailbox (the heading dropdown).
  const scoped = useMemo(
    () => (mailboxFilter === 'all' ? threads : threads.filter((t) => t.senderAccountId === mailboxFilter)),
    [threads, mailboxFilter],
  );

  const counts = useMemo(
    () => ({
      inbox: scoped.length,
      unread: scoped.filter((t) => t.unreadCount > 0).length,
      read: scoped.filter((t) => t.unreadCount === 0).length,
      starred: scoped.filter((t) => starred.has(t.threadId)).length,
    }),
    [scoped, starred],
  );

  const visibleThreads = useMemo(() => {
    let list = scoped;
    if (folder === 'unread') list = list.filter((t) => t.unreadCount > 0);
    else if (folder === 'read') list = list.filter((t) => t.unreadCount === 0);
    else if (folder === 'starred') list = list.filter((t) => starred.has(t.threadId));
    return [...list].sort((a, b) => {
      const d = new Date(b.lastAt).getTime() - new Date(a.lastAt).getTime();
      return sort === 'newest' ? d : -d;
    });
  }, [scoped, folder, starred, sort]);

  const totalPages = Math.max(1, Math.ceil(visibleThreads.length / PAGE_SIZE));
  const pageSafe = Math.min(page, totalPages);
  const pageItems = visibleThreads.slice((pageSafe - 1) * PAGE_SIZE, pageSafe * PAGE_SIZE);

  const activeMailbox = thread ? mailboxById.get(thread.senderAccountId) : undefined;
  const mailboxLabel = mailboxFilter === 'all' ? 'All inboxes' : (mailboxById.get(mailboxFilter)?.name ?? 'Mailbox');

  const allPageSelected = pageItems.length > 0 && pageItems.every((t) => selectedThreadIds.has(t.threadId));
  const toggleSelectAll = () => {
    setSelectedThreadIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) pageItems.forEach((t) => next.delete(t.threadId));
      else pageItems.forEach((t) => next.add(t.threadId));
      return next;
    });
  };
  const toggleSelectOne = (threadId: string) => {
    setSelectedThreadIds((prev) => {
      const next = new Set(prev);
      if (next.has(threadId)) next.delete(threadId);
      else next.add(threadId);
      return next;
    });
  };
  const bulkStar = (star: boolean) => {
    setStarred((prev) => {
      const next = new Set(prev);
      selectedThreadIds.forEach((id) => (star ? next.add(id) : next.delete(id)));
      persistStars(next);
      return next;
    });
    setSelectedThreadIds(new Set());
  };

  const FOLDERS: { key: Folder; label: string; icon: LucideIcon; count: number }[] = [
    { key: 'inbox', label: 'Inbox', icon: Inbox, count: counts.inbox },
    { key: 'unread', label: 'Unread', icon: MailOpen, count: counts.unread },
    { key: 'read', label: 'Read', icon: Mail, count: counts.read },
    { key: 'starred', label: 'Starred', icon: Star, count: counts.starred },
  ];

  return (
    <section className="flex h-full flex-col gap-4">
      {/* Top bar: title + mailbox dropdown + sync */}
      <header className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <h2 className="flex items-center gap-2 text-xl font-semibold text-gray-900">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/10 text-sky-600">
              <Mail className="h-4 w-4" />
            </span>
            Mail
          </h2>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50">
                {mailboxLabel}
                <ChevronDown className="h-4 w-4 text-gray-400" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64">
              <DropdownMenuLabel>Mailboxes</DropdownMenuLabel>
              <DropdownMenuItem onClick={() => setMailboxFilter('all')}>
                <Inbox className="mr-2 h-4 w-4" />
                All inboxes
              </DropdownMenuItem>
              {mailboxes.length > 0 && <DropdownMenuSeparator />}
              {mailboxes.map((m) => (
                <DropdownMenuItem key={m.id} onClick={() => setMailboxFilter(m.id)}>
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-sm">{m.name}</span>
                    <span className="truncate text-xs text-gray-500">{m.email}</span>
                  </span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <Button onClick={handleSync} disabled={isSyncing}>
          {isSyncing ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Send className="mr-2 h-4 w-4" />
          )}
          Sync
        </Button>
      </header>

      {/* Email client */}
      <div className="flex min-h-0 flex-1 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        {/* Rail */}
        <aside className="hidden w-52 shrink-0 flex-col border-r border-gray-200 bg-gray-50/70 lg:flex">
          <div className="p-3">
            <button
              onClick={() => setComposeOpen(true)}
              disabled={mailboxes.length === 0}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-sky-600 px-3 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-sky-700 disabled:opacity-50"
            >
              <PenSquare className="h-4 w-4" />
              New message
            </button>
          </div>
          <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 pb-3">
            {FOLDERS.map((f) => {
              const Icon = f.icon;
              const active = folder === f.key;
              return (
                <button
                  key={f.key}
                  onClick={() => setFolder(f.key)}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors ${
                    active ? 'bg-sky-500/10 font-semibold text-sky-700' : 'font-medium text-gray-700 hover:bg-gray-100'
                  }`}
                >
                  <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-sky-600' : 'text-gray-400'}`} />
                  <span className="flex-1">{f.label}</span>
                  {f.count > 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${
                        f.key === 'unread' ? 'bg-sky-500 text-white' : 'bg-gray-200 text-gray-600'
                      }`}
                    >
                      {f.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
          <div className="border-t border-gray-200 p-3">
            <p className="text-[11px] text-gray-400">Replies sync automatically every few minutes.</p>
          </div>
        </aside>

        {/* Thread list */}
        <div
          className={`${selectedId ? 'hidden md:flex' : 'flex'} w-full shrink-0 flex-col border-r border-gray-200 md:w-[360px]`}
        >
          {/* Toolbar */}
          <div className="shrink-0 space-y-2.5 border-b border-gray-200 p-3">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search mail…"
                className="w-full rounded-lg border border-gray-200 bg-gray-50 py-2 pl-8 pr-3 text-sm text-gray-900 outline-none placeholder:text-gray-400 focus:border-sky-400 focus:bg-white"
              />
            </div>

            {/* Filter chips */}
            <div className="flex flex-wrap gap-1.5">
              {FOLDERS.map((f) => (
                <button
                  key={f.key}
                  onClick={() => setFolder(f.key)}
                  className={`rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
                    folder === f.key
                      ? 'bg-gray-900 text-white'
                      : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                  }`}
                >
                  {f.key === 'inbox' ? 'All mail' : f.label}
                </button>
              ))}
            </div>

            {/* Count + select-all + sort */}
            <div className="flex items-center justify-between gap-2 text-xs text-gray-500">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={allPageSelected}
                  onChange={toggleSelectAll}
                  className="h-3.5 w-3.5 rounded border-gray-300 accent-sky-600"
                />
                {visibleThreads.length} {visibleThreads.length === 1 ? 'thread' : 'threads'}
              </label>
              <button
                onClick={() => setSort((s) => (s === 'newest' ? 'oldest' : 'newest'))}
                className="rounded-md px-1.5 py-0.5 font-medium text-gray-600 hover:bg-gray-100"
              >
                {sort === 'newest' ? 'Newest first' : 'Oldest first'}
              </button>
            </div>

            {/* Bulk actions */}
            {selectedThreadIds.size > 0 && (
              <div className="flex items-center justify-between rounded-lg bg-sky-50 px-2.5 py-1.5 text-xs">
                <span className="font-medium text-sky-700">{selectedThreadIds.size} selected</span>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => bulkStar(true)}
                    className="rounded-md px-2 py-1 font-medium text-gray-600 hover:bg-white"
                  >
                    Star
                  </button>
                  <button
                    onClick={() => bulkStar(false)}
                    className="rounded-md px-2 py-1 font-medium text-gray-600 hover:bg-white"
                  >
                    Unstar
                  </button>
                  <button
                    onClick={() => setSelectedThreadIds(new Set())}
                    className="rounded-md p-1 text-gray-500 hover:bg-white"
                    aria-label="Clear selection"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Rows */}
          <div className="min-h-0 flex-1 overflow-y-auto">
            {isLoading ? (
              <div className="flex items-center justify-center py-16 text-sm text-gray-400">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading…
              </div>
            ) : pageItems.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-gray-100">
                  <Mail className="h-6 w-6 text-gray-400" />
                </div>
                <p className="text-sm font-medium text-gray-700">Nothing here yet</p>
                <p className="text-xs text-gray-400">
                  {folder === 'unread'
                    ? 'No unread messages — you’re all caught up.'
                    : folder === 'starred'
                      ? 'Star a conversation to find it here fast.'
                      : 'When prospects reply, their messages land here. Hit Sync to check now.'}
                </p>
              </div>
            ) : (
              <ul>
                {pageItems.map((t) => {
                  const unread = t.unreadCount > 0;
                  const tint = avatarTint(t.prospectEmail || t.prospectName);
                  const selected = selectedId === t.threadId;
                  const isStar = starred.has(t.threadId);
                  const isChecked = selectedThreadIds.has(t.threadId);
                  return (
                    <li key={t.threadId} className="relative border-b border-gray-100">
                      {selected && <span className="absolute inset-y-0 left-0 w-0.5 bg-sky-500" />}
                      <div
                        className={`flex items-start gap-2 px-2.5 py-3 transition-colors ${
                          selected ? 'bg-sky-50' : 'hover:bg-gray-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleSelectOne(t.threadId)}
                          onClick={(e) => e.stopPropagation()}
                          className="mt-2 h-3.5 w-3.5 shrink-0 rounded border-gray-300 accent-sky-600"
                        />
                        <button
                          onClick={() => toggleStar(t.threadId)}
                          className="mt-1.5 shrink-0 text-gray-300 hover:text-amber-500"
                          aria-label={isStar ? 'Unstar' : 'Star'}
                        >
                          <Star
                            className="h-4 w-4"
                            style={isStar ? { fill: '#f59e0b', color: '#f59e0b' } : undefined}
                          />
                        </button>
                        <button
                          onClick={() => openThread(t.threadId)}
                          className="flex min-w-0 flex-1 gap-2.5 text-left"
                        >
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
                              <span className="shrink-0 text-[11px] text-gray-400">{timeAgo(t.lastAt)}</span>
                            </span>
                            <span
                              className={`block truncate text-xs ${unread ? 'font-medium text-gray-800' : 'text-gray-600'}`}
                            >
                              {t.subject || '(no subject)'}
                            </span>
                            <span className="mt-0.5 flex items-center gap-1.5">
                              <span className="min-w-0 flex-1 truncate text-xs text-gray-400">{t.snippet}</span>
                              {t.messageCount > 1 && (
                                <span className="shrink-0 rounded bg-gray-100 px-1 text-[10px] font-medium text-gray-500">
                                  {t.messageCount}
                                </span>
                              )}
                              {unread && <span className="h-2 w-2 shrink-0 rounded-full bg-sky-500" />}
                            </span>
                          </span>
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex shrink-0 items-center justify-between border-t border-gray-200 px-3 py-2 text-xs text-gray-500">
              <span>
                Page {pageSafe} / {totalPages}
              </span>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={pageSafe <= 1}
                  className="rounded-md p-1 hover:bg-gray-100 disabled:opacity-40"
                  aria-label="Previous page"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={pageSafe >= totalPages}
                  className="rounded-md p-1 hover:bg-gray-100 disabled:opacity-40"
                  aria-label="Next page"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Reading pane */}
        <main className={`${selectedId ? 'flex' : 'hidden md:flex'} min-w-0 flex-1 flex-col bg-white`}>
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
                  <button
                    onClick={() => toggleStar(thread.threadId)}
                    className="shrink-0 rounded-md p-1 text-gray-300 hover:bg-gray-100 hover:text-amber-500"
                    aria-label="Star conversation"
                  >
                    <Star
                      className="h-5 w-5"
                      style={
                        starred.has(thread.threadId) ? { fill: '#f59e0b', color: '#f59e0b' } : undefined
                      }
                    />
                  </button>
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
                      <span className="ml-1.5 font-normal text-gray-400">&lt;{thread.prospectEmail}&gt;</span>
                    </div>
                    <div className="truncate text-xs text-gray-400">
                      to {activeMailbox?.email ?? 'your inbox'}
                    </div>
                  </div>
                </div>
              </div>

              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-gray-50/60 p-4 sm:p-6">
                {isThreadLoading ? (
                  <div className="flex items-center justify-center py-16 text-sm text-gray-400">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading…
                  </div>
                ) : (
                  thread.messages.map((msg) => {
                    const outgoing = msg.direction === 'outgoing';
                    const who = outgoing ? 'You' : msg.fromName || msg.fromAddress;
                    const tint = avatarTint(outgoing ? 'you-sender' : msg.fromAddress || who);
                    return (
                      <article
                        key={msg.id}
                        className={`rounded-xl border bg-white p-4 shadow-sm ${
                          outgoing ? 'border-sky-100 bg-sky-50/40' : 'border-gray-200'
                        }`}
                      >
                        <div className="mb-2 flex items-center gap-2.5">
                          <span
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold"
                            style={{ backgroundColor: tint.bg, color: tint.fg }}
                          >
                            {outgoing ? 'Y' : initials(msg.fromName, msg.fromAddress)}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-medium text-gray-900">
                              {who}
                              {msg.aiGenerated && (
                                <span className="ml-2 inline-flex items-center gap-1 rounded bg-indigo-500/10 px-1.5 py-0.5 text-[10px] font-medium text-indigo-600">
                                  <Sparkles className="h-2.5 w-2.5" /> AI
                                </span>
                              )}
                            </div>
                            <div className="truncate text-[11px] text-gray-400">
                              {outgoing ? `to ${msg.toAddress}` : msg.fromAddress}
                            </div>
                          </div>
                          <span className="shrink-0 text-[11px] text-gray-400">{fullDate(msg.receivedAt)}</span>
                        </div>
                        <div className="whitespace-pre-wrap break-words text-sm leading-relaxed text-gray-700">
                          {msg.text || msg.snippet}
                        </div>
                      </article>
                    );
                  })
                )}
              </div>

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

      <ComposeDialog
        open={composeOpen}
        onOpenChange={setComposeOpen}
        mailboxes={mailboxes}
        defaultMailboxId={mailboxFilter === 'all' ? undefined : mailboxFilter}
        onSent={loadThreads}
      />
    </section>
  );
}
