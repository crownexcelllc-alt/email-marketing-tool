/**
 * Extracts email addresses from an uploaded sheet for the Email Verifier.
 *
 * Unlike the contacts importer, this does not care about headers or column
 * layout — it scans every cell and harvests anything that looks like an email.
 * CSV/TSV/TXT are read as plain text; Excel (.xlsx/.xls) is parsed with SheetJS,
 * which is dynamically imported so it only loads when an Excel file is picked.
 */

// Permissive scan pattern (extraction, not strict validation — the server does
// the real validation). Matches an email anywhere inside a cell's text.
const EMAIL_SCAN = /[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;

const EXCEL_EXTENSIONS = ['.xlsx', '.xls', '.xlsm', '.xlsb'];

/** Pulls unique (case-insensitive) emails out of a set of text values. */
function harvest(values: Iterable<string>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    if (!value) continue;
    const matches = value.match(EMAIL_SCAN);
    if (!matches) continue;
    for (const match of matches) {
      const key = match.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(match);
    }
  }
  return out;
}

function isExcelFile(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return EXCEL_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/** Reads an Excel workbook and flattens every cell to a string. */
async function excelCells(file: File): Promise<string[]> {
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const cells: string[] = [];
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      blankrows: false,
      defval: '',
    });
    for (const row of rows) {
      for (const cell of row) {
        if (cell !== null && cell !== undefined && cell !== '') {
          cells.push(String(cell));
        }
      }
    }
  }
  return cells;
}

/** Returns the de-duplicated list of emails found in the file. */
export async function extractEmailsFromFile(file: File): Promise<string[]> {
  if (isExcelFile(file.name)) {
    return harvest(await excelCells(file));
  }
  // CSV / TSV / TXT and anything else text-based.
  const text = await file.text();
  return harvest([text]);
}
