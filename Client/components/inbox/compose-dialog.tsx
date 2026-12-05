'use client';

import { Loader2, Send } from 'lucide-react';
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

interface ComposeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mailboxes: EmailSenderAccount[];
  defaultMailboxId?: string | null;
  onSent?: () => void;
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
  onSent,
}: ComposeDialogProps) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!open) return;
    const preferred =
      defaultMailboxId && mailboxes.some((m) => m.id === defaultMailboxId)
        ? defaultMailboxId
        : (mailboxes[0]?.id ?? '');
    setFrom(preferred);
    setTo('');
    setSubject('');
    setBody('');
  }, [open, defaultMailboxId, mailboxes]);

  const canSend = Boolean(from) && to.trim().length > 0 && body.trim().length > 0 && !sending;

  const handleSend = async () => {
    if (!canSend) return;
    setSending(true);
    try {
      await composeMessage({
        senderAccountId: from,
        to: to.trim(),
        subject: subject.trim(),
        body: body.trim(),
      });
      toast.success('Message sent.');
      onSent?.();
      onOpenChange(false);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setSending(false);
    }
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
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            className="border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
            onClick={() => onOpenChange(false)}
            disabled={sending}
          >
            Cancel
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
