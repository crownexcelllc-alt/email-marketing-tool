'use client';

import { Loader2, Mail, Plus } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import type { WarmupSender } from '@/lib/api/warmup';

interface WarmupAddEmailDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  senders: WarmupSender[];
  /** Enable warm-up for an existing sender account. */
  onAddExisting: (senderId: string) => Promise<void> | void;
  /** Switch to the full "create a new mailbox" form. */
  onCreateNew?: () => void;
  isSubmitting: boolean;
}

export function WarmupAddEmailDialog({
  open,
  onOpenChange,
  senders,
  onAddExisting,
  onCreateNew,
  isSubmitting,
}: WarmupAddEmailDialogProps) {
  const [picked, setPicked] = useState<string | null>(null);
  const [wasOpen, setWasOpen] = useState(false);

  // Reset the selection each time the dialog opens (derived-state pattern — no effect).
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setPicked(null);
  }

  // Default to the first account that isn't warming up yet, falling back to the first.
  const defaultId = (senders.find((s) => !s.enabled) ?? senders[0])?.id ?? '';
  const selectedId = picked ?? defaultId;

  const selected = senders.find((s) => s.id === selectedId);
  const alreadyWarming = Boolean(selected?.enabled);

  const handleAdd = async () => {
    if (!selectedId || alreadyWarming) return;
    await onAddExisting(selectedId);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md border-zinc-800 bg-zinc-950 text-zinc-100">
        <DialogHeader>
          <DialogTitle>Add email to warm-up</DialogTitle>
          <DialogDescription className="text-zinc-400">
            Pick one of your sender accounts to add it to the warming pool, or create a new mailbox.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label className="text-xs text-zinc-400">Sender account</Label>
            {senders.length === 0 ? (
              <p className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-400">
                No email sender accounts yet — create one to start warming up.
              </p>
            ) : (
              <select
                value={selectedId}
                onChange={(e) => setPicked(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-sky-500"
              >
                {senders.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} — {s.email ?? 'no address'}
                    {s.enabled ? ' (already warming)' : ''}
                  </option>
                ))}
              </select>
            )}
            {alreadyWarming ? (
              <p className="text-xs text-amber-400">This inbox is already in the warm-up pool.</p>
            ) : (
              selected && (
                <p className="text-xs text-zinc-500">
                  Starts warm-up for {selected.email ?? selected.name}. Tune its ramp speed and add IMAP
                  from “Configure” afterward.
                </p>
              )
            )}
          </div>

          {onCreateNew ? (
            <button
              type="button"
              onClick={onCreateNew}
              className="flex w-full items-center gap-2 rounded-lg border border-dashed border-zinc-700 px-3 py-2 text-sm text-zinc-300 transition-colors hover:bg-zinc-900"
            >
              <Plus className="h-4 w-4" />
              Create a new mailbox instead
            </button>
          ) : null}
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            className="border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button onClick={handleAdd} disabled={!selectedId || alreadyWarming || isSubmitting}>
            {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Mail className="mr-2 h-4 w-4" />}
            Add to warm-up
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
