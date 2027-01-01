'use client';

import { Clock, FileText, Loader2, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { composeMessage } from '@/lib/api/inbox';
import { HttpClientError } from '@/lib/api/errors';
import type { EmailSenderAccount } from '@/lib/types/sender-account';

export interface ComposeFields {
  senderAccountId: string;
  to: string;
  subject: string;
  body: string;
}

interface ComposeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mailboxes: EmailSenderAccount[];
  defaultMailboxId?: string | null;
  /** Pre-fill the form (resuming a saved draft). */
  initialDraft?: Partial<ComposeFields> | null;
  onSent?: () => void;
  /** Persist the current form as a draft (browser-local). */
  onSaveDraft?: (fields: ComposeFields) => void;
}

function errorMessage(error: unknown): string {
  if (error instanceof HttpClientError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Could not send the message.';
}

export function ComposeDialog({
  open,
  onOpenChange,
  mailboxes,
  defaultMailboxId,
  initialDraft,
  onSent,
  onSaveDraft,
}: ComposeDialogProps) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [scheduleAt, setScheduleAt] = useState('');

  useEffect(() => {
    if (!open) return;
    const preferredFromDraft =
      initialDraft?.senderAccountId &&
      mailboxes.some((m) => m.id === initialDraft.senderAccountId)
        ? initialDraft.senderAccountId
        : undefined;
    const preferred =
      preferredFromDraft ??
      (defaultMailboxId && mailboxes.some((m) => m.id === defaultMailboxId)
        ? defaultMailboxId
        : (mailboxes[0]?.id ?? ''));
    setFrom(preferred);
    setTo(initialDraft?.to ?? '');
    setSubject(initialDraft?.subject ?? '');
    setBody(initialDraft?.body ?? '');
    setScheduleAt('');
  }, [open, defaultMailboxId, mailboxes, initialDraft]);

  const scheduleMs = scheduleAt ? new Date(scheduleAt).getTime() : NaN;
  const scheduleInvalid = Boolean(scheduleAt) && (!Number.isFinite(scheduleMs) || scheduleMs <= Date.now());
  const canSend = Boolean(from) && to.trim().length > 0 && body.trim().length > 0 && !sending && !scheduleInvalid;
  const hasContent = to.trim().length > 0 || subject.trim().length > 0 || body.trim().length > 0;

  const handleSend = async () => {
    if (!canSend) return;
    setSending(true);
    try {
      const scheduledFor = Number.isFinite(scheduleMs) ? new Date(scheduleMs).toISOString() : undefined;
      await composeMessage({
        senderAccountId: from,
        to: to.trim(),
        subject: subject.trim(),
        body: body.trim(),
        scheduledFor,
      });
      toast.success(scheduledFor ? 'Message scheduled.' : 'Message sent.');
      onSent?.();
      onOpenChange(false);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setSending(false);
    }
  };

  const handleSaveDraft = () => {
    if (!hasContent) {
      onOpenChange(false);
      return;
    }
    onSaveDraft?.({
      senderAccountId: from,
      to: to.trim(),
      subject: subject.trim(),
      body: body.trim(),
    });
    toast.success('Saved to Drafts.');
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>New message</DialogTitle>
          <DialogDescription>Send a new email from one of your connected inboxes.</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label className="text-gray-700">From</Label>
            <select
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-sky-400"
            >
              {mailboxes.length === 0 ? (
                <option value="">No connected inbox</option>
              ) : (
                mailboxes.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} — {m.email}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label className="text-gray-700">To</Label>
            <Input
              type="email"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder="recipient@example.com"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-gray-700">Subject</Label>
            <Input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Subject"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-gray-700">Message</Label>
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={8}
              placeholder="Write your message…"
              className="w-full resize-none rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-900 outline-none placeholder:text-gray-400 focus:border-sky-400"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="flex items-center gap-1.5 text-gray-700">
              <Clock className="h-3.5 w-3.5 text-gray-400" />
              Send later <span className="font-normal text-gray-400">(optional)</span>
            </Label>
            <div className="flex items-center gap-2">
              <Input
                type="datetime-local"
                value={scheduleAt}
                min={new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16)}
                onChange={(e) => setScheduleAt(e.target.value)}
              />
              {scheduleAt ? (
                <button
                  type="button"
                  onClick={() => setScheduleAt('')}
                  className="shrink-0 text-xs text-gray-500 underline hover:text-gray-800"
                >
                  Clear
                </button>
              ) : null}
            </div>
            {scheduleInvalid ? (
              <p className="text-xs text-rose-600">Pick a time in the future.</p>
            ) : null}
          </div>
        </div>

        <DialogFooter className="sm:justify-between">
          <Button
            variant="outline"
            className="border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
            onClick={handleSaveDraft}
            disabled={sending}
          >
            <FileText className="mr-2 h-4 w-4" />
            Save draft
          </Button>
          <Button onClick={handleSend} disabled={!canSend}>
            {sending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
            Send
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
