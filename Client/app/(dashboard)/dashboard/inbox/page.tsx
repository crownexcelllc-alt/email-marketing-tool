'use client';

import {
  AlertOctagon,
  Archive,
  ArrowDownUp,
  Calendar,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eraser,
  FileText,
  Filter,
  FolderClosed,
  Forward,
  Inbox,
  Loader2,
  Mail,
  MailPlus,
  Plus,
  Reply,
  ReplyAll,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Star,
  Trash2,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { canEditFeature } from '@/lib/constants/permissions';
import { useAuthStore } from '@/lib/stores/auth-store';
import { ComposeDialog, type ComposeFields } from '@/components/inbox/compose-dialog';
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
  cancelScheduled,
  getAiStatus,
  getThread,
  listScheduled,
  listSent,
  listThreads,
  sendReply,
  suggestReply,
  syncInbox,
  type InboxScheduledItem,
  type InboxSentItem,
  type InboxThreadDetail,
  type InboxThreadSummary,
} from '@/lib/api/inbox';
import { getSenderAccounts } from '@/lib/api/sender-accounts';
import type { EmailSenderAccount } from '@/lib/types/sender-account';

type MailView = 'inbox' | 'drafts' | 'scheduled' | 'sent' | 'spam' | 'trash' | 'folder' | 'calendar';
type InboxFilter = 'all' | 'unread' | 'read' | 'starred';

interface MailDraft extends ComposeFields {
  id: string;
  savedAt: string;
}

interface MailFolder {
  id: string;
  name: string;
}

const PAGE_SIZE = 12;
const STAR_KEY = 'inbox:starred';
const TRASH_KEY = 'inbox:trashed';
const DELETED_KEY = 'inbox:deleted';
const DRAFTS_KEY = 'inbox:drafts';
const FOLDERS_KEY = 'inbox:folders';
const ASSIGN_KEY = 'inbox:folderAssign';

function toPreviewDocument(html: string): string {
  if (/<html[\s>]/i.test(html)) {
    return html;
  }

  return `<!doctype html><html><head><meta charset="utf-8" /><style>body{margin:0;padding:0;}</style></head><body>${html}</body></html>`;
}

function uid(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  }
}

function errorMessage(error: unknown): string {
  if (error instanceof HttpClientError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Something went wrong. Please try again.';
}

function readSet(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key);
    return raw ? new Set(JSON.parse(raw) as string[]) : new Set();
  } catch {
    return new Set();
  }
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage unavailable — state stays in memory for the session
  }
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

const SOON: Record<string, { icon: LucideIcon; title: string; blurb: string }> = {
  spam: {
    icon: AlertOctagon,
    title: 'Spam folder is coming soon',
    blurb: 'We only sync your Inbox over IMAP today. Pulling the mailbox’s Spam folder is a quick server add — tell me when you want it.',
  },
  calendar: {
    icon: Calendar,
    title: 'Calendar is coming soon',
    blurb: 'A built-in calendar needs its own backend. For now, keep using your existing calendar — this spot is reserved for it.',
  },
};

export default function InboxPage() {
  const router = useRouter();
  const currentUser = useAuthStore((state) => state.user);
  const canEditInbox = canEditFeature(currentUser, 'inbox');

  // Data
  const [threads, setThreads] = useState<InboxThreadSummary[]>([]);
  const [mailboxes, setMailboxes] = useState<EmailSenderAccount[]>([]);
  const [sent, setSent] = useState<InboxSentItem[]>([]);
  const [sentLoading, setSentLoading] = useState(false);
  const [scheduled, setScheduled] = useState<InboxScheduledItem[]>([]);
  const [scheduledLoading, setScheduledLoading] = useState(false);

  // Navigation
  const [view, setView] = useState<MailView>('inbox');
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);
  const [mailboxFilter, setMailboxFilter] = useState<string>('all');
  const [filter, setFilter] = useState<InboxFilter>('all');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<'newest' | 'oldest'>('newest');
  const [page, setPage] = useState(1);

  // Loading
  const [isLoading, setIsLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);

  // Thread detail
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [thread, setThread] = useState<InboxThreadDetail | null>(null);
  const [isThreadLoading, setIsThreadLoading] = useState(false);

  // Reply composer
  const [body, setBody] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isSuggesting, setIsSuggesting] = useState(false);
  const [usedAi, setUsedAi] = useState(false);
  const [aiEnabled, setAiEnabled] = useState(false);

  // Local (browser-backed) features
  const [starred, setStarred] = useState<Set<string>>(new Set());
  const [trashed, setTrashed] = useState<Set<string>>(new Set());
  const [deleted, setDeleted] = useState<Set<string>>(new Set());
  const [drafts, setDrafts] = useState<MailDraft[]>([]);
  const [folders, setFolders] = useState<MailFolder[]>([]);
  const [assign, setAssign] = useState<Record<string, string>>({});

  // Selection + compose
  const [selectedThreadIds, setSelectedThreadIds] = useState<Set<string>>(new Set());
  const [composeOpen, setComposeOpen] = useState(false);
  const [editingDraft, setEditingDraft] = useState<MailDraft | null>(null);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');

  const selectedIdRef = useRef<string | null>(null);
  const prevUnreadRef = useRef(0);
  const pollingRef = useRef(false);

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  // Load browser-local state once.
  useEffect(() => {
    setStarred(readSet(STAR_KEY));
    setTrashed(readSet(TRASH_KEY));
    setDeleted(readSet(DELETED_KEY));
    setDrafts(readJson<MailDraft[]>(DRAFTS_KEY, []));
    setFolders(readJson<MailFolder[]>(FOLDERS_KEY, []));
    setAssign(readJson<Record<string, string>>(ASSIGN_KEY, {}));
  }, []);

  const loadThreads = useCallback(async () => {
    setIsLoading(true);
    try {
      const fresh = await listThreads({ filter: 'all' });
      prevUnreadRef.current = fresh.reduce((acc, t) => acc + t.unreadCount, 0);
      setThreads(fresh);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setIsLoading(false);
    }
  }, []);

  const loadSent = useCallback(async () => {
    setSentLoading(true);
    try {
      setSent(await listSent(100));
    } catch {
      // Sent is best-effort; leave the list as-is on error.
    } finally {
      setSentLoading(false);
    }
  }, []);

  const loadScheduled = useCallback(async () => {
    setScheduledLoading(true);
    try {
      setScheduled(await listScheduled());
    } catch {
      // Scheduled list is best-effort; keep the current list on error.
    } finally {
      setScheduledLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadThreads();
    void loadSent();
    void loadScheduled();
  }, [loadThreads, loadSent, loadScheduled]);

  useEffect(() => {
    getSenderAccounts('email')
      .then((accts) => setMailboxes(accts.filter((a): a is EmailSenderAccount => a.type === 'email')))
      .catch(() => setMailboxes([]));
  }, []);

  useEffect(() => {
    getAiStatus()
      .then((s) => setAiEnabled(s.enabled))
      .catch(() => setAiEnabled(false));
  }, []);

  // Reset pagination whenever the view changes.
  useEffect(() => {
    setPage(1);
  }, [view, activeFolderId, filter, mailboxFilter, search, sort]);

  // Background refresh — keeps the inbox fresh without disturbing the composer.
  useEffect(() => {
    const POLL_MS = 25_000;
    const tick = async () => {
      if (pollingRef.current || document.hidden) return;
      pollingRef.current = true;
      try {
        const fresh = await listThreads({ filter: 'all' });
        const unread = fresh.reduce((acc, t) => acc + t.unreadCount, 0);
        if (unread > prevUnreadRef.current) toast.message('New reply received');
        prevUnreadRef.current = unread;
        setThreads(fresh);
        setScheduled(await listScheduled());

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
  }, []);

  // --- Persist helpers ---
  const persistStars = (next: Set<string>) => writeJson(STAR_KEY, [...next]);
  const persistTrashed = (next: Set<string>) => writeJson(TRASH_KEY, [...next]);
  const persistDeleted = (next: Set<string>) => writeJson(DELETED_KEY, [...next]);
  const persistDrafts = (next: MailDraft[]) => writeJson(DRAFTS_KEY, next);
  const persistFolders = (next: MailFolder[]) => writeJson(FOLDERS_KEY, next);
  const persistAssign = (next: Record<string, string>) => writeJson(ASSIGN_KEY, next);

  const openThread = useCallback(async (threadId: string) => {
    setSelectedId(threadId);
    setIsThreadLoading(true);
    setBody('');
    setUsedAi(false);
    try {
      const detail = await getThread(threadId);
      setThread(detail);
      setThreads((prev) => prev.map((t) => (t.threadId === threadId ? { ...t, unreadCount: 0 } : t)));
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
    if (!canEditInbox) return;
    setStarred((prev) => {
      const next = new Set(prev);
      if (next.has(threadId)) next.delete(threadId);
      else next.add(threadId);
      persistStars(next);
      return next;
    });
  };

  const moveToTrash = (threadId: string) => {
    if (!canEditInbox) return;
    setTrashed((prev) => {
      const next = new Set(prev).add(threadId);
      persistTrashed(next);
      return next;
    });
    if (selectedId === threadId) closeThread();
    toast.success('Moved to Trash.');
  };

  const restoreFromTrash = (threadId: string) => {
    setTrashed((prev) => {
      const next = new Set(prev);
      next.delete(threadId);
      persistTrashed(next);
      return next;
    });
    toast.success('Restored to Inbox.');
  };

  const deleteForever = (threadId: string) => {
    if (!canEditInbox) return;
    setTrashed((prev) => {
      const next = new Set(prev);
      next.delete(threadId);
      persistTrashed(next);
      return next;
    });
    setDeleted((prev) => {
      const next = new Set(prev).add(threadId);
      persistDeleted(next);
      return next;
    });
    if (selectedId === threadId) closeThread();
    toast.success('Deleted.');
  };

  const assignToFolder = (threadId: string, folderId: string | null) => {
    setAssign((prev) => {
      const next = { ...prev };
      if (folderId) next[threadId] = folderId;
      else delete next[threadId];
      persistAssign(next);
      return next;
    });
  };

  const createFolder = () => {
    if (!canEditInbox) return;
    const name = newFolderName.trim();
    if (!name) return;
    const folder: MailFolder = { id: uid(), name };
    setFolders((prev) => {
      const next = [...prev, folder];
      persistFolders(next);
      return next;
    });
    setNewFolderName('');
    setCreatingFolder(false);
    toast.success(`Folder “${name}” created.`);
  };

  const deleteFolder = (folderId: string) => {
    if (!canEditInbox) return;
    setFolders((prev) => {
      const next = prev.filter((f) => f.id !== folderId);
      persistFolders(next);
      return next;
    });
    setAssign((prev) => {
      const next: Record<string, string> = {};
      for (const [tid, fid] of Object.entries(prev)) if (fid !== folderId) next[tid] = fid;
      persistAssign(next);
      return next;
    });
    if (activeFolderId === folderId) {
      setActiveFolderId(null);
      setView('inbox');
    }
  };

  const handleSync = async () => {
    if (!canEditInbox) return;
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
    if (!canEditInbox) return;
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
    if (!canEditInbox) return;
    if (!thread || !body.trim()) return;
    setIsSending(true);
    try {
      const message = await sendReply({ threadId: thread.threadId, body: body.trim(), aiGenerated: usedAi });
      setThread((prev) => (prev ? { ...prev, messages: [...prev.messages, message] } : prev));
      setBody('');
      setUsedAi(false);
      toast.success('Reply sent.');
      await Promise.all([loadThreads(), loadSent()]);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setIsSending(false);
    }
  };

  // --- Compose / drafts ---
  const openCompose = (draft?: MailDraft) => {
    setEditingDraft(draft ?? null);
    setComposeOpen(true);
  };

  const handleComposeSent = () => {
    if (editingDraft) {
      setDrafts((prev) => {
        const next = prev.filter((d) => d.id !== editingDraft.id);
        persistDrafts(next);
        return next;
      });
    }
    setEditingDraft(null);
    void loadThreads();
    void loadSent();
    void loadScheduled();
  };

  const handleSaveDraft = (fields: ComposeFields) => {
    setDrafts((prev) => {
      const savedAt = new Date().toISOString();
      const next = editingDraft
        ? prev.map((d) => (d.id === editingDraft.id ? { ...d, ...fields, savedAt } : d))
        : [{ id: uid(), savedAt, ...fields }, ...prev];
      persistDrafts(next);
      return next;
    });
    setEditingDraft(null);
  };

  const deleteDraft = (id: string) => {
    if (!canEditInbox) return;
    setDrafts((prev) => {
      const next = prev.filter((d) => d.id !== id);
      persistDrafts(next);
      return next;
    });
  };

  const handleCancelScheduled = async (id: string) => {
    if (!canEditInbox) return;
    try {
      await cancelScheduled(id);
      setScheduled((prev) => prev.filter((s) => s.id !== id));
      toast.success('Scheduled message cancelled.');
    } catch (error) {
      toast.error(error instanceof HttpClientError ? error.message : 'Could not cancel the scheduled message.');
    }
  };

  // --- Derived data ---
  const mailboxById = useMemo(() => {
    const map = new Map<string, EmailSenderAccount>();
    for (const m of mailboxes) map.set(m.id, m);
    return map;
  }, [mailboxes]);

  const q = search.trim().toLowerCase();

  // Live (not deleted) threads, scoped to the chosen mailbox.
  const liveThreads = useMemo(
    () =>
      threads.filter(
        (t) =>
          !deleted.has(t.threadId) &&
          (mailboxFilter === 'all' || t.senderAccountId === mailboxFilter),
      ),
    [threads, deleted, mailboxFilter],
  );

  const inboxThreads = useMemo(
    () => liveThreads.filter((t) => !trashed.has(t.threadId)),
    [liveThreads, trashed],
  );

  const counts = useMemo(
    () => ({
      inboxUnread: inboxThreads.reduce((acc, t) => acc + (t.unreadCount > 0 ? 1 : 0), 0),
      inboxTotal: inboxThreads.length,
      drafts: drafts.length,
      sent: sent.length,
      scheduled: scheduled.length,
      trash: [...trashed].filter((id) => !deleted.has(id)).length,
    }),
    [inboxThreads, drafts, sent, scheduled, trashed, deleted],
  );

  const folderCount = useCallback(
    (folderId: string) =>
      inboxThreads.filter((t) => assign[t.threadId] === folderId).length,
    [inboxThreads, assign],
  );

  // The thread list for inbox / folder / trash views.
  const threadList = useMemo(() => {
    let list: InboxThreadSummary[];
    if (view === 'trash') {
      list = liveThreads.filter((t) => trashed.has(t.threadId));
    } else if (view === 'folder') {
      list = inboxThreads.filter((t) => assign[t.threadId] === activeFolderId);
    } else {
      list = inboxThreads;
    }
    if (view === 'inbox' || view === 'folder') {
      if (filter === 'unread') list = list.filter((t) => t.unreadCount > 0);
      else if (filter === 'read') list = list.filter((t) => t.unreadCount === 0);
      else if (filter === 'starred') list = list.filter((t) => starred.has(t.threadId));
    }
    if (q) {
      list = list.filter(
        (t) =>
          t.prospectName.toLowerCase().includes(q) ||
          t.prospectEmail.toLowerCase().includes(q) ||
          t.subject.toLowerCase().includes(q) ||
          t.snippet.toLowerCase().includes(q),
      );
    }
    return [...list].sort((a, b) => {
      const d = new Date(b.lastAt).getTime() - new Date(a.lastAt).getTime();
      return sort === 'newest' ? d : -d;
    });
  }, [view, liveThreads, inboxThreads, trashed, assign, activeFolderId, filter, starred, q, sort]);

  const sentList = useMemo(() => {
    let list = sent.filter((s) => mailboxFilter === 'all' || s.senderAccountId === mailboxFilter);
    if (q) {
      list = list.filter(
        (s) =>
          s.toAddress.toLowerCase().includes(q) ||
          s.toName.toLowerCase().includes(q) ||
          s.subject.toLowerCase().includes(q) ||
          s.snippet.toLowerCase().includes(q),
      );
    }
    return [...list].sort((a, b) => {
      const d = new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime();
      return sort === 'newest' ? d : -d;
    });
  }, [sent, mailboxFilter, q, sort]);

  const draftList = useMemo(() => {
    let list = drafts.filter((d) => mailboxFilter === 'all' || d.senderAccountId === mailboxFilter);
    if (q) {
      list = list.filter(
        (d) =>
          d.to.toLowerCase().includes(q) ||
          d.subject.toLowerCase().includes(q) ||
          d.body.toLowerCase().includes(q),
      );
    }
    return [...list].sort((a, b) => {
      const d = new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime();
      return sort === 'newest' ? d : -d;
    });
  }, [drafts, mailboxFilter, q, sort]);

  const scheduledList = useMemo(() => {
    let list = scheduled.filter((s) => mailboxFilter === 'all' || s.senderAccountId === mailboxFilter);
    if (q) {
      list = list.filter(
        (s) =>
          s.toAddress.toLowerCase().includes(q) ||
          s.subject.toLowerCase().includes(q) ||
          s.snippet.toLowerCase().includes(q),
      );
    }
    return [...list].sort((a, b) => {
      const d = new Date(b.scheduledFor).getTime() - new Date(a.scheduledFor).getTime();
      return sort === 'newest' ? -d : d;
    });
  }, [scheduled, mailboxFilter, q, sort]);

  const activeLength =
    view === 'sent' ? sentList.length : view === 'drafts' ? draftList.length : threadList.length;
  const totalPages = Math.max(1, Math.ceil(activeLength / PAGE_SIZE));
  const pageSafe = Math.min(page, totalPages);
  const sliceStart = (pageSafe - 1) * PAGE_SIZE;
  const threadPage = threadList.slice(sliceStart, sliceStart + PAGE_SIZE);
  const sentPage = sentList.slice(sliceStart, sliceStart + PAGE_SIZE);
  const draftPage = draftList.slice(sliceStart, sliceStart + PAGE_SIZE);

  const activeMailbox = thread ? mailboxById.get(thread.senderAccountId) : undefined;
  const mailboxLabel =
    mailboxFilter === 'all' ? 'All inboxes' : (mailboxById.get(mailboxFilter)?.name ?? 'Mailbox');
  const isThreadView = view === 'inbox' || view === 'folder' || view === 'trash';
  const showChips = view === 'inbox' || view === 'folder';
  const isSoon = view === 'spam' || view === 'calendar';
  const threadInTrash = thread ? trashed.has(thread.threadId) : false;

  // Bulk selection (thread views only).
  const allPageSelected = threadPage.length > 0 && threadPage.every((t) => selectedThreadIds.has(t.threadId));
  const toggleSelectAll = () => {
    setSelectedThreadIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) threadPage.forEach((t) => next.delete(t.threadId));
      else threadPage.forEach((t) => next.add(t.threadId));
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
    if (!canEditInbox) return;
    setStarred((prev) => {
      const next = new Set(prev);
      selectedThreadIds.forEach((id) => (star ? next.add(id) : next.delete(id)));
      persistStars(next);
      return next;
    });
    setSelectedThreadIds(new Set());
  };
  const bulkTrash = () => {
    if (!canEditInbox) return;
    setTrashed((prev) => {
      const next = new Set(prev);
      selectedThreadIds.forEach((id) => next.add(id));
      persistTrashed(next);
      return next;
    });
    setSelectedThreadIds(new Set());
    toast.success('Moved to Trash.');
  };

  const selectView = (next: MailView, folderId?: string) => {
    setView(next);
    setActiveFolderId(next === 'folder' ? (folderId ?? null) : null);
    setSelectedThreadIds(new Set());
    if (!(next === 'inbox' || next === 'folder' || next === 'trash' || next === 'sent')) {
      closeThread();
    }
  };

  const CHIPS: { key: InboxFilter; label: string }[] = [
    { key: 'all', label: 'All mail' },
    { key: 'unread', label: 'Unread' },
    { key: 'read', label: 'Read' },
    { key: 'starred', label: 'Starred' },
  ];

  const RAIL: { key: MailView; label: string; icon: LucideIcon; count?: number; soon?: boolean }[] = [
    { key: 'inbox', label: 'Inbox', icon: Inbox, count: counts.inboxTotal },
    { key: 'drafts', label: 'Drafts', icon: FileText, count: counts.drafts },
    { key: 'sent', label: 'Sent', icon: Send, count: counts.sent },
    { key: 'trash', label: 'Trash', icon: Trash2, count: counts.trash },
  ];


  const [ribbonTab, setRibbonTab] = useState<'home'>('home');
  const replyRef = useRef<HTMLTextAreaElement | null>(null);

  const focusReply = () => {
    replyRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    replyRef.current?.focus();
  };

  const archiveThread = (threadId: string) => {
    if (!canEditInbox) return;
    assignToFolder(threadId, ARCHIVE_ID);
    if (selectedId === threadId) closeThread();
    toast.success('Archived.');
  };

  const selectedThreadIdsAll = [...selectedThreadIds];
  const archiveAction = () => {
    if (!canEditInbox) return;
    if (selectedThreadIdsAll.length > 0) {
      setAssign((prev) => {
        const next = { ...prev };
        selectedThreadIdsAll.forEach((id) => (next[id] = ARCHIVE_ID));
        persistAssign(next);
        return next;
      });
      setSelectedThreadIds(new Set());
      toast.success('Archived.');
      return;
    }
    if (thread) archiveThread(thread.threadId);
    else toast.message('Open a conversation or select messages to archive.');
  };
  const deleteAction = () => {
    if (!canEditInbox) return;
    if (selectedThreadIdsAll.length > 0) bulkTrash();
    else if (thread) moveToTrash(thread.threadId);
    else toast.message('Open a conversation or select messages to delete.');
  };

  const NEW_MAIL_ITEMS = [
    { label: 'Mail', icon: Mail, run: () => openCompose() },
    { label: 'Event', icon: Calendar, run: () => selectView('calendar') },
    { label: 'Group', icon: Users, run: () => router.push('/dashboard/contacts') },
  ];

  const homeActions: RibbonDef[] = [
    { icon: Trash2, label: 'Delete', onClick: deleteAction, disabled: !canEditInbox },
    { icon: Archive, label: 'Archive', tone: 'success', onClick: archiveAction, disabled: !canEditInbox },
    { icon: ShieldAlert, label: 'Report', tone: 'danger', onClick: () => toast.success('Reported as suspicious.') },
    { icon: Eraser, label: 'Sweep', onClick: () => toast.message('Sweep needs server-side rules.') },
    { icon: Reply, label: 'Reply', tone: 'purple', onClick: focusReply, disabled: !thread },
    { icon: ReplyAll, label: 'Reply All', tone: 'purple', onClick: focusReply, disabled: !thread },
    { icon: Forward, label: 'Forward', tone: 'primary', onClick: focusReply, disabled: !thread },
  ];
  const ribbonActions = homeActions;

  const FAVORITES: {
    label: string;
    icon: LucideIcon;
    count?: number;
    soon?: boolean;
    active: boolean;
    run: () => void;
  }[] = [
    { label: 'Starred', icon: Star, count: starred.size, active: view === 'inbox' && filter === 'starred', run: () => { setFilter('starred'); selectView('inbox'); } },
    { label: 'Unread', icon: Mail, count: counts.inboxUnread, active: view === 'inbox' && filter === 'unread', run: () => { setFilter('unread'); selectView('inbox'); } },
    { label: 'Inbox', icon: Inbox, count: counts.inboxTotal, active: view === 'inbox' && filter === 'all', run: () => { setFilter('all'); selectView('inbox'); } },
    { label: 'Drafts', icon: FileText, count: counts.drafts, active: view === 'drafts', run: () => selectView('drafts') },
    { label: 'Sent', icon: Send, count: counts.sent, active: view === 'sent', run: () => selectView('sent') },
    { label: 'Scheduled', icon: Clock, count: counts.scheduled, active: view === 'scheduled', run: () => selectView('scheduled') },
  ];

  return (
    <section className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-gray-50">
      {/* Ribbon */}
      <header className="flex shrink-0 flex-col bg-white">
        <div className="flex h-11 items-center gap-1 px-3">
          <h2 className="mr-2 flex items-center gap-1.5 text-base font-semibold text-gray-900">
            <Mail className="h-4 w-4 text-sky-500" />
            Mail
          </h2>
          {RIBBON_TABS.map((tab) => (
            <button
              key={tab.key}
              onClick={() => setRibbonTab(tab.key)}
              className={`relative h-11 px-3 text-sm transition-colors ${
                ribbonTab === tab.key ? 'font-semibold text-gray-900' : 'font-medium text-gray-500 hover:text-gray-800'
              }`}
            >
              {tab.label}
              {ribbonTab === tab.key && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-sky-500" />}
            </button>
          ))}

          <div className="ml-auto flex items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50">
                  {mailboxLabel}
                  <ChevronDown className="h-4 w-4 text-gray-400" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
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
        </div>

        <div className="flex items-center gap-1 overflow-x-auto border-b border-gray-200 px-3 py-2 shadow-sm">
          <div className="flex shrink-0 items-center">
            <button
              onClick={() => openCompose()}
              disabled={!canEditInbox || mailboxes.length === 0}
              className="inline-flex h-9 items-center gap-2 rounded-l-lg bg-sky-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-sky-700 disabled:opacity-50"
            >
              <MailPlus className="h-4 w-4" />
              New mail
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  disabled={!canEditInbox || mailboxes.length === 0}
                  className="inline-flex h-9 items-center rounded-r-lg border-l border-sky-500/40 bg-sky-600 px-2 text-white transition-colors hover:bg-sky-700 disabled:opacity-50"
                  aria-label="More new items"
                >
                  <ChevronDown className="h-4 w-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-40">
                {NEW_MAIL_ITEMS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <DropdownMenuItem key={item.label} onClick={item.run}>
                      <Icon className="mr-2 h-4 w-4 text-gray-500" />
                      {item.label}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          <span className="mx-2 h-10 w-px shrink-0 bg-gray-200" />

          <div className="flex items-center gap-0.5">
            {ribbonActions.map((action) => (
              <RibbonButton key={action.label} {...action} />
            ))}
          </div>
        </div>
      </header>

      {/* Email client */}
      <div className="flex min-h-0 w-full flex-1 gap-3 overflow-hidden p-3">
        {/* Sidebar */}
        <aside className="hidden w-[216px] shrink-0 flex-col gap-3 overflow-y-auto lg:flex">
            <div className="rounded-xl border border-gray-200 bg-white p-2 shadow-sm">
              <SidebarGroup caption="Favorites">
                {FAVORITES.map((item) => (
                  <SidebarButton key={item.label} {...item} />
                ))}
              </SidebarGroup>

              <div className="my-2 border-t border-gray-100" />

              <SidebarGroup caption={mailboxLabel}>
                {RAIL.map((item) => (
                  <SidebarButton
                    key={item.key}
                    label={item.label}
                    icon={item.icon}
                    count={item.count}
                    soon={item.soon}
                    active={view === item.key}
                    run={() => selectView(item.key)}
                    trailing={
                      item.key === 'inbox' ? (
                        <span
                          role="button"
                          tabIndex={0}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleSync();
                          }}
                          className="rounded p-0.5 text-gray-400 hover:text-sky-600"
                          aria-label="Sync inbox"
                        >
                          <RotateCcw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                        </span>
                      ) : undefined
                    }
                  />
                ))}

                <SidebarButton
                  label="Archive"
                  icon={Archive}
                  count={folderCount(ARCHIVE_ID)}
                  active={view === 'folder' && activeFolderId === ARCHIVE_ID}
                  run={() => selectView('folder', ARCHIVE_ID)}
                />

                {folders.map((f) => (
                  <SidebarButton
                    key={f.id}
                    label={f.name}
                    icon={FolderClosed}
                    count={folderCount(f.id)}
                    active={view === 'folder' && activeFolderId === f.id}
                    run={() => selectView('folder', f.id)}
                    onDelete={canEditInbox ? () => deleteFolder(f.id) : undefined}
                  />
                ))}

                {canEditInbox && (
                  <div className="mt-1 px-1">
                    {creatingFolder ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          createFolder();
                        }}
                        className="flex items-center gap-1"
                      >
                        <input
                          autoFocus
                          value={newFolderName}
                          onChange={(e) => setNewFolderName(e.target.value)}
                          onBlur={() => {
                            if (!newFolderName.trim()) setCreatingFolder(false);
                          }}
                          placeholder="Folder name"
                          className="min-w-0 flex-1 rounded-md border border-gray-200 bg-gray-50 px-2 py-1 text-xs text-gray-900 outline-none focus:border-sky-400 focus:bg-white"
                        />
                        <button type="submit" className="rounded-md p-1 text-sky-600 hover:bg-sky-50" aria-label="Create folder">
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </form>
                    ) : (
                      <button
                        onClick={() => setCreatingFolder(true)}
                        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-medium text-gray-500 hover:bg-gray-100"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        New folder
                      </button>
                    )}
                  </div>
                )}
              </SidebarGroup>
            </div>

            <div className="rounded-xl border border-gray-200 bg-white p-2 shadow-sm">
              <SidebarGroup caption="Apps">
                <SidebarButton
                  label="Contacts"
                  icon={Users}
                  active={false}
                  run={() => router.push('/dashboard/contacts')}
                />
                <SidebarButton
                  label="Calendar"
                  icon={Calendar}
                  active={view === 'calendar'}
                  soon
                  run={() => selectView('calendar')}
                />
              </SidebarGroup>
            </div>

            <p className="px-1 text-[11px] text-gray-400">Replies sync automatically every few minutes.</p>
        </aside>

        {/* Coming-soon views take over the whole content area */}
        {isSoon ? (
          <ComingSoon kind={view} />
        ) : view === 'scheduled' ? (
          <div className="flex min-w-0 flex-1 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
            <ScheduledView
              items={scheduledList}
              loading={scheduledLoading}
              mailboxName={(id) => mailboxById.get(id)?.email ?? 'inbox'}
              canEdit={canEditInbox}
              onCancel={(id) => void handleCancelScheduled(id)}
            />
          </div>
        ) : view === 'drafts' ? (
          <div className="flex min-w-0 flex-1 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
            <DraftsView
              drafts={draftPage}
              total={draftList.length}
              search={search}
              onSearch={setSearch}
              onOpen={(d) => {
                if (canEditInbox) openCompose(d);
              }}
              onDelete={deleteDraft}
              mailboxName={(id) => mailboxById.get(id)?.email ?? 'inbox'}
              page={pageSafe}
              totalPages={totalPages}
              onPage={setPage}
            />
          </div>
        ) : (
          <>
            {/* Mail list */}
            <div
              className={`${selectedId && isThreadView ? 'hidden md:flex' : 'flex'} min-h-0 w-full shrink-0 flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm md:w-[380px]`}
            >
              <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-gray-200 px-3">
                <div className="flex h-full items-center gap-4">
                  <button
                    onClick={() => setFilter('all')}
                    className={`relative h-full text-sm transition-colors ${
                      filter === 'all' ? 'font-semibold text-gray-900' : 'font-medium text-gray-500 hover:text-gray-800'
                    }`}
                  >
                    Focused
                    {filter === 'all' && <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-sky-500" />}
                  </button>
                  <button
                    onClick={() => setFilter(filter === 'starred' ? 'all' : 'starred')}
                    className={`relative h-full text-sm transition-colors ${
                      filter === 'starred' ? 'font-semibold text-gray-900' : 'font-medium text-gray-500 hover:text-gray-800'
                    }`}
                  >
                    Other
                    {filter === 'starred' && <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-sky-500" />}
                  </button>
                </div>
                <div className="flex items-center gap-0.5">
                  {isThreadView && (
                    <button
                      onClick={toggleSelectAll}
                      className="rounded-md p-1.5 text-gray-500 transition-colors hover:bg-gray-100"
                      aria-label="Select all"
                      title="Select all"
                    >
                      <CheckSquare className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    onClick={() => setFilter(filter === 'unread' ? 'all' : 'unread')}
                    className={`rounded-md p-1.5 transition-colors hover:bg-gray-100 ${filter === 'unread' ? 'text-sky-600' : 'text-gray-500'}`}
                    aria-label="Filter unread"
                    title="Filter unread"
                  >
                    <Filter className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => setSort((s) => (s === 'newest' ? 'oldest' : 'newest'))}
                    className="rounded-md p-1.5 text-gray-500 transition-colors hover:bg-gray-100"
                    aria-label="Sort"
                    title={sort === 'newest' ? 'Newest first' : 'Oldest first'}
                  >
                    <ArrowDownUp className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="shrink-0 space-y-2 border-b border-gray-200 p-3">
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search mail…"
                    className="w-full rounded-lg border border-gray-200 bg-gray-50 py-2 pl-8 pr-3 text-sm text-gray-900 outline-none placeholder:text-gray-400 focus:border-sky-400 focus:bg-white"
                  />
                </div>

                {showChips && (
                  <div className="flex flex-wrap gap-1.5">
                    {CHIPS.map((c) => (
                      <button
                        key={c.key}
                        onClick={() => setFilter(c.key)}
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                          filter === c.key ? 'bg-sky-500 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                        }`}
                      >
                        {c.label}
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between text-xs text-gray-500">
                  <span>
                    {activeLength} {activeLength === 1 ? 'item' : 'items'}
                  </span>
                  <span className="font-medium text-gray-600">{sort === 'newest' ? 'Newest first' : 'Oldest first'}</span>
                </div>

                {canEditInbox && isThreadView && selectedThreadIds.size > 0 && (
                  <div className="flex items-center justify-between rounded-lg bg-sky-50 px-2.5 py-1.5 text-xs">
                    <span className="font-medium text-sky-700">{selectedThreadIds.size} selected</span>
                    <div className="flex items-center gap-1">
                      <button onClick={() => bulkStar(true)} className="rounded-md px-2 py-1 font-medium text-gray-600 hover:bg-white">
                        Star
                      </button>
                      <button onClick={() => bulkStar(false)} className="rounded-md px-2 py-1 font-medium text-gray-600 hover:bg-white">
                        Unstar
                      </button>
                      <button onClick={bulkTrash} className="rounded-md px-2 py-1 font-medium text-rose-600 hover:bg-white">
                        Trash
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
                {view === 'sent' ? (
                  sentLoading && sent.length === 0 ? (
                    <ListLoading />
                  ) : sentPage.length === 0 ? (
                    <EmptyState icon={Send} title="Nothing sent yet" blurb="Replies and new messages you send will show up here." />
                  ) : (
                    <ul>
                      {sentPage.map((s) => {
                        const tint = letterTint(s.toName || s.toAddress);
                        const selected = selectedId === s.threadId;
                        return (
                          <li key={s.id} className="relative border-b border-gray-100 last:border-0">
                            <button
                              onClick={() => openThread(s.threadId)}
                              className={`flex w-full items-start gap-3 px-3 py-3 text-left transition-colors ${
                                selected ? 'bg-sky-50' : 'hover:bg-gray-50'
                              }`}
                            >
                              <span
                                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold"
                                style={{ backgroundColor: tint.bg, color: tint.fg }}
                              >
                                {initials(s.toName, s.toAddress)}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="flex items-center justify-between gap-2">
                                  <span className={`truncate text-sm ${selected ? 'font-semibold text-sky-700' : 'font-semibold text-gray-900'}`}>
                                    To: {s.toName || s.toAddress}
                                  </span>
                                  <span className="shrink-0 text-[11px] text-gray-400">{timeAgo(s.sentAt)}</span>
                                </span>
                                <span className="block truncate text-xs font-medium text-sky-600">{s.subject || '(no subject)'}</span>
                                <span className="mt-0.5 flex items-center gap-1.5">
                                  <span className="min-w-0 flex-1 truncate text-xs text-gray-400">{s.snippet}</span>
                                  {s.aiGenerated && (
                                    <span className="shrink-0 rounded bg-indigo-500/10 px-1 text-[10px] font-medium text-indigo-600">
                                      AI
                                    </span>
                                  )}
                                </span>
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )
                ) : isLoading ? (
                  <ListLoading />
                ) : threadPage.length === 0 ? (
                  <EmptyState
                    icon={view === 'trash' ? Trash2 : Mail}
                    title={view === 'trash' ? 'Trash is empty' : 'Nothing here yet'}
                    blurb={
                      view === 'trash'
                        ? 'Conversations you delete land here. Restore them anytime.'
                        : filter === 'unread'
                          ? 'No unread messages — you’re all caught up.'
                          : filter === 'starred'
                            ? 'Star a conversation to find it here fast.'
                            : view === 'folder'
                              ? 'No conversations in this folder yet. Open a message and use “Move to”.'
                              : 'When prospects reply, their messages land here. Hit Sync to check now.'
                    }
                  />
                ) : (
                  <ul>
                    {threadPage.map((t) => {
                      const unread = t.unreadCount > 0;
                      const tint = letterTint(t.prospectName || t.prospectEmail);
                      const selected = selectedId === t.threadId;
                      const isStar = starred.has(t.threadId);
                      const isChecked = selectedThreadIds.has(t.threadId);
                      return (
                        <li key={t.threadId} className="relative border-b border-gray-100 last:border-0">
                          <div className={`flex items-start gap-2 px-3 py-3 transition-colors ${selected ? 'bg-sky-50' : 'hover:bg-gray-50'}`}>
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleSelectOne(t.threadId)}
                              onClick={(e) => e.stopPropagation()}
                              className="mt-2 h-3.5 w-3.5 shrink-0 rounded border-gray-300 accent-sky-600"
                            />
                            <button
                              onClick={() => openThread(t.threadId)}
                              className="flex min-w-0 flex-1 items-start gap-3 text-left"
                            >
                              <span
                                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold"
                                style={{ backgroundColor: tint.bg, color: tint.fg }}
                              >
                                {initials(t.prospectName, t.prospectEmail)}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="flex items-center justify-between gap-2">
                                  <span className="truncate text-sm font-semibold text-gray-900">
                                    {t.prospectName || t.prospectEmail}
                                  </span>
                                  <span className="shrink-0 text-[11px] text-gray-400">{timeAgo(t.lastAt)}</span>
                                </span>
                                <span className={`block truncate text-xs ${unread ? 'font-semibold text-sky-600' : 'font-medium text-gray-700'}`}>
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
                            <button
                              onClick={() => toggleStar(t.threadId)}
                              className="mt-1.5 shrink-0 text-gray-300 hover:text-amber-500"
                              aria-label={isStar ? 'Unstar' : 'Star'}
                            >
                              <Star className="h-4 w-4" style={isStar ? { fill: '#f59e0b', color: '#f59e0b' } : undefined} />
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
            <main className={`${selectedId ? 'flex' : 'hidden md:flex'} min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-hidden`}>
              {!thread ? (
                <div className="flex flex-1 items-center justify-center rounded-xl border border-gray-200 bg-white p-10 text-center shadow-sm">
                  <p className="text-xl font-medium text-gray-400">Select an email to read</p>
                </div>
              ) : (
                <>
                  <div className="flex shrink-0 items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-3 shadow-sm">
                    <button
                      onClick={closeThread}
                      className="-ml-1 rounded-md p-1 text-gray-500 hover:bg-gray-100 md:hidden"
                      aria-label="Back to list"
                    >
                      <ChevronLeft className="h-5 w-5" />
                    </button>
                    <h3 className="min-w-0 flex-1 truncate text-base font-semibold text-gray-900">
                      {thread.subject || '(no subject)'}
                    </h3>

                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          className="shrink-0 rounded-md p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                          aria-label="Move to folder"
                        >
                          <FolderClosed className="h-5 w-5" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-52">
                        <DropdownMenuLabel>Move to folder</DropdownMenuLabel>
                        {folders.length === 0 ? (
                          <DropdownMenuItem disabled>No folders — create one in the sidebar</DropdownMenuItem>
                        ) : (
                          folders.map((f) => (
                            <DropdownMenuItem key={f.id} onClick={() => assignToFolder(thread.threadId, f.id)}>
                              <FolderClosed className="mr-2 h-4 w-4" />
                              {f.name}
                              {assign[thread.threadId] === f.id && <span className="ml-auto text-xs text-sky-600">✓</span>}
                            </DropdownMenuItem>
                          ))
                        )}
                        {assign[thread.threadId] && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onClick={() => assignToFolder(thread.threadId, null)}>
                              Remove from folder
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>

                    <button
                      onClick={() => toggleStar(thread.threadId)}
                      className="shrink-0 rounded-md p-1 text-gray-300 hover:bg-gray-100 hover:text-amber-500"
                      aria-label="Star conversation"
                    >
                      <Star
                        className="h-5 w-5"
                        style={starred.has(thread.threadId) ? { fill: '#f59e0b', color: '#f59e0b' } : undefined}
                      />
                    </button>

                    {threadInTrash ? (
                      <button
                        onClick={() => restoreFromTrash(thread.threadId)}
                        className="shrink-0 rounded-md p-1 text-gray-400 hover:bg-gray-100 hover:text-emerald-600"
                        aria-label="Restore from Trash"
                      >
                        <RotateCcw className="h-5 w-5" />
                      </button>
                    ) : (
                      <button
                        onClick={() => moveToTrash(thread.threadId)}
                        className="shrink-0 rounded-md p-1 text-gray-400 hover:bg-gray-100 hover:text-rose-600"
                        aria-label="Move to Trash"
                      >
                        <Trash2 className="h-5 w-5" />
                      </button>
                    )}
                  </div>

                  <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
                    <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-gray-100 px-4 py-3">
                      <span
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                        style={{ backgroundColor: letterTint(thread.prospectName || thread.prospectEmail).bg, color: letterTint(thread.prospectName || thread.prospectEmail).fg }}
                      >
                        {initials(thread.prospectName, thread.prospectEmail)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-gray-900">
                          {thread.prospectName || thread.prospectEmail}
                          <span className="ml-1.5 font-normal text-gray-400">&lt;{thread.prospectEmail}&gt;</span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-2">
                          <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600">
                            To: {activeMailbox?.email ?? 'your inbox'}
                          </span>
                          <span className="truncate text-[11px] text-gray-400">{fullDate(thread.messages[thread.messages.length - 1]?.receivedAt ?? new Date().toISOString())}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <ReaderButton icon={Reply} label="Reply" onClick={focusReply} />
                        <ReaderButton icon={ReplyAll} label="Reply All" onClick={focusReply} />
                        <ReaderButton icon={Forward} label="Forward" onClick={focusReply} />
                      </div>
                    </div>

                    {threadInTrash && (
                      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-rose-100 bg-rose-50 px-4 py-2 text-xs">
                        <span className="font-medium text-rose-700">This conversation is in Trash.</span>
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => restoreFromTrash(thread.threadId)}
                            className="rounded-md px-2 py-1 font-medium text-gray-700 hover:bg-white"
                          >
                            Restore
                          </button>
                          <button
                            onClick={() => deleteForever(thread.threadId)}
                            className="rounded-md px-2 py-1 font-medium text-rose-600 hover:bg-white"
                          >
                            Delete forever
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-gray-50/60 p-4">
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
                              className={`rounded-xl border bg-white p-4 shadow-sm ${outgoing ? 'border-sky-100 bg-sky-50/40' : 'border-gray-200'}`}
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
                              {msg.html ? (
                                <div className="overflow-hidden rounded-lg border border-gray-100 bg-white">
                                  <iframe
                                    title={`Email content from ${who}`}
                                    srcDoc={toPreviewDocument(msg.html)}
                                    sandbox=""
                                    referrerPolicy="no-referrer"
                                    className="h-[600px] w-full bg-white"
                                  />
                                </div>
                              ) : (
                                <div className="min-h-[240px] whitespace-pre-wrap break-words text-sm leading-relaxed text-gray-700">
                                  {msg.text || msg.snippet}
                                </div>
                              )}
                            </article>
                          );
                        })
                      )}
                    </div>

                    {!threadInTrash && (
                      <div className="shrink-0 border-t border-gray-200 bg-white p-3">
                        <div className="rounded-xl border border-gray-200 focus-within:border-sky-400 focus-within:ring-1 focus-within:ring-sky-200">
                          <div className="flex items-center gap-2 border-b border-gray-100 px-3 py-2 text-xs text-gray-500">
                            <Reply className="h-3.5 w-3.5 text-gray-400" />
                            Reply to <span className="font-medium text-gray-700">{thread.prospectName || thread.prospectEmail}</span>
                          </div>
                          <textarea
                            ref={replyRef}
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
                            {canEditInbox ? (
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
                            ) : (
                              <span />
                            )}
                            {canEditInbox ? (
                              <Button size="sm" onClick={handleSend} disabled={isSending || !body.trim()}>
                                {isSending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
                                Send
                              </Button>
                            ) : null}
                          </div>
                        </div>
                        {!aiEnabled && (
                          <p className="mt-1.5 px-1 text-[11px] text-gray-400">
                            AI drafts are off. Add an <code className="text-gray-500">AI_API_KEY</code> on the server to enable them.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </>
              )}
            </main>
          </>
        )}
      </div>

      {canEditInbox ? (
        <ComposeDialog
          open={composeOpen}
          onOpenChange={setComposeOpen}
          mailboxes={mailboxes}
          defaultMailboxId={mailboxFilter === 'all' ? undefined : mailboxFilter}
          initialDraft={editingDraft}
          onSent={handleComposeSent}
          onSaveDraft={handleSaveDraft}
        />
      ) : null}
    </section>
  );
}

const ARCHIVE_ID = '__archive';

type RibbonDef = {
  icon: LucideIcon;
  label: string;
  tone?: RibbonTone;
  onClick: () => void;
  disabled?: boolean;
};

const RIBBON_TABS: { key: 'home'; label: string }[] = [{ key: 'home', label: 'Home' }];

const LETTER_TINTS = {
  danger: { bg: '#fee2e2', fg: '#b91c1c' },
  warning: { bg: '#fef3c7', fg: '#b45309' },
  success: { bg: '#dcfce7', fg: '#15803d' },
  info: { bg: '#dbeafe', fg: '#1d4ed8' },
  primary: { bg: '#ede9fe', fg: '#6d28d9' },
};

function letterTint(name: string): { bg: string; fg: string } {
  const ch = (name || '').trim().toUpperCase().charCodeAt(0);
  if (ch >= 65 && ch <= 70) return LETTER_TINTS.danger;
  if (ch >= 71 && ch <= 76) return LETTER_TINTS.warning;
  if (ch >= 77 && ch <= 82) return LETTER_TINTS.success;
  if (ch >= 83 && ch <= 87) return LETTER_TINTS.info;
  return LETTER_TINTS.primary;
}

type RibbonTone = 'gray' | 'primary' | 'success' | 'danger' | 'purple' | 'warning';

const TONE_TEXT: Record<RibbonTone, string> = {
  gray: 'text-gray-600',
  primary: 'text-sky-600',
  success: 'text-emerald-600',
  danger: 'text-rose-600',
  purple: 'text-violet-600',
  warning: 'text-amber-500',
};

function RibbonButton({
  icon: Icon,
  label,
  tone = 'gray',
  onClick,
  disabled,
}: {
  icon: LucideIcon;
  label: string;
  tone?: RibbonTone;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="flex h-14 min-w-[68px] flex-col items-center justify-center gap-1 rounded-lg px-2 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-40"
    >
      <Icon className={`h-5 w-5 ${TONE_TEXT[tone]}`} />
      <span className="whitespace-nowrap">{label}</span>
    </button>
  );
}

function SidebarGroup({ caption, children }: { caption: string; children: ReactNode }) {
  return (
    <div>
      <p className="truncate px-2 pb-1 pt-1 text-xs font-semibold text-gray-800">{caption}</p>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

function SidebarButton({
  label,
  icon: Icon,
  count,
  soon,
  active,
  run,
  trailing,
  onDelete,
}: {
  label: string;
  icon: LucideIcon;
  count?: number;
  soon?: boolean;
  active: boolean;
  run: () => void;
  trailing?: ReactNode;
  onDelete?: () => void;
}) {
  return (
    <div
      className={`group flex items-center gap-1 rounded-lg pr-1 transition-colors ${
        active ? 'bg-sky-50' : 'hover:bg-gray-100'
      }`}
    >
      <button onClick={run} className="flex min-w-0 flex-1 items-center gap-2.5 px-2 py-2 text-left text-sm">
        <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-sky-600' : 'text-gray-400'}`} />
        <span className={`flex-1 truncate ${active ? 'font-semibold text-sky-700' : 'font-medium text-gray-700'}`}>
          {label}
        </span>
      </button>
      {trailing}
      {soon ? (
        <span className="rounded-full bg-gray-200 px-1.5 py-0.5 text-[10px] font-medium text-gray-500">Soon</span>
      ) : (
        count !== undefined &&
        count > 0 && (
          <span
            className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${
              active ? 'bg-sky-500 text-white' : 'bg-gray-200 text-gray-600'
            }`}
          >
            {count}
          </span>
        )
      )}
      {onDelete && (
        <button
          onClick={onDelete}
          className="shrink-0 rounded p-0.5 text-gray-300 opacity-0 hover:text-rose-500 group-hover:opacity-100"
          aria-label={`Delete folder ${label}`}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

function ReaderButton({
  icon: Icon,
  label,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-50"
    >
      <Icon className="h-3.5 w-3.5 text-violet-600" />
      {label}
    </button>
  );
}

function ListLoading() {
  return (
    <div className="flex items-center justify-center py-16 text-sm text-gray-400">
      <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading…
    </div>
  );
}

function EmptyState({ icon: Icon, title, blurb }: { icon: LucideIcon; title: string; blurb: string }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-gray-100">
        <Icon className="h-6 w-6 text-gray-400" />
      </div>
      <p className="text-sm font-medium text-gray-700">{title}</p>
      <p className="max-w-xs text-xs text-gray-400">{blurb}</p>
    </div>
  );
}

function ComingSoon({ kind }: { kind: string }) {
  const info = SOON[kind] ?? SOON.spam;
  const Icon = info.icon;
  return (
    <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-3 p-10 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-sky-50 text-sky-500">
        <Icon className="h-8 w-8" />
      </div>
      <p className="text-base font-semibold text-gray-900">{info.title}</p>
      <p className="max-w-sm text-sm text-gray-500">{info.blurb}</p>
    </div>
  );
}

function ScheduledView({
  items,
  loading,
  mailboxName,
  canEdit,
  onCancel,
}: {
  items: InboxScheduledItem[];
  loading: boolean;
  mailboxName: (id: string) => string;
  canEdit: boolean;
  onCancel: (id: string) => void;
}) {
  return (
    <div className="flex w-full min-w-0 flex-1 flex-col">
      <div className="shrink-0 space-y-2.5 border-b border-gray-200 p-3">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            disabled
            placeholder="Scheduled messages"
            className="w-full cursor-default rounded-lg border border-gray-200 bg-gray-50 py-2 pl-8 pr-3 text-sm text-gray-500 outline-none"
          />
        </div>
        <div className="text-xs text-gray-500">
          {items.length} scheduled {items.length === 1 ? 'message' : 'messages'}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {loading && items.length === 0 ? (
          <ListLoading />
        ) : items.length === 0 ? (
          <EmptyState
            icon={Clock}
            title="Nothing scheduled"
            blurb="In New message, pick a future time under “Send later” and the email will appear here."
          />
        ) : (
          <ul>
            {items.map((item) => (
              <li
                key={item.id}
                className="group flex items-start gap-2.5 border-b border-gray-100 px-3 py-3 hover:bg-gray-50"
              >
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sky-50 text-sky-600">
                  <Clock className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium text-gray-800">
                      To: {item.toAddress}
                    </span>
                    <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700">
                      Scheduled
                    </span>
                  </div>
                  <div className="truncate text-xs text-gray-600">{item.subject || '(no subject)'}</div>
                  <div className="truncate text-xs text-gray-400">
                    Sends {fullDate(item.scheduledFor)} · from {mailboxName(item.senderAccountId)}
                  </div>
                </div>
                {canEdit ? (
                  <button
                    onClick={() => onCancel(item.id)}
                    className="mt-1 shrink-0 rounded border border-gray-200 px-2 py-1 text-[11px] font-medium text-gray-600 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                  >
                    Cancel
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function DraftsView({
  drafts,
  total,
  search,
  onSearch,
  onOpen,
  onDelete,
  mailboxName,
  page,
  totalPages,
  onPage,
}: {
  drafts: MailDraft[];
  total: number;
  search: string;
  onSearch: (v: string) => void;
  onOpen: (d: MailDraft) => void;
  onDelete: (id: string) => void;
  mailboxName: (id: string) => string;
  page: number;
  totalPages: number;
  onPage: (updater: (p: number) => number) => void;
}) {
  return (
    <div className="flex w-full min-w-0 flex-1 flex-col">
      <div className="shrink-0 space-y-2.5 border-b border-gray-200 p-3">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder="Search drafts…"
            className="w-full rounded-lg border border-gray-200 bg-gray-50 py-2 pl-8 pr-3 text-sm text-gray-900 outline-none placeholder:text-gray-400 focus:border-sky-400 focus:bg-white"
          />
        </div>
        <div className="text-xs text-gray-500">
          {total} {total === 1 ? 'draft' : 'drafts'}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {drafts.length === 0 ? (
          <EmptyState icon={FileText} title="No drafts" blurb="Start a message and hit “Save draft” to keep it here." />
        ) : (
          <ul>
            {drafts.map((d) => (
              <li key={d.id} className="group flex items-start gap-2.5 border-b border-gray-100 px-3 py-3 hover:bg-gray-50">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-600">
                  <FileText className="h-4 w-4" />
                </span>
                <button onClick={() => onOpen(d)} className="min-w-0 flex-1 text-left">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium text-gray-800">
                      {d.to ? `To: ${d.to}` : 'No recipient'}
                    </span>
                    <span className="shrink-0 text-[11px] text-gray-400">{timeAgo(d.savedAt)}</span>
                  </div>
                  <div className="truncate text-xs text-gray-600">{d.subject || '(no subject)'}</div>
                  <div className="truncate text-xs text-gray-400">
                    {d.body || 'Empty message'} · from {mailboxName(d.senderAccountId)}
                  </div>
                </button>
                <button
                  onClick={() => onDelete(d.id)}
                  className="mt-1 shrink-0 rounded p-1 text-gray-300 opacity-0 hover:text-rose-500 group-hover:opacity-100"
                  aria-label="Delete draft"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {totalPages > 1 && (
        <div className="flex shrink-0 items-center justify-between border-t border-gray-200 px-3 py-2 text-xs text-gray-500">
          <span>
            Page {page} / {totalPages}
          </span>
          <div className="flex items-center gap-1">
            <button
              onClick={() => onPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              className="rounded-md p-1 hover:bg-gray-100 disabled:opacity-40"
              aria-label="Previous page"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              onClick={() => onPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages}
              className="rounded-md p-1 hover:bg-gray-100 disabled:opacity-40"
              aria-label="Next page"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
