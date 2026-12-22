'use client';

import {
  CheckCircle2,
  Clock,
  Database,
  Download,
  FileSpreadsheet,
  HelpCircle,
  Loader2,
  Mail,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  XCircle,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { HttpClientError } from '@/lib/api/errors';
import { canEditFeature } from '@/lib/constants/permissions';
import { useAuthStore } from '@/lib/stores/auth-store';
import {
  clearVerificationHistory,
  getVerificationHistory,
  verifyContacts,
  verifyEmail,
  verifyEmailBatch,
  type ContactVerificationSummary,
  type EmailDeliverability,
  type EmailVerificationResult,
  type VerificationHistoryItem,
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

function verdictFor(deliverability: EmailDeliverability, reason: string) {
  if (deliverability === 'risky' && reason === 'mx_ok_not_probed') {
    return DOMAIN_OK;
  }
  return VERDICT[deliverability];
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

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.round(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

export default function VerifyPage() {
  const currentUser = useAuthStore((state) => state.user);
  const canEditVerifier = canEditFeature(currentUser, 'email_verifier');
  const canEditContacts = canEditFeature(currentUser, 'contacts');
  const [raw, setRaw] = useState('');
  const [single, setSingle] = useState('');
  const [results, setResults] = useState<EmailVerificationResult[]>([]);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isSingleChecking, setIsSingleChecking] = useState(false);
  const [isVerifyingContacts, setIsVerifyingContacts] = useState(false);
  const [contactSummary, setContactSummary] = useState<ContactVerificationSummary | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [history, setHistory] = useState<VerificationHistoryItem[]>([]);
  const [isClearing, setIsClearing] = useState(false);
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

  const loadHistory = useCallback(async () => {
    try {
      setHistory(await getVerificationHistory());
    } catch {
      // History is a convenience — never surface an error for it.
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const handleFile = async (file: File | undefined | null) => {
    if (!file) return;
    setIsParsing(true);
    try {
      const emails = await extractEmailsFromFile(file);
      if (emails.length === 0) {
        toast.error('No email addresses found in that file.');
        return;
      }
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

  const handleSingleCheck = async () => {
    const email = single.trim();
    if (!email) {
      toast.error('Enter an email address to check.');
      return;
    }
    setIsSingleChecking(true);
    try {
      const result = await verifyEmail(email);
      setResults([result]);
      await loadHistory();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setIsSingleChecking(false);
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
      await loadHistory();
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
          ? 'No unverified contacts left to clean.'
          : `Checked ${summary.processed} contacts — ${summary.updated} statuses updated.`,
      );
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setIsVerifyingContacts(false);
    }
  };

  const handleClearHistory = async () => {
    setIsClearing(true);
    try {
      await clearVerificationHistory();
      setHistory([]);
      toast.success('History cleared.');
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setIsClearing(false);
    }
  };

  return (
    <section className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="flex items-center gap-2 text-base font-semibold text-zinc-100">
          <ShieldCheck className="h-5 w-5 text-emerald-400" />
          Email Verifier &amp; Fake Email Cleaner
        </h2>
        <Badge
          variant="outline"
          className="gap-1.5 border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          System Active
        </Badge>
      </div>

      {/* Intro / auto-clean */}
      <Card className="border-zinc-800 bg-zinc-900/60 text-zinc-100">
        <CardContent className="flex flex-col gap-4 p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1.5">
            <Badge
              variant="outline"
              className="gap-1.5 border-sky-500/40 bg-sky-500/10 text-sky-300"
            >
              <ShieldCheck className="h-3 w-3" />
              Anti-Spam &amp; Deliverability Protection
            </Badge>
            <h3 className="text-sm font-semibold text-zinc-100">
              Real-Time Email Verification &amp; Auto-Cleaner
            </h3>
            <p className="max-w-2xl text-xs text-zinc-400">
              Verify addresses before sending. Detect and eliminate fake, disposable/temporary
              burner accounts (mailinator, tempmail), dead domains and non-existent mailboxes to
              protect your sender reputation from landing in spam.
            </p>
          </div>
          {canEditVerifier && canEditContacts ? <Button
            size="sm"
            className="shrink-0"
            onClick={handleVerifyContacts}
            disabled={isVerifyingContacts}
          >
            {isVerifyingContacts ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Database className="mr-2 h-4 w-4" />
            )}
            Auto-Clean Fake Emails
          </Button> : null}
        </CardContent>
      </Card>

      {contactSummary && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <Stat label="Checked" value={contactSummary.processed} tone="text-zinc-200" />
          <Stat label="Updated" value={contactSummary.updated} tone="text-sky-300" />
          <Stat label="Deliverable" value={contactSummary.deliverable} tone="text-emerald-300" />
          <Stat label="Undeliverable" value={contactSummary.undeliverable} tone="text-red-300" />
          <Stat label="Risky" value={contactSummary.risky} tone="text-amber-300" />
          <Stat label="Unknown" value={contactSummary.unknown} tone="text-zinc-300" />
        </div>
      )}

      {/* Single + Bulk */}
      {canEditVerifier ? <div className="grid gap-5 lg:grid-cols-2">
        <Card className="border-zinc-800 bg-zinc-900/60 text-zinc-100">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Mail className="h-4 w-4 text-emerald-400" />
              Single Email Check
            </CardTitle>
            <p className="text-xs text-zinc-500">Test syntax, disposable domains, and DNS MX records.</p>
          </CardHeader>
          <CardContent className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-400">
                Recipient Email Address
              </label>
              <Input
                value={single}
                onChange={(e) => setSingle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleSingleCheck();
                }}
                placeholder="e.g. client@company.com or test@mailinator.com"
                className="border-zinc-800 bg-zinc-950 text-zinc-100"
              />
            </div>
            <Button
              className="w-full"
              onClick={handleSingleCheck}
              disabled={isSingleChecking || !single.trim()}
            >
              {isSingleChecking ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheck className="mr-2 h-4 w-4" />
              )}
              Verify Deliverability
            </Button>
          </CardContent>
        </Card>

        <Card className="border-zinc-800 bg-zinc-900/60 text-zinc-100">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <FileSpreadsheet className="h-4 w-4 text-sky-400" />
              Bulk Email Verification
            </CardTitle>
            <p className="text-xs text-zinc-500">
              Paste up to {MAX_BULK} addresses (commas or new lines), or upload a sheet.
            </p>
          </CardHeader>
          <CardContent className="space-y-3">
            <textarea
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
              rows={5}
              placeholder={'sales@company.com\nfake@mailinator.com\nhello@gmail.com\ntrash@tempmail.com'}
              className="w-full resize-y rounded-md border border-zinc-800 bg-zinc-950 p-3 text-sm text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-zinc-600"
            />
            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPT}
              className="hidden"
              onChange={(e) => handleFile(e.target.files?.[0])}
            />
            <div className="flex items-center justify-between gap-2">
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
                {parsed.length} unique{tooMany ? ` — over ${MAX_BULK}` : ''}
              </span>
            </div>
            <Button
              className="w-full"
              onClick={handleVerify}
              disabled={isVerifying || parsed.length === 0 || tooMany}
            >
              {isVerifying ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Zap className="mr-2 h-4 w-4" />
              )}
              Run Bulk Verification
            </Button>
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
          </CardContent>
        </Card>
      </div> : null}

      {/* Results */}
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
                    const verdict = verdictFor(r.deliverability, r.reason);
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
                          <ScoreText score={r.score} />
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

      {/* Recent history */}
      {history.length > 0 && (
        <Card className="border-zinc-800 bg-zinc-900/60 text-zinc-100">
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <CardTitle className="flex items-center gap-2 text-base">
              <Clock className="h-4 w-4 text-zinc-400" />
              Recent Checks
            </CardTitle>
            {canEditVerifier ? <Button
              variant="outline"
              size="sm"
              className="h-8 border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
              onClick={handleClearHistory}
              disabled={isClearing}
            >
              {isClearing ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Trash2 className="mr-1.5 h-3.5 w-3.5" />
              )}
              Clear
            </Button> : null}
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow className="border-zinc-800 hover:bg-transparent">
                  <TableHead className="text-zinc-400">Email</TableHead>
                  <TableHead className="text-zinc-400">Verdict</TableHead>
                  <TableHead className="text-zinc-400">Score</TableHead>
                  <TableHead className="text-zinc-400">Checks</TableHead>
                  <TableHead className="text-zinc-400">Last checked</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {history.map((h) => {
                  const verdict = verdictFor(h.deliverability, h.reason);
                  const Icon = verdict.icon;
                  return (
                    <TableRow key={h.email} className="border-zinc-800">
                      <TableCell className="font-medium text-zinc-100">{h.email}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className={`gap-1 ${verdict.className}`}>
                          <Icon className="h-3 w-3" />
                          {verdict.label}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <ScoreText score={h.score} />
                      </TableCell>
                      <TableCell className="text-zinc-400">{h.checkCount}×</TableCell>
                      <TableCell className="text-zinc-400">{timeAgo(h.lastCheckedAt)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </section>
  );
}

function ScoreText({ score }: { score: number }) {
  return (
    <span
      className={
        score >= 80 ? 'text-emerald-400' : score >= 50 ? 'text-amber-400' : 'text-red-400'
      }
    >
      {score}
    </span>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1.5">
      <div className="text-xs text-zinc-500">{label}</div>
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
