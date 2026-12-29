'use client';

import { ArrowLeft, FileSpreadsheet, BarChart2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { CsvPreviewDashboard } from '@/components/contacts/csv-preview-dashboard';
import { ImportResultsView } from '@/components/contacts/import-results-view';
import { importContacts, getContactCategorySummary, createContactCategory } from '@/lib/api/contacts';
import { HttpClientError } from '@/lib/api/errors';
import { consumePendingImport, clearPendingImport } from '@/lib/utils/csv-import-store';
import { filterCsvToRowsWithEmail } from '@/lib/utils/csv-preview-parser';
import type { ContactsImportResult } from '@/lib/types/contact';
import type { CsvPreviewResult } from '@/lib/utils/csv-preview-parser';

export default function ImportPreviewPage() {
  const router = useRouter();
  const [result, setResult] = useState<CsvPreviewResult | null>(null);
  const [fileName, setFileName] = useState('');
  const [isImporting, setIsImporting] = useState(false);
  const [importResult, setImportResult] = useState<ContactsImportResult | null>(null);
  const [showResults, setShowResults] = useState(false);
  const fileRef = useRef<File | null>(null);
  const [categories, setCategories] = useState<string[]>([]);

  useEffect(() => {
    const loadCategories = async () => {
      try {
        const summary = await getContactCategorySummary();
        setCategories(summary.categories.map((c) => c.category));
      } catch (error) {
        console.error('Failed to load categories:', error);
      }
    };
    void loadCategories();
  }, []);

  useEffect(() => {
    const { file, result: previewResult, fileName: name } = consumePendingImport();

    if (!file || !previewResult) {
      router.replace('/dashboard/contacts');
      return;
    }

    fileRef.current = file;
    setResult(previewResult);
    setFileName(name);
  }, [router]);

  const handleCancel = () => {
    clearPendingImport();
    router.push('/dashboard/contacts');
  };

  const handleCreateCategory = async (categoryName: string): Promise<string> => {
    try {
      const created = await createContactCategory(categoryName);
      setCategories((current) =>
        current.some((category) => category.toLocaleLowerCase() === created.category.toLocaleLowerCase())
          ? current
          : [...current, created.category],
      );
      toast.success('Category created and selected.');
      return created.category;
    } catch (error: unknown) {
      const message =
        error instanceof HttpClientError
          ? error.message
          : error instanceof Error
            ? error.message
            : 'Category could not be created. Please try again.';
      toast.error(message);
      throw error;
    }
  };

  const handleStartImport = async (
    category?: string,
    importName?: string,
    onlyWithEmail?: boolean,
  ) => {
    const file = fileRef.current;
    if (!file) {
      toast.error('No file found. Please re-select your file and try again.');
      return;
    }

    setIsImporting(true);

    toast.info('Starting import — please wait while the server processes the data...');
    try {
      // When "only with email" is on, upload a CSV with just the email rows.
      const fileToUpload = onlyWithEmail ? await filterCsvToRowsWithEmail(file) : file;
      const completed = await importContacts(fileToUpload, category, importName);
      clearPendingImport();

      // Store the result and show the Results button/modal — don't auto-navigate
      setImportResult(completed);
      setShowResults(true);

      toast.success(
        `Import complete — ${completed.created} imported, ${completed.skipped} skipped, ${completed.invalid} rejected`,
      );
    } catch (error: unknown) {
      const message =
        error instanceof HttpClientError
          ? error.message
          : error instanceof Error
            ? error.message
            : 'Import failed. Please try again.';
      toast.error(message);
    } finally {
      setIsImporting(false);
    }
  };

  const handleResultsClose = () => {
    setShowResults(false);
    // Navigate back to contacts so the user sees the updated list
    router.push('/dashboard/contacts');
  };

  if (!result) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-zinc-500">
          <FileSpreadsheet className="h-10 w-10 animate-pulse" />
          <p className="text-sm">Loading import preview…</p>
        </div>
      </div>
    );
  }

  if (showResults && importResult) {
    return (
      <section className="w-full">
        <ImportResultsView
          result={importResult}
          fileName={fileName}
          onClose={handleResultsClose}
        />
      </section>
    );
  }

  return (
    <section className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <Button variant="outline" size="sm" onClick={handleCancel} className="mt-0.5">
            <ArrowLeft className="mr-1.5 h-4 w-4" />
            Back
          </Button>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wide text-zinc-600">
              Preview · nothing imported yet
            </p>
            <h2 className="mt-0.5 flex items-center gap-2 text-base font-semibold text-zinc-900">
              <FileSpreadsheet className="h-4 w-4 text-zinc-500" />
              Import preview
            </h2>
            <p className="text-xs text-zinc-600">
              Review your data locally, then import when it looks right.
            </p>
          </div>
        </div>

        {importResult && (
          <Button
            variant="outline"
            onClick={() => setShowResults(true)}
            className="border-emerald-200 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20"
          >
            <BarChart2 className="mr-1.5 h-4 w-4" />
            View results
          </Button>
        )}
      </div>

      {/* Preview dashboard (still visible after import, dimmed) */}
      <div className={importResult ? 'pointer-events-none opacity-50' : ''}>
        <CsvPreviewDashboard
          fileName={fileName}
          result={result}
          isImporting={isImporting}
          categories={categories}
          onCreateCategory={handleCreateCategory}
          onStartImport={(category, importName, onlyWithEmail) =>
            void handleStartImport(category, importName, onlyWithEmail)
          }
          onCancel={handleCancel}
        />
      </div>

    </section>
  );
}
