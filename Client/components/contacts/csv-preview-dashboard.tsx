'use client';

import {
  CheckCircle2,
  ChevronDown,
  ChevronsUpDown,
  ChevronUp,
  Copy,
  FileSpreadsheet,
  FileWarning,
  List,
  Loader2,
  Sparkles,
  X,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type {
  CsvPreviewResult,
  ParsedPreviewRow,
  PreviewRowStatus,
} from '@/lib/utils/csv-preview-parser';

// ---------------------------------------------------------------------------
// Visual accents (tints pass through the light-mode remap untouched)
// ---------------------------------------------------------------------------
type Accent = 'zinc' | 'emerald' | 'amber' | 'sky' | 'rose' | 'violet';

const ACCENTS: Record<Accent, { chip: string; ring: string; tint: string }> = {
  zinc: { chip: 'bg-zinc-500/10 text-zinc-600', ring: 'ring-zinc-400', tint: 'bg-zinc-500/5' },
  emerald: {
    chip: 'bg-emerald-500/10 text-emerald-600',
    ring: 'ring-emerald-400',
    tint: 'bg-emerald-500/5',
  },
  amber: { chip: 'bg-amber-500/10 text-amber-600', ring: 'ring-amber-400', tint: 'bg-amber-500/5' },
  sky: { chip: 'bg-sky-500/10 text-sky-600', ring: 'ring-sky-400', tint: 'bg-sky-500/5' },
  rose: { chip: 'bg-rose-500/10 text-rose-600', ring: 'ring-rose-400', tint: 'bg-rose-500/5' },
  violet: {
    chip: 'bg-violet-500/10 text-violet-600',
    ring: 'ring-violet-400',
    tint: 'bg-violet-500/5',
  },
};

// ---------------------------------------------------------------------------
// Status badge
// ---------------------------------------------------------------------------
const STATUS_META: Record<PreviewRowStatus, { label: string; cls: string }> = {
  valid: { label: 'Valid', cls: 'border-emerald-200 bg-emerald-500/10 text-emerald-700' },
  missing_fields: {
    label: 'Missing fields',
    cls: 'border-amber-200 bg-amber-500/10 text-amber-700',
  },
  skipped: { label: 'Skipped', cls: 'border-zinc-200 bg-zinc-500/10 text-zinc-600' },
  duplicate: { label: 'Duplicate', cls: 'border-sky-200 bg-sky-500/10 text-sky-700' },
  rejected: { label: 'Rejected', cls: 'border-rose-200 bg-rose-500/10 text-rose-700' },
};

function StatusBadge({ status }: { status: PreviewRowStatus }) {
  const meta = STATUS_META[status];
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium',
        meta.cls,
      )}
    >
      {meta.label}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
type FilterStatus = PreviewRowStatus | 'all' | 'ready_to_import';
type SortKey = 'rowNumber' | 'name' | 'email' | 'phone' | 'company' | 'category' | 'status';
type SortDir = 'asc' | 'desc';

interface StatTile {
  id: FilterStatus;
  label: string;
  count: number;
  icon: LucideIcon;
  accent: Accent;
}

interface CsvPreviewDashboardProps {
  fileName: string;
  result: CsvPreviewResult;
  isImporting: boolean;
  categories: string[];
  onStartImport: (category?: string, importName?: string, onlyWithEmail?: boolean) => void;
  onCreateCategory: (category: string) => Promise<string>;
  onCancel: () => void;
}

function sortRows(rows: ParsedPreviewRow[], key: SortKey, dir: SortDir): ParsedPreviewRow[] {
  return [...rows].sort((a, b) => {
    const cmp =
      key === 'rowNumber'
        ? a.rowNumber - b.rowNumber
        : String(a[key] ?? '').localeCompare(String(b[key] ?? ''), undefined, {
            sensitivity: 'base',
          });
    return dir === 'asc' ? cmp : -cmp;
  });
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------
export function CsvPreviewDashboard({
  fileName,
  result,
  isImporting,
  categories,
  onStartImport,
  onCreateCategory,
  onCancel,
}: CsvPreviewDashboardProps) {
  const [activeFilter, setActiveFilter] = useState<FilterStatus>('all');
  const [page, setPage] = useState(1);
  const [sortKey, setSortKey] = useState<SortKey>('rowNumber');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [isCreatingCategory, setIsCreatingCategory] = useState(false);
  const [importName, setImportName] = useState(fileName);
  const [onlyWithEmail, setOnlyWithEmail] = useState(false);
  const PAGE_SIZE = 20;

  const importableCount = result.counts.valid + result.counts.missing_fields;
  const emailImportableCount = useMemo(
    () =>
      result.rows.filter(
        (r) => (r.status === 'valid' || r.status === 'missing_fields') && !!r.email,
      ).length,
    [result.rows],
  );
  const effectiveImportable = onlyWithEmail ? emailImportableCount : importableCount;
  const withoutEmailSkipped = importableCount - emailImportableCount;

  const tiles: StatTile[] = [
    { id: 'all', label: 'Total rows', count: result.total, icon: List, accent: 'zinc' },
    { id: 'valid', label: 'Valid', count: result.counts.valid, icon: CheckCircle2, accent: 'emerald' },
    {
      id: 'missing_fields',
      label: 'Missing fields',
      count: result.counts.missing_fields,
      icon: FileWarning,
      accent: 'amber',
    },
    {
      id: 'duplicate',
      label: 'Duplicates',
      count: result.counts.duplicate,
      icon: Copy,
      accent: 'sky',
    },
    { id: 'rejected', label: 'Rejected', count: result.counts.rejected, icon: XCircle, accent: 'rose' },
    {
      id: 'ready_to_import',
      label: 'Ready to import',
      count: importableCount,
      icon: Sparkles,
      accent: 'violet',
    },
  ];

  const filteredRows = useMemo(() => {
    const base =
      activeFilter === 'all'
        ? result.rows
        : activeFilter === 'ready_to_import'
          ? result.rows.filter((r) => r.status === 'valid' || r.status === 'missing_fields')
          : result.rows.filter((r) => r.status === activeFilter);
    return sortRows(base, sortKey, sortDir);
  }, [activeFilter, result.rows, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const pagedRows = filteredRows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const handleCardClick = (id: FilterStatus) => {
    setActiveFilter(id);
    setPage(1);
  };

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
    setPage(1);
  };

  const handleCreateCategory = async () => {
    const name = newCategory.trim();
    if (!name || isCreatingCategory || isImporting) return;

    const existingCategory = categories.find(
      (category) => category.trim().toLocaleLowerCase() === name.toLocaleLowerCase(),
    );
    if (existingCategory) {
      setSelectedCategory(existingCategory);
      setNewCategory('');
      return;
    }

    setIsCreatingCategory(true);
    try {
      const createdCategory = await onCreateCategory(name);
      setSelectedCategory(createdCategory);
      setNewCategory('');
    } catch {
      // The page reports the API error to the user. Keep the entered name so
      // they can correct it or retry.
    } finally {
      setIsCreatingCategory(false);
    }
  };

  const SortIcon = ({ col }: { col: SortKey }) => {
    if (sortKey !== col) return <ChevronsUpDown className="ml-1 inline h-3 w-3 opacity-40" />;
    return sortDir === 'asc' ? (
      <ChevronUp className="ml-1 inline h-3 w-3 text-zinc-600" />
    ) : (
      <ChevronDown className="ml-1 inline h-3 w-3 text-zinc-600" />
    );
  };

  const activeLabel =
    activeFilter === 'all'
      ? 'All rows'
      : (tiles.find((t) => t.id === activeFilter)?.label ?? 'Rows');

  return (
    <div className="flex flex-col gap-5">
      {/* ── Review & import ── */}
      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="text-base">Review &amp; import</CardTitle>
              <p className="mt-1 text-sm text-zinc-600">
                Reviewed locally — nothing is saved until you press{' '}
                <span className="font-medium text-zinc-900">Start import</span>.
              </p>
            </div>
            <span className="inline-flex items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs text-zinc-600">
              <FileSpreadsheet className="h-3.5 w-3.5 text-zinc-500" />
              <span className="max-w-[200px] truncate text-zinc-900">{fileName}</span>
            </span>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          {/* summary line */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-zinc-600">
            <span>
              <span className="font-semibold text-zinc-900">{result.total}</span> total rows
            </span>
            <span className="text-zinc-300">•</span>
            <span>
              <span className="font-semibold text-emerald-600">{effectiveImportable}</span> will be
              imported
            </span>
            {onlyWithEmail && withoutEmailSkipped > 0 && (
              <>
                <span className="text-zinc-300">•</span>
                <span>{withoutEmailSkipped} without email skipped</span>
              </>
            )}
            {result.counts.duplicate > 0 && (
              <>
                <span className="text-zinc-300">•</span>
                <span>{result.counts.duplicate} duplicates skipped</span>
              </>
            )}
            {result.counts.rejected > 0 && (
              <>
                <span className="text-zinc-300">•</span>
                <span>{result.counts.rejected} rejected</span>
              </>
            )}
          </div>

          {/* Email-only toggle */}
          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-zinc-200 bg-zinc-50 p-3">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-zinc-300 accent-emerald-600"
              checked={onlyWithEmail}
              onChange={(e) => setOnlyWithEmail(e.target.checked)}
              disabled={isImporting}
            />
            <span>
              <span className="block text-sm font-medium text-zinc-900">
                Only import contacts that have an email address
              </span>
              <span className="block text-xs text-zinc-600">
                Skips phone/website-only leads.{' '}
                <span className="font-medium text-zinc-900">
                  {emailImportableCount.toLocaleString()}
                </span>{' '}
                of {importableCount.toLocaleString()} importable rows have an email.
              </span>
            </span>
          </label>

          {/* Import settings: keep the primary fields on a shared baseline. */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_minmax(280px,0.8fr)] md:items-end">
            <div className="min-w-0 space-y-1.5">
              <label className="text-xs font-medium text-zinc-600">
                Import name <span className="text-rose-500">*</span>
              </label>
              <Input
                value={importName}
                onChange={(e) => setImportName(e.target.value)}
                disabled={isImporting}
                placeholder="e.g. January Leads"
              />
              <p className="text-xs text-muted-foreground">
                Used to group &amp; find these contacts later.
              </p>
            </div>

            <div className="min-w-0 space-y-1.5">
              <label className="text-xs font-medium text-zinc-600">Category</label>
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                disabled={isImporting}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <option value="">No category</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Category creation and import actions live on their own row. */}
          <div className="flex flex-col gap-4 border-t border-zinc-200 pt-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="w-full space-y-1.5 sm:max-w-md">
              <label className="text-xs font-medium text-zinc-600" htmlFor="new-import-category">
                Create a category
              </label>
              <div className="flex gap-2">
                <Input
                  id="new-import-category"
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      void handleCreateCategory();
                    }
                  }}
                  disabled={isImporting || isCreatingCategory}
                  placeholder="New category name"
                  aria-label="New category name"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void handleCreateCategory()}
                  disabled={!newCategory.trim() || isImporting || isCreatingCategory}
                  className="shrink-0"
                >
                  {isCreatingCategory ? 'Creating…' : 'Create category'}
                </Button>
              </div>
            </div>

            <div className="flex w-full flex-wrap items-center justify-end gap-2 sm:w-auto">
              <Button variant="outline" onClick={onCancel} disabled={isImporting}>
                <X className="mr-1.5 h-4 w-4" />
                Cancel
              </Button>
              <Button
                onClick={() =>
                  onStartImport(
                    selectedCategory || undefined,
                    importName.trim() || fileName,
                    onlyWithEmail,
                  )
                }
                disabled={isImporting || effectiveImportable === 0}
                className="bg-emerald-600 text-white hover:bg-emerald-500"
              >
                {isImporting ? (
                  <>
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                    Importing…
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="mr-1.5 h-4 w-4" />
                    Start import
                  </>
                )}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* ── Stat tiles (click to filter) ── */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {tiles.map((tile) => {
          const isActive = activeFilter === tile.id;
          const a = ACCENTS[tile.accent];
          const Icon = tile.icon;
          return (
            <button
              key={tile.id}
              type="button"
              onClick={() => handleCardClick(tile.id)}
              className={cn(
                'group flex items-center gap-3 rounded-xl border p-4 text-left transition-all',
                isActive
                  ? cn('border-transparent ring-2', a.ring, a.tint)
                  : 'border-zinc-200 bg-white hover:border-zinc-300 hover:bg-zinc-50',
              )}
            >
              <span
                className={cn(
                  'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-transform group-hover:scale-105',
                  a.chip,
                )}
              >
                <Icon className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-2xl font-semibold leading-none tabular-nums text-zinc-900">
                  {tile.count.toLocaleString()}
                </p>
                <p className="mt-1 truncate text-xs text-zinc-600">{tile.label}</p>
              </div>
            </button>
          );
        })}
      </div>

      {/* ── Rows table ── */}
      <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-zinc-900">{activeLabel}</span>
            <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-600">
              {filteredRows.length}
            </span>
          </div>
          {activeFilter !== 'all' && (
            <button
              type="button"
              onClick={() => handleCardClick('all')}
              className="text-xs font-medium text-sky-600 hover:text-sky-700"
            >
              Show all rows
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50">
                {(
                  [
                    { key: 'rowNumber', label: 'Row' },
                    { key: 'name', label: 'Name' },
                    { key: 'email', label: 'Email' },
                    { key: 'phone', label: 'Phone' },
                    { key: 'company', label: 'Company' },
                    { key: 'category', label: 'Category' },
                    { key: 'status', label: 'Status' },
                  ] as { key: SortKey; label: string }[]
                ).map(({ key, label }) => (
                  <th
                    key={key}
                    className="cursor-pointer select-none whitespace-nowrap px-4 py-3 text-left text-xs font-medium text-zinc-600 transition-colors hover:text-zinc-900"
                    onClick={() => handleSort(key)}
                  >
                    {label}
                    <SortIcon col={key} />
                  </th>
                ))}
                <th className="px-4 py-3 text-left text-xs font-medium text-zinc-600">Reason</th>
              </tr>
            </thead>
            <tbody>
              {pagedRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-16 text-center text-sm text-zinc-500">
                    No rows match this filter.
                  </td>
                </tr>
              ) : (
                pagedRows.map((row) => (
                  <tr
                    key={row.rowNumber}
                    className="border-b border-zinc-100 transition-colors last:border-0 hover:bg-zinc-50"
                  >
                    <td className="px-4 py-3 tabular-nums text-zinc-500">#{row.rowNumber}</td>
                    <td className="max-w-[160px] truncate px-4 py-3 font-medium text-zinc-900">
                      {row.name || <span className="text-zinc-400">—</span>}
                    </td>
                    <td className="max-w-[200px] truncate px-4 py-3 text-zinc-700">
                      {row.email || <span className="text-zinc-400">—</span>}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-zinc-700">
                      {row.phone || <span className="text-zinc-400">—</span>}
                    </td>
                    <td className="max-w-[140px] truncate px-4 py-3 text-zinc-600">
                      {row.company || <span className="text-zinc-400">—</span>}
                    </td>
                    <td className="max-w-[120px] truncate px-4 py-3 text-zinc-600">
                      {row.category || <span className="text-zinc-400">—</span>}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={row.status} />
                    </td>
                    <td className="max-w-[220px] px-4 py-3 text-xs text-zinc-500">{row.reason}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-zinc-200 bg-zinc-50/60 px-4 py-3">
            <p className="text-xs text-zinc-600">
              Page {page} of {totalPages} · {filteredRows.length} rows
            </p>
            <div className="flex gap-2">
              <Button
                variant="outline"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                className="h-8 px-3 text-xs"
              >
                Previous
              </Button>
              <Button
                variant="outline"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages}
                className="h-8 px-3 text-xs"
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
