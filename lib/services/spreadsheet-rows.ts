import 'server-only';
import * as XLSX from 'xlsx';

/** CSV is UTF-8, except when Excel saves its plain "CSV" type, which uses the Windows encoding. */
function decodeCsv(buffer: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder('windows-1252').decode(buffer);
  }
}

/** The first sheet of an uploaded CSV or Excel file, or null when there is none. */
function firstSheet(buffer: Uint8Array, fileName?: string): XLSX.WorkSheet | null {
  const isCsv = (fileName ?? '').toLowerCase().endsWith('.csv');
  const wb = isCsv
    ? XLSX.read(decodeCsv(buffer), { type: 'string', raw: true })
    : XLSX.read(buffer, { type: 'buffer', cellDates: true });
  return wb.Sheets[wb.SheetNames[0]] ?? null;
}

const OPTIONS = { header: 1, defval: '', blankrows: false, UTC: true } as const;
const isoCells = (rows: unknown[][]) => rows.map((row) => row.map((cell) => (
  cell instanceof Date && !Number.isNaN(cell.getTime()) ? cell.toISOString().slice(0, 10) : cell
)));

/**
 * The first sheet of an uploaded CSV or Excel file as rows of cells, header row first.
 * - CSV cells stay exactly as typed (`raw`). Otherwise SheetJS drops leading zeros,
 *   turns a period such as 2026-10 into a date and reads 11/12/2026 month-first.
 * - Excel date cells come back as YYYY-MM-DD. They are read and written in UTC so the
 *   machine's timezone cannot move the day.
 */
export function readSheetRows(buffer: Uint8Array, fileName?: string): unknown[][] {
  const sheet = firstSheet(buffer, fileName);
  return sheet ? isoCells(XLSX.utils.sheet_to_json<unknown[]>(sheet, OPTIONS)) : [];
}

/** A cell as stored, and as the person sees it in Excel: a PIN shown as 0123 is stored as the number 123. */
export interface SheetCell { value: unknown; shown: string }

/**
 * Like readSheetRows, keeping what each cell shows. For PINs, passwords, phone numbers and serial numbers.
 * Blank rows are kept, so a position in the result is the row number in Excel.
 */
export function readSheetCells(buffer: Uint8Array, fileName?: string): SheetCell[][] {
  const sheet = firstSheet(buffer, fileName);
  if (!sheet) return [];
  const options = { ...OPTIONS, blankrows: true, range: 0 };
  const values = isoCells(XLSX.utils.sheet_to_json<unknown[]>(sheet, options));
  const shown = XLSX.utils.sheet_to_json<unknown[]>(sheet, { ...options, raw: false });
  return values.map((row, r) => row.map((value, c) => ({ value, shown: String(shown[r]?.[c] ?? '') })));
}
