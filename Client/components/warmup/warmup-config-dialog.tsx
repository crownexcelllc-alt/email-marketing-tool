'use client';

import { Loader2, PlugZap } from 'lucide-react';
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
import { HttpClientError } from '@/lib/api/errors';
import {
  testWarmupImap,
  updateWarmupSender,
  type UpdateWarmupPayload,
  type WarmupSender,
} from '@/lib/api/warmup';

interface WarmupConfigDialogProps {
  sender: WarmupSender | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}

function errorMessage(error: unknown): string {
  if (error instanceof HttpClientError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Something went wrong. Please try again.';
}

export function WarmupConfigDialog({ sender, open, onOpenChange, onSaved }: WarmupConfigDialogProps) {
  const [rampStartVolume, setRampStartVolume] = useState('4');
  const [rampIncrementPerDay, setRampIncrementPerDay] = useState('3');
  const [maxDailyVolume, setMaxDailyVolume] = useState('40');
  const [replyRatePercent, setReplyRatePercent] = useState('35');
  const [imapHost, setImapHost] = useState('');
  const [imapPort, setImapPort] = useState('993');
  const [imapUser, setImapUser] = useState('');
  const [imapPass, setImapPass] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);

  useEffect(() => {
    if (sender) {
      setRampStartVolume(String(sender.rampStartVolume));
      setRampIncrementPerDay(String(sender.rampIncrementPerDay));
      setMaxDailyVolume(String(sender.maxDailyVolume));
      setReplyRatePercent(String(sender.replyRatePercent));
      setImapHost(sender.imapHost ?? '');
      setImapPort(String(sender.imapPort ?? 993));
      setImapUser(sender.imapUser ?? sender.email ?? '');
      setImapPass('');
    }
  }, [sender]);

  if (!sender) return null;

  const buildImapPayload = (): UpdateWarmupPayload => {
    const payload: UpdateWarmupPayload = {};
    if (imapHost.trim()) payload.imapHost = imapHost.trim();
    if (imapPort.trim()) payload.imapPort = Number(imapPort);
    if (imapUser.trim()) payload.imapUser = imapUser.trim();
    if (imapPass) payload.imapPass = imapPass;
    payload.imapSecure = Number(imapPort) === 993;
    return payload;
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const payload: UpdateWarmupPayload = {
        rampStartVolume: Number(rampStartVolume),
        rampIncrementPerDay: Number(rampIncrementPerDay),
        maxDailyVolume: Number(maxDailyVolume),
        replyRatePercent: Number(replyRatePercent),
        ...buildImapPayload(),
      };
      await updateWarmupSender(sender.id, payload);
      toast.success('Warm-up settings saved.');
      onSaved();
      onOpenChange(false);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

  const handleTestImap = async () => {
    setIsTesting(true);
    try {
      // Persist the entered IMAP credentials first so the server can test them.
      if (imapHost.trim() && imapUser.trim() && imapPass) {
        await updateWarmupSender(sender.id, buildImapPayload());
      }
      const result = await testWarmupImap(sender.id);
      toast.success(
        result.spamFolder
          ? `IMAP connected. Spam folder: ${result.spamFolder}`
          : `IMAP connected. ${result.folders.length} folders found (no spam folder detected).`,
      );
      onSaved();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setIsTesting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg border-zinc-800 bg-zinc-950 text-zinc-100">
        <DialogHeader>
          <DialogTitle>Warm-up settings — {sender.name}</DialogTitle>
          <DialogDescription className="text-zinc-400">
            Tune how fast this inbox ramps up, and add IMAP so warm-up mail can be rescued from spam
            and replied to.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <p className="mb-2 text-sm font-medium text-zinc-200">Ramp schedule</p>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs text-zinc-400">Start volume (day 1)</Label>
                <Input
                  type="number"
                  min={1}
                  value={rampStartVolume}
                  onChange={(e) => setRampStartVolume(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-zinc-400">Increase per day</Label>
                <Input
                  type="number"
                  min={1}
                  value={rampIncrementPerDay}
                  onChange={(e) => setRampIncrementPerDay(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-zinc-400">Max per day</Label>
                <Input
                  type="number"
                  min={1}
                  value={maxDailyVolume}
                  onChange={(e) => setMaxDailyVolume(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-zinc-400">Auto-reply rate (%)</Label>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={replyRatePercent}
                  onChange={(e) => setReplyRatePercent(e.target.value)}
                />
              </div>
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <p className="text-sm font-medium text-zinc-200">IMAP access (optional)</p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
                onClick={handleTestImap}
                disabled={isTesting}
              >
                {isTesting ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <PlugZap className="mr-1.5 h-3.5 w-3.5" />
                )}
                Test IMAP
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs text-zinc-400">IMAP host</Label>
                <Input
                  placeholder="imap.gmail.com"
                  value={imapHost}
                  onChange={(e) => setImapHost(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-zinc-400">Port</Label>
                <Input type="number" value={imapPort} onChange={(e) => setImapPort(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-zinc-400">IMAP user</Label>
                <Input
                  placeholder="you@domain.com"
                  value={imapUser}
                  onChange={(e) => setImapUser(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-zinc-400">
                  IMAP password {sender.hasImap ? '(leave blank to keep)' : ''}
                </Label>
                <Input
                  type="password"
                  placeholder={sender.hasImap ? '••••••••' : 'app password'}
                  value={imapPass}
                  onChange={(e) => setImapPass(e.target.value)}
                />
              </div>
            </div>
            <p className="mt-2 text-xs text-zinc-500">
              For Gmail/Outlook use an app password. Port 993 = SSL/TLS.
            </p>
          </div>
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            className="border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={isSaving}>
            {isSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Save settings
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
