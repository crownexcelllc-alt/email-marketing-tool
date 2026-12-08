/**
 * Normalizes an uploaded contacts file to CSV.
 *
 * The contacts importer — the local preview parser, the duplicate check, and
 * the server upload — only understands CSV. People routinely export leads as
 * Excel workbooks (.xlsx/.xls/…), e.g. Google-Maps scrapers like grableads.
 * This converts any Excel file's first worksheet to CSV up front, so the whole
 * pipeline receives identical, clean CSV and the preview counts match exactly
 * what gets imported. Non-Excel files are returned untouched.
 *
 * SheetJS is dynamically imported so it only loads when an Excel file is picked.
 */

const EXCEL_EXTENSIONS = ['.xlsx', '.xls', '.xlsm', '.xlsb'];

export function isExcelFile(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return EXCEL_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/** Swaps an Excel extension for .csv (so the stored/uploaded name is honest). */
function toCsvName(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  const base = dot > 0 ? fileName.slice(0, dot) : fileName;
  return `${base}.csv`;
}

/**
 * Converts an Excel file to a CSV File; returns non-Excel files unchanged.
 * Only the first worksheet is used — contact exports are single-sheet.
 */
export async function toCsvFile(file: File): Promise<File> {
  if (!isExcelFile(file.name)) {
    return file;
  }

  const XLSX = await import('xlsx');
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];

  if (!firstSheetName) {
    // Empty workbook — hand back an empty CSV so downstream shows 0 rows cleanly.
    return new File([''], toCsvName(file.name), { type: 'text/csv' });
  }

  const sheet = workbook.Sheets[firstSheetName];
  const csv = XLSX.utils.sheet_to_csv(sheet, { blankrows: false });

  return new File([csv], toCsvName(file.name), { type: 'text/csv' });
}
