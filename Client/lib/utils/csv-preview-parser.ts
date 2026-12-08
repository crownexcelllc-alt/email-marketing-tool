/**
 * Client-side CSV preview parser.
 * Mirrors the column aliases used by the server (contacts-import.service.ts)
 * and classifies each row so the Import Preview Dashboard can show stats.
 */

export type PreviewRowStatus =
  | 'valid'          // Has Name and Email + all common optional fields
  | 'missing_fields' // Has Name and Email but missing some optional fields
  | 'skipped'        // All key fields blank (genuinely empty row)
  | 'duplicate'      // Email already seen in this file
  | 'rejected';      // Missing Name or Email (mandatory fields)

export interface ParsedPreviewRow {
  rowNumber: number;
  name: string;
  email: string;
  phone: string;
  company: string;
  category: string;
  status: PreviewRowStatus;
  reason: string;
  /** Raw cell values keyed by header name */
  raw: Record<string, string>;
}

export interface CsvPreviewResult {
  rows: ParsedPreviewRow[];
  total: number;
  counts: {
    valid: number;
    missing_fields: number;
    skipped: number;
    duplicate: number;
    rejected: number;
  };
}

// ---------------------------------------------------------------------------
// Minimal CSV tokenizer (handles quoted fields, CRLF and LF line endings)
// ---------------------------------------------------------------------------
function tokenizeCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  let i = 0;

  // Normalize BOM
  const content = text.startsWith('\uFEFF') ? text.slice(1) : text;

  while (i < content.length) {
    const ch = content[i];

    if (inQuotes) {
      if (ch === '"') {
        if (content[i + 1] === '"') {
          // Escaped quote
          cell += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      cell += ch;
      i++;
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
      i++;
      continue;
    }

    if (ch === ',') {
      row.push(cell.trim());
      cell = '';
      i++;
      continue;
    }

    if (ch === '\r' && content[i + 1] === '\n') {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
      i += 2;
      continue;
    }

    if (ch === '\n') {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
      i++;
      continue;
    }

    cell += ch;
    i++;
  }

  // Push the last cell / row
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    rows.push(row);
  }

  return rows;
}

// ---------------------------------------------------------------------------
// Column alias resolution — mirrors the server's ContactsImportService
// ---------------------------------------------------------------------------
const NAME_KEYS = [
  'fullname', 'full_name', 'contact name', 'contactname', 'name',
  'firstname', 'first_name', 'lastname', 'last_name', 'first', 'last'
];
const EMAIL_KEYS = ['email', 'email address', 'email_address', 'e-mail', 'mail', 'emailaddress'];
const PHONE_KEYS = [
  'mobile', 'mobile number', 'mobile_number', 'telephone', 'phone', 'phone number', 'phone_number', 
  'additional number', 'additional_number', 'additionalnumber', 'tel', 'cell'
];
const COMPANY_KEYS = ['company', 'organization', 'org', 'business'];
const CATEGORY_KEYS = ['category', 'categories', 'group', 'groups', 'type'];

function resolveValue(record: Record<string, string>, keys: string[]): string {
  for (const key of keys) {
    const val = record[key.toLowerCase()];
    if (val && val.trim().length > 0) {
      const trimmed = val.trim();
      if (trimmed === '-' || trimmed.toLowerCase() === 'n/a') continue;
      return trimmed;
    }
  }
  return '';
}

// ---------------------------------------------------------------------------
// Row classifier
// ---------------------------------------------------------------------------
function classifyRow(
  rowNumber: number,
  record: Record<string, string>,
  isDuplicate: boolean = false,
  isServerDuplicate: boolean = false,
): ParsedPreviewRow {
  const name = resolveValue(record, NAME_KEYS);
  const email = resolveValue(record, EMAIL_KEYS);
  const phone = resolveValue(record, PHONE_KEYS);
  const company = resolveValue(record, COMPANY_KEYS);
  const category = resolveValue(record, CATEGORY_KEYS);

  const hasEmail = !!email;
  const hasIdentifier = !!(name || company || email || phone);
  const isBlank = !hasIdentifier;

  let status: PreviewRowStatus;
  let reason: string;

  if (isBlank) {
    status = 'skipped';
    reason = 'Row is empty';
  } else if (hasEmail && isDuplicate) {
    status = 'duplicate';
    reason = 'Duplicate email';
  } else if (hasEmail && isServerDuplicate) {
    status = 'duplicate';
    reason = 'Contact already exists';
  } else {
    // Importable as long as there's an identifier (name / company / phone / email).
    // Email-less leads (e.g. maps scrapes: phone + website only) are kept, not rejected.
    const isMissingOptional = !hasEmail || !phone || !company || !category || !name;
    if (isMissingOptional) {
      status = 'missing_fields';
      reason = hasEmail ? 'Missing optional fields' : 'No email (phone/website lead)';
    } else {
      status = 'valid';
      reason = 'Ready to import';
    }
  }

  return {
    rowNumber,
    name: name,
    email,
    phone,
    company,
    category,
    status,
    reason,
    raw: record,
  };
}

// ---------------------------------------------------------------------------
// Main parse function
// ---------------------------------------------------------------------------
export async function parseCsvForPreview(
  file: File,
  serverExistingEmails: string[] = [],
): Promise<CsvPreviewResult> {
  const text = await file.text();
  const allRows = tokenizeCsv(text);

  if (allRows.length < 2) {
    return {
      rows: [],
      total: 0,
    counts: { valid: 0, missing_fields: 0, skipped: 0, duplicate: 0, rejected: 0 },
    };
  }

  // First row = headers
  const headers = allRows[0].map((h) => h.toLowerCase().trim());
  const dataRows = allRows.slice(1);

  const parsedRows: ParsedPreviewRow[] = [];
  const counts = { valid: 0, missing_fields: 0, skipped: 0, duplicate: 0, rejected: 0 };
  const seenEmails = new Set<string>();
  const serverEmailsSet = new Set(serverExistingEmails.map((e) => e.toLowerCase()));

  dataRows.forEach((cells, index) => {
    // Build record object keyed by lowercase header
    const record: Record<string, string> = {};
    headers.forEach((header, col) => {
      record[header] = cells[col]?.trim() ?? '';
    });

    // Skip empty lines, matching the server's skip_empty_lines: true behaviour
    const name = resolveValue(record, NAME_KEYS);
    const email = resolveValue(record, EMAIL_KEYS);
    const phone = resolveValue(record, PHONE_KEYS);
    const company = resolveValue(record, COMPANY_KEYS);
    const hasIdentifier = !!(name || company || email || phone);
    if (!hasIdentifier) {
      return;
    }

    const emailLower = email.toLowerCase();
    const isDuplicate = emailLower ? seenEmails.has(emailLower) : false;
    const isServerDuplicate = emailLower ? serverEmailsSet.has(emailLower) : false;
    
    if (emailLower && !isDuplicate) {
      seenEmails.add(emailLower);
    }

    const row = classifyRow(index + 2, record, isDuplicate, isServerDuplicate); // rowNumber starts at 2 (1 = header)
    parsedRows.push(row);
    counts[row.status] += 1;
  });

  return {
    rows: parsedRows,
    total: parsedRows.length,
    counts,
  };
}

/**
 * Quick pass to extract all emails from a CSV for server-side duplicate checking.
 */
export async function extractEmailsFromCsv(file: File): Promise<string[]> {
  const text = await file.text();
  const allRows = tokenizeCsv(text);

  if (allRows.length < 2) return [];

  const headers = allRows[0].map((h) => h.toLowerCase().trim());
  const dataRows = allRows.slice(1);
  const emails: string[] = [];

  dataRows.forEach((cells) => {
    const record: Record<string, string> = {};
    headers.forEach((header, col) => {
      record[header] = cells[col]?.trim() ?? '';
    });
    const email = resolveValue(record, EMAIL_KEYS);
    if (email) emails.push(email);
  });

  return Array.from(new Set(emails));
}

// ---------------------------------------------------------------------------
// Email-only filter — rebuilds the CSV keeping only rows that have an email
// ---------------------------------------------------------------------------
function escapeCsvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/**
 * Returns a new CSV File containing only the data rows whose email column is
 * non-empty — used when the user chooses "only import contacts with an email".
 * The header row and every column are preserved verbatim. If the file has no
 * recognisable email column, only the header is kept (nothing to import).
 */
export async function filterCsvToRowsWithEmail(file: File): Promise<File> {
  const text = await file.text();
  const rows = tokenizeCsv(text);
  if (rows.length < 2) return file;

  const headers = rows[0];
  const emailCol = headers.findIndex((h) => EMAIL_KEYS.includes(h.toLowerCase().trim()));

  const kept: string[][] = [headers];
  if (emailCol !== -1) {
    for (let i = 1; i < rows.length; i += 1) {
      const cell = (rows[i][emailCol] ?? '').trim();
      if (cell && cell !== '-' && cell.toLowerCase() !== 'n/a') {
        kept.push(rows[i]);
      }
    }
  }

  const csv = kept.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
  const name = `${file.name.replace(/\.csv$/i, '')}-with-email.csv`;
  return new File([csv], name, { type: 'text/csv' });
}
