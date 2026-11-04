'use client';

import {
  Inbox,
  Loader2,
  Mail,
  RefreshCw,
  Search,
  Send,
  Sparkles,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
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
  type ThreadFilter,
} from '@/lib/api/inbox';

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
  return new Date(iso).toLocaleDateString();
}

function initials(name: string, email: string): string {
  const base = name.trim() || email;
  const parts = base.split(/[\s@.]+/).filter(Boolean);
  return (parts[0]?.[0] ?? '?').toUpperCase() + (parts[1]?.[0]?.toUpperCase() ?? '');
}

export default function InboxPage() {
  const [threads, setThreads] = useState<InboxThreadSummary[]>([]);
  const [filter, setFilter] = useState<ThreadFilter>('all');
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

  // Refs let the background poll read the latest selection/unread baseline
  // without resetting its timer on every click.
  const selectedIdRef = useRef<string | null>(null);
  const prevUnreadRef = useRef(0);
  const pollingRef = useRef(false);

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  const loadThreads = useCallback(async () => {
    setIsLoading(true);
    try {
      const fresh = await listThreads({ filter, search: search.trim() || undefined });
      prevUnreadRef.current = fresh.reduce((acc, t) => acc + t.unreadCount, 0);
      setThreads(fresh);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setIsLoading(false);
    }
  }, [filter, search]);

  useEffect(() => {
    void loadThreads();
  }, [loadThreads]);

  // Automatic refresh. The server captures replies in the background every couple
  // of minutes; this just reflects them. It NEVER touches the composer (`body`)
  // and, when nothing changed in the open thread, returns the same state object so
  // React skips the re-render entirely — so typing is never interrupted or lost.
  useEffect(() => {
    const POLL_MS = 25_000;
    const tick = async () => {
      if (pollingRef.current) return;
      pollingRef.current = true;
      try {
        const fresh = await listThreads({ filter, search: search.trim() || undefined });
        const unread = fresh.reduce((acc, t) => acc + t.unreadCount, 0);
        if (unread > prevUnreadRef.current) {
          toast.message('📨 New reply received');
        }
        prevUnreadRef.current = unread;
        setThreads(fresh);

        const openId = selectedIdRef.current;
        if (openId) {
          const detail = await getThread(openId);
          setThread((prev) => {
            if (!prev || prev.threadId !== detail.threadId) return prev;
            const known = new Set(prev.messages.map((m) => m.id));
            const added = detail.messages.filter((m) => !known.has(m.id));
            if (added.length === 0) return prev; // no change → no re-render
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
  }, [filter, search]);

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
      // Reflect the now-read state in the list without a full refetch.
      setThreads((prev) =>
        prev.map((t) => (t.threadId === threadId ? { ...t, unreadCount: 0 } : t)),
      );
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setIsThreadLoading(false);
    }
  }, []);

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

  return (
    <section className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-semibold text-zinc-100">
            <Inbox className="h-5 w-5 text-sky-400" />
            Reply Inbox
            {unreadTotal > 0 && (
              <Badge variant="outline" className="border-sky-500/40 bg-sky-500/10 text-sky-300">
                {unreadTotal} unread
              </Badge>
            )}
          </h2>
          <p className="text-sm text-zinc-400">
            Prospect replies land here. Read and reply from the portal — with an AI-drafted
            suggestion when you want one — instead of opening your mailbox.
          </p>
        </div>
        <Button onClick={handleSync} disabled={isSyncing}>
          {isSyncing ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="mr-2 h-4 w-4" />
          )}
          Sync replies
        </Button>
      </div>

      <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
        {/* Thread list */}
        <Card className="border-zinc-800 bg-zinc-900/60 text-zinc-100">
          <CardContent className="space-y-3 p-3">
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-zinc-500" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search replies…"
                className="border-zinc-800 bg-zinc-950 pl-8 text-zinc-100"
              />
            </div>
            <div className="flex gap-2">
              {(['all', 'unread'] as ThreadFilter[]).map((f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={`rounded-md border px-3 py-1 text-xs font-medium capitalize transition ${
                    filter === f
                      ? 'border-sky-500/40 bg-sky-500/10 text-sky-300'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:bg-zinc-800'
                  }`}
                >
                  {f === 'all' ? 'All' : 'Unread'}
                </button>
              ))}
            </div>

            <div className="max-h-[60vh] space-y-1 overflow-y-auto">
              {isLoading ? (
                <div className="flex items-center justify-center py-10 text-sm text-zinc-400">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading…
                </div>
              ) : threads.length === 0 ? (
                <div className="flex flex-col items-center gap-2 py-12 text-center text-sm text-zinc-400">
                  <Mail className="h-8 w-8 text-zinc-600" />
                  <p className="font-medium text-zinc-300">No replies yet</p>
                  <p className="text-xs">
                    When prospects reply to your outreach, their messages appear here. Press{' '}
                    <strong>Sync replies</strong> to check now.
                  </p>
                </div>
              ) : (
                threads.map((t) => (
                  <button
                    key={t.threadId}
                    onClick={() => openThread(t.threadId)}
                    className={`w-full rounded-md border p-2.5 text-left transition ${
                      selectedId === t.threadId
                        ? 'border-sky-500/40 bg-sky-500/10'
                        : 'border-transparent hover:bg-zinc-800'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-xs font-semibold text-zinc-200">
                        {initials(t.prospectName, t.prospectEmail)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-medium text-zinc-100">
                            {t.prospectName || t.prospectEmail}
                          </span>
                          <span className="shrink-0 text-[11px] text-zinc-500">
                            {timeAgo(t.lastAt)}
                          </span>
                        </div>
                        <div className="truncate text-xs text-zinc-400">{t.subject || '(no subject)'}</div>
                        <div className="truncate text-xs text-zinc-500">{t.snippet}</div>
                      </div>
                      {t.unreadCount > 0 && (
                        <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-sky-400" />
                      )}
                    </div>
                  </button>
                ))
              )}
            </div>
          </CardContent>
        </Card>

        {/* Thread detail */}
        <Card className="border-zinc-800 bg-zinc-900/60 text-zinc-100">
          <CardContent className="flex h-full min-h-[60vh] flex-col p-0">
            {!thread ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 p-10 text-center text-sm text-zinc-500">
                <Mail className="h-10 w-10 text-zinc-700" />
                Select a conversation to read and reply.
              </div>
            ) : (
              <>
                <div className="border-b border-zinc-800 p-4">
                  <div className="text-sm font-semibold text-zinc-100">
                    {thread.prospectName || thread.prospectEmail}
                  </div>
                  <div className="text-xs text-zinc-500">{thread.prospectEmail}</div>
                  <div className="mt-1 text-sm text-zinc-300">{thread.subject || '(no subject)'}</div>
                </div>

                <div className="flex-1 space-y-3 overflow-y-auto p-4">
                  {isThreadLoading ? (
                    <div className="flex items-center justify-center py-10 text-sm text-zinc-400">
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading…
                    </div>
                  ) : (
                    thread.messages.map((m) => (
                      <div
                        key={m.id}
                        className={`flex ${m.direction === 'outgoing' ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-[80%] rounded-lg border px-3 py-2 text-sm ${
                            m.direction === 'outgoing'
                              ? 'border-sky-500/30 bg-sky-500/10 text-zinc-100'
                              : 'border-zinc-800 bg-zinc-950 text-zinc-200'
                          }`}
                        >
                          <div className="mb-1 flex items-center gap-2 text-[11px] text-zinc-500">
                            <span>{m.direction === 'outgoing' ? 'You' : m.fromName || m.fromAddress}</span>
                            <span>·</span>
                            <span>{timeAgo(m.receivedAt)}</span>
                            {m.aiGenerated && (
                              <Badge
                                variant="outline"
                                className="h-4 border-indigo-500/40 bg-indigo-500/10 px-1 text-[9px] text-indigo-300"
                              >
                                AI
                              </Badge>
                            )}
                          </div>
                          <div className="whitespace-pre-wrap break-words">{m.text || m.snippet}</div>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="space-y-2 border-t border-zinc-800 p-3">
                  <textarea
                    value={body}
                    onChange={(e) => {
                      setBody(e.target.value);
                      setUsedAi(false);
                    }}
                    placeholder="Write your reply…"
                    rows={4}
                    className="w-full resize-none rounded-md border border-zinc-800 bg-zinc-950 p-2.5 text-sm text-zinc-100 outline-none focus:border-sky-500/40"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <Button
                      variant="outline"
                      className="border-zinc-800 bg-zinc-900 text-zinc-200 hover:bg-zinc-800"
                      onClick={handleSuggest}
                      disabled={!aiEnabled || isSuggesting}
                      title={aiEnabled ? 'Draft a reply with AI' : 'AI is not configured'}
                    >
                      {isSuggesting ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <Sparkles className="mr-2 h-4 w-4 text-indigo-400" />
                      )}
                      AI Suggest
                    </Button>
                    <Button onClick={handleSend} disabled={isSending || !body.trim()}>
                      {isSending ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <Send className="mr-2 h-4 w-4" />
                      )}
                      Send reply
                    </Button>
                  </div>
                  {!aiEnabled && (
                    <p className="text-[11px] text-zinc-500">
                      AI suggestions are off. Add an <code>AI_API_KEY</code> on the server to enable them.
                    </p>
                  )}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </section>
  );
}
