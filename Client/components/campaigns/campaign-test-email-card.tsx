'use client';

import { Send } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { sendCampaignTestEmail } from '@/lib/api/campaigns';
import { HttpClientError } from '@/lib/api/errors';
import { useAuthStore } from '@/lib/stores/auth-store';
import type { Contact } from '@/lib/types/contact';

interface CampaignTestEmailCardProps {
  campaignName: string;
  senderAccountId?: string;
  senderLabel?: string;
  templateId?: string;
  /** Written custom message; when set, the test renders it instead of templateId. */
  customHtml?: string;
  customSubject?: string;
  /** Audience contact whose details fill the {{merge tags}}; null = tags render blank. */
  sampleContact: Contact | null;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function contactLabel(contact: Contact): string {
  const name = [contact.firstName, contact.lastName].filter(Boolean).join(' ');
  return name || contact.email || 'the first contact';
}

export function CampaignTestEmailCard({
  campaignName,
  senderAccountId,
  senderLabel,
  templateId,
  customHtml,
  customSubject,
  sampleContact,
}: CampaignTestEmailCardProps) {
  const userEmail = useAuthStore((state) => state.user?.email ?? '');
  const [to, setTo] = useState(userEmail);
  const [isSending, setIsSending] = useState(false);
  const [lastSentTo, setLastSentTo] = useState<string | null>(null);

  const hasCustomBody = Boolean(customHtml?.trim());
  const missing = !senderAccountId
    ? 'Pick a sender account first.'
    : !templateId && !hasCustomBody
      ? 'Pick a template or write a custom message first.'
      : null;

  const handleSend = async () => {
    const recipient = to.trim();
    if (!EMAIL_PATTERN.test(recipient)) {
      toast.error('Enter a valid email address.');
      return;
    }
    if (!senderAccountId || (!templateId && !hasCustomBody)) return;

    setIsSending(true);
    try {
      const result = await sendCampaignTestEmail({
        senderAccountId,
        templateId: hasCustomBody ? undefined : templateId,
        customHtml: hasCustomBody ? customHtml : undefined,
        customSubject: hasCustomBody ? customSubject : undefined,
        to: recipient,
        campaignName,
        sampleContactId: sampleContact?.id,
      });
      setLastSentTo(result.to);
      toast.success(`Test email sent to ${result.to}.`);
      if (result.unresolvedVariables.length > 0) {
        toast.info(`Blank merge tags: ${result.unresolvedVariables.join(', ')}`);
      }
    } catch (error: unknown) {
      toast.error(
        error instanceof HttpClientError || error instanceof Error
          ? error.message
          : 'Could not send the test email.',
      );
    } finally {
      setIsSending(false);
    }
  };

  return (
    <Card className="border-zinc-800 bg-zinc-900/70 text-zinc-100">
      <CardHeader>
        <CardTitle className="text-base">Send a Test Email</CardTitle>
        <p className="text-sm text-zinc-400">
          See exactly how this campaign looks in an inbox before launching. Test sends
          don&apos;t count toward stats or sending limits.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            type="email"
            placeholder="you@example.com"
            className="border-zinc-800 bg-zinc-900 text-zinc-100"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleSend();
              }
            }}
            disabled={isSending}
          />
          <Button
            type="button"
            className="shrink-0"
            onClick={() => void handleSend()}
            disabled={isSending || Boolean(missing)}
          >
            <Send className="mr-1.5 h-4 w-4" />
            {isSending ? 'Sending...' : 'Send Test'}
          </Button>
        </div>
        <div className="space-y-1 text-xs text-zinc-500">
          {missing ? <p className="text-amber-600">{missing}</p> : null}
          {senderLabel ? <p>Sent from: {senderLabel}</p> : null}
          <p>
            {sampleContact
              ? `Merge tags like {{firstName}} use ${contactLabel(sampleContact)}'s details.`
              : 'Merge tags like {{firstName}} will be blank in the test.'}
          </p>
          {lastSentTo ? (
            <p className="text-emerald-600">Sent to {lastSentTo} — check your inbox (and spam).</p>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
