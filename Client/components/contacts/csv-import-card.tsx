'use client';

import { Download, Eye, Loader2, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { parseCsvForPreview, extractEmailsFromCsv } from '@/lib/utils/csv-preview-parser';
import type { CsvPreviewResult } from '@/lib/utils/csv-preview-parser';
import { toCsvFile } from '@/lib/utils/sheet-to-csv';
import { checkContactsDuplicates } from '@/lib/api/contacts';

interface CsvImportCardProps {
  /** Called once the CSV is parsed. Parent handles navigation to the preview page. */
  onPreview: (file: File, result: CsvPreviewResult) => void;
}

export function CsvImportCard({ onPreview }: CsvImportCardProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isParsing, setIsParsing] = useState(false);

  const handlePreviewClick = async () => {
    if (!selectedFile) return;

    setIsParsing(true);
    try {
      // 0. Normalize Excel (.xlsx/.xls) → CSV so the preview, the duplicate
      //    check, and the server upload all receive identical clean CSV.
      const workingFile = await toCsvFile(selectedFile);

      // 1. Extract emails and check duplicates on server
      const emailsInFile = await extractEmailsFromCsv(workingFile);
      const serverDuplicates = await checkContactsDuplicates(emailsInFile);

      // 2. Parse the CSV with the knowledge of which ones already exist
      const result = await parseCsvForPreview(workingFile, serverDuplicates);
      onPreview(workingFile, result);

      // Reset UI — the parent will navigate away
      setSelectedFile(null);
      if (inputRef.current) {
        inputRef.current.value = '';
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Could not read that file. Please try again.';
      toast.error(`Import preview failed: ${message}`);
    } finally {
      setIsParsing(false);
    }
  };

  return (
    <Card className="border-zinc-800 bg-zinc-900/60 text-zinc-100">
      <CardHeader>
        <CardTitle className="text-base">CSV / Excel Import</CardTitle>
        <CardDescription className="text-zinc-400">
          Upload contacts in bulk from a CSV or Excel (.xlsx) file. Any column layout works —
          recognised fields (name, email, phone, company, category, city, source…) are mapped
          automatically and every other column is kept on the contact. Email is optional, so
          phone/website-only leads import too.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-col gap-3 items-start w-full sm:max-w-md">
          <div className="flex items-center gap-2 w-full">
            <input
              ref={inputRef}
              type="file"
              accept=".csv,text/csv,.xlsx,.xls,.xlsm,.xlsb,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="block w-full text-sm text-zinc-400 file:mr-4 file:rounded-md file:border-0 file:bg-zinc-800 file:px-3 file:py-2 file:text-sm file:font-medium file:text-zinc-100 hover:file:bg-zinc-700"
              onChange={(event) => setSelectedFile(event.target.files?.[0] ?? null)}
            />
            {selectedFile && (
              <Button
                type="button"
                variant="secondary"
                size="icon"
                className="h-8 w-8 shrink-0"
                onClick={() => {
                  setSelectedFile(null);
                  if (inputRef.current) {
                    inputRef.current.value = '';
                  }
                }}
                title="Clear selected file"
                aria-label="Clear selected file"
              >
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>
          <Button
            type="button"
            className="w-full sm:w-auto gap-2 bg-black hover:bg-black text-white hover:text-white"
            disabled={!selectedFile || isParsing}
            onClick={() => void handlePreviewClick()}
          >
            {isParsing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Analysing…
              </>
            ) : (
              <>
                <Eye className="h-4 w-4" />
                Preview Import
              </>
            )}
          </Button>
        </div>
        <Button type="button" variant="outline" className="w-full sm:w-auto" asChild>
          <a href="/contacts-import-template.csv" download>
            <Download className="mr-2 h-4 w-4" />
            Download Template
          </a>
        </Button>
      </CardContent>
    </Card>
  );
}
