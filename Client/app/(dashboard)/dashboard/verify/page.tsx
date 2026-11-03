'use client';

import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  HelpCircle,
  Loader2,
  MailCheck,
  ShieldAlert,
  ShieldCheck,
  Upload,
  Users,
  XCircle,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { HttpClientError } from '@/lib/api/errors';
import {
  verifyContacts,
  verifyEmailBatch,
  type ContactVerificationSummary,
  type EmailDeliverability,
  type EmailVerificationResult,
} from '@/lib/api/email-verification';
import { extractEmailsFromFile } from '@/lib/utils/email-sheet-parser';

function errorMessage(error: unknown): string {
  if (error instanceof HttpClientError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Something went wrong. Please try again.';
}

const MAX_BULK = 500;
// Verify in small chunks so one big sheet never becomes a single long request
// that could time out — and so we can show live progress.
const CHUNK_SIZE = 20;

const ACCEPT = '.csv,.tsv,.txt,.xlsx,.xls,.xlsm,.xlsb';

const VERDICT: Record<
  EmailDeliverability,
  { label: string; className: string; icon: typeof CheckCircle2 }
> = {
  deliverable: {
    label: 'Deliverable',
    className: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
    icon: CheckCircle2,
  },
  undeliverable: {
    label: 'Undeliverable',
    className: 'border-red-500/40 bg-red-500/10 text-red-300',
    icon: XCircle,
  },
  risky: {
    label: 'Risky',
    className: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
    icon: ShieldAlert,
  },
  unknown: {
    label: 'Unknown',
    className: 'border-zinc-600 bg-zinc-800 text-zinc-300',
    icon: HelpCircle,
  },
};

// A clean domain whose mailbox couldn't be probed (SMTP off/blocked) is honest
// RISKY under the hood, but "Risky" reads as a warning. Show it as a distinct,
// neutral-positive "Valid domain" so a good address doesn't look like a problem.
const DOMAIN_OK: { label: string; className: string; icon: typeof CheckCircle2 } = {
  label: 'Valid domain',
  className: 'border-sky-500/40 bg-sky-500/10 text-sky-300',
  icon: ShieldCheck,
};

function resolveVerdict(r: EmailVerificationResult) {
  if (r.deliverability === 'risky' && r.reason === 'mx_ok_not_probed') {
    return DOMAIN_OK;
  }
  return VERDICT[r.deliverability];
}

function parseEmails(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const token of raw.split(/[\s,;]+/)) {
    const value = token.trim();
    if (!value) continue;
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out;
}

export default function VerifyPage() {
  const [raw, setRaw] = useState('');
  const [results, setResults] = useState<EmailVerificationResult[]>([]);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isVerifyingContacts, setIsVerifyingContacts] = useState(false);
  const [contactSummary, setContactSummary] = useState<ContactVerificationSummary | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const parsed = useMemo(() => parseEmails(raw), [raw]);
  const tooMany = parsed.length > MAX_BULK;

  const counts = useMemo(() => {
    const base = { deliverable: 0, domainOk: 0, risky: 0, undeliverable: 0, unknown: 0 };
    for (const r of results) {
      if (r.deliverability === 'risky' && r.reason === 'mx_ok_not_probed') base.domainOk += 1;
      else base[r.deliverability] += 1;
    }
    return base;
  }, [results]);

  const handleFile = async (file: File | undefined | null) => {
    if (!file) return;
    setIsParsing(true);
    try {
      const emails = await extractEmailsFromFile(file);
      if (emails.length === 0) {
        toast.error('No email addresses found in that file.');
        return;
      }
      // Merge with anything already typed, de-duplicated.
      const merged = parseEmails(`${raw}\n${emails.join('\n')}`);
      setRaw(merged.join('\n'));
      toast.success(
        `Found ${emails.length} email${emails.length === 1 ? '' : 's'} in ${file.name}.`,
      );
    } catch {
      toast.error('Could not read that file. Use a .csv or .xlsx sheet.');
    } finally {
      setIsParsing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleVerify = async () => {
    if (parsed.length === 0) {
      toast.error('Paste or upload at least one email address.');
      return;
    }
    if (tooMany) {
      toast.error(`Verify up to ${MAX_BULK} addresses at a time.`);
      return;
    }
    setIsVerifying(true);
    setResults([]);
    setProgress({ done: 0, total: parsed.length });
    try {
      const collected: EmailVerificationResult[] = [];
      for (let i = 0; i < parsed.length; i += CHUNK_SIZE) {
        const chunk = parsed.slice(i, i + CHUNK_SIZE);
        const chunkResults = await verifyEmailBatch(chunk);
        collected.push(...chunkResults);
        setResults([...collected]);
        setProgress({ done: Math.min(i + CHUNK_SIZE, parsed.length), total: parsed.length });
      }
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setIsVerifying(false);
      setProgress(null);
    }
  };

  const handleExport = () => {
    const header = ['email', 'deliverability', 'score', 'reason', 'message', 'mx', 'catch_all'];
    const escape = (value: string) => `"${value.replace(/"/g, '""')}"`;
    const lines = [header.join(',')];
    for (const r of results) {
      lines.push(
        [
          r.email,
          r.deliverability,
          String(r.score),
          r.reason,
          r.message,
          r.checks.mxHosts[0] ?? '',
          String(r.checks.catchAll ?? ''),
        ]
          .map((cell) => escape(cell))
          .join(','),
      );
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `email-verification-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleVerifyContacts = async () => {
    setIsVerifyingContacts(true);
    try {
      const summary = await verifyContacts({ onlyUnverified: true });
      setContactSummary(summary);
      toast.success(
        summary.processed === 0
          ? 'No unverified contacts left to check.'
          : `Checked ${summary.processed} contacts — ${summary.updated} statuses updated.`,
      );
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setIsVerifyingContacts(false);
    }
  };

  return (
    <section className="space-y-5">
      <div>
        <h2 className="flex items-center gap-2 text-xl font-semibold text-zinc-100">
          <MailCheck className="h-5 w-5 text-emerald-400" />
          Email Verifier
        </h2>
        <p className="text-sm text-zinc-400">
          Check that an address really exists before you send, so campaigns don&apos;t bounce and
          your sender reputation stays clean. We test syntax, the domain&apos;s mail server, and
          (where reachable) the mailbox itself — without sending any email.
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <Card className="border-zinc-800 bg-zinc-900/60 text-zinc-100">
          <CardHeader>
            <CardTitle className="text-base">Verify addresses</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <textarea
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
              rows={6}
              placeholder={'jane@company.com\njohn@domain.com\n…paste one per line, or comma-separated'}
              className="w-full resize-y rounded-md border border-zinc-800 bg-zinc-950 p-3 text-sm text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-zinc-600"
            />
            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPT}
              className="hidden"
              onChange={(e) => handleFile(e.target.files?.[0])}
            />
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3">
                <Button
                  variant="outline"
                  className="border-zinc-800 bg-zinc-900 text-zinc-200 hover:bg-zinc-800"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isParsing || isVerifying}
                >
                  {isParsing ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Upload className="mr-2 h-4 w-4" />
                  )}
                  Upload CSV / Excel
                </Button>
                <span className={`text-xs ${tooMany ? 'text-red-400' : 'text-zinc-500'}`}>
                  {parsed.length} unique address{parsed.length === 1 ? '' : 'es'}
                  {tooMany ? ` — over the ${MAX_BULK} limit` : ''}
                </span>
              </div>
              <Button onClick={handleVerify} disabled={isVerifying || parsed.length === 0 || tooMany}>
                {isVerifying ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <MailCheck className="mr-2 h-4 w-4" />
                )}
                Verify
              </Button>
            </div>
            {progress && (
              <div className="space-y-1">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all"
                    style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }}
                  />
                </div>
                <p className="text-xs text-zinc-500">
                  Verifying {progress.done} / {progress.total}…
                </p>
              </div>
            )}
            <p className="flex items-center gap-1.5 text-xs text-zinc-600">
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Upload a .csv or .xlsx sheet — we read emails from any column.
            </p>
          </CardContent>
        </Card>

        <Card className="border-zinc-800 bg-zinc-900/60 text-zinc-100">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Users className="h-4 w-4 text-sky-400" />
              Clean your contact list
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-zinc-400">
            <p>
              Verify every contact that hasn&apos;t been checked yet. Bad addresses are marked{' '}
              <span className="text-red-300">invalid</span> and good ones{' '}
              <span className="text-emerald-300">valid</span>, so campaigns skip the ones that would
              bounce.
            </p>
            <Button
              variant="outline"
              className="border-zinc-800 bg-zinc-900 text-zinc-200 hover:bg-zinc-800"
              onClick={handleVerifyContacts}
              disabled={isVerifyingContacts}
            >
              {isVerifyingContacts ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Users className="mr-2 h-4 w-4" />
              )}
              Verify unchecked contacts
            </Button>
            {contactSummary && (
              <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
                <Stat label="Checked" value={contactSummary.processed} tone="text-zinc-200" />
                <Stat label="Updated" value={contactSummary.updated} tone="text-sky-300" />
                <Stat label="Deliverable" value={contactSummary.deliverable} tone="text-emerald-300" />
                <Stat
                  label="Undeliverable"
                  value={contactSummary.undeliverable}
                  tone="text-red-300"
                />
                <Stat label="Risky" value={contactSummary.risky} tone="text-amber-300" />
                <Stat label="Unknown" value={contactSummary.unknown} tone="text-zinc-300" />
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {results.length > 0 && (
        <>
          <div className="flex flex-wrap gap-2">
            <Badge variant="outline" className={VERDICT.deliverable.className}>
              Deliverable: {counts.deliverable}
            </Badge>
            <Badge variant="outline" className={DOMAIN_OK.className}>
              Valid domain: {counts.domainOk}
            </Badge>
            <Badge variant="outline" className={VERDICT.risky.className}>
              Risky: {counts.risky}
            </Badge>
            <Badge variant="outline" className={VERDICT.undeliverable.className}>
              Undeliverable: {counts.undeliverable}
            </Badge>
            <Badge variant="outline" className={VERDICT.unknown.className}>
              Unknown: {counts.unknown}
            </Badge>
          </div>

          <Card className="border-zinc-800 bg-zinc-900/60 text-zinc-100">
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <CardTitle className="text-base">Results</CardTitle>
              <Button
                variant="outline"
                size="sm"
                className="h-8 border-zinc-800 bg-zinc-900 text-zinc-200 hover:bg-zinc-800"
                onClick={handleExport}
                disabled={results.length === 0}
              >
                <Download className="mr-1.5 h-3.5 w-3.5" />
                Export CSV
              </Button>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow className="border-zinc-800 hover:bg-transparent">
                    <TableHead className="text-zinc-400">Email</TableHead>
                    <TableHead className="text-zinc-400">Verdict</TableHead>
                    <TableHead className="text-zinc-400">Score</TableHead>
                    <TableHead className="text-zinc-400">Details</TableHead>
                    <TableHead className="text-zinc-400">Why</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {results.map((r) => {
                    const verdict = resolveVerdict(r);
                    const Icon = verdict.icon;
                    return (
                      <TableRow key={r.input} className="border-zinc-800 align-top">
                        <TableCell className="font-medium text-zinc-100">{r.email}</TableCell>
                        <TableCell>
                          <Badge variant="outline" className={`gap-1 ${verdict.className}`}>
                            <Icon className="h-3 w-3" />
                            {verdict.label}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <span
                            className={
                              r.score >= 80
                                ? 'text-emerald-400'
                                : r.score >= 50
                                  ? 'text-amber-400'
                                  : 'text-red-400'
                            }
                          >
                            {r.score}
                          </span>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-1">
                            <Flag ok={r.checks.syntax} label="Syntax" />
                            <Flag ok={r.checks.hasMx} label="MX" />
                            <SmtpFlag smtp={r.checks.smtp} />
                            {r.checks.catchAll && <Chip label="Catch-all" tone="amber" />}
                            {r.checks.disposable && <Chip label="Disposable" tone="red" />}
                            {r.checks.roleAccount && <Chip label="Role" tone="amber" />}
                          </div>
                        </TableCell>
                        <TableCell className="max-w-xs text-xs text-zinc-400">{r.message}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}
    </section>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1.5">
      <div className="text-zinc-500">{label}</div>
      <div className={`text-base font-semibold ${tone}`}>{value}</div>
    </div>
  );
}

function Chip({ label, tone }: { label: string; tone: 'amber' | 'red' | 'zinc' }) {
  const styles = {
    amber: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
    red: 'border-red-500/40 bg-red-500/10 text-red-300',
    zinc: 'border-zinc-700 bg-zinc-800 text-zinc-300',
  }[tone];
  return (
    <span className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${styles}`}>{label}</span>
  );
}

function Flag({ ok, label }: { ok: boolean; label: string }) {
  return <Chip label={`${ok ? '✓' : '✕'} ${label}`} tone={ok ? 'zinc' : 'red'} />;
}

function SmtpFlag({ smtp }: { smtp: EmailVerificationResult['checks']['smtp'] }) {
  if (smtp === 'accepted') return <Chip label="✓ SMTP" tone="zinc" />;
  if (smtp === 'rejected') return <Chip label="✕ SMTP" tone="red" />;
  // "skipped" = SMTP is off (MX-only mode), not a failure — show it as neutral.
  if (smtp === 'skipped') return <Chip label="MX only" tone="zinc" />;
  return <Chip label={`SMTP ${smtp}`} tone="amber" />;
}
