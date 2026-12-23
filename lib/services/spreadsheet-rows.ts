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

/**
 * The first sheet of an uploaded CSV or Excel file as rows of cells, header row first.
 * - CSV cells stay exactly as typed (`raw`). Otherwise SheetJS drops leading zeros,
 *   turns a period such as 2026-10 into a date and reads 11/12/2026 month-first.
 * - Excel date cells come back as YYYY-MM-DD. They are read and written in UTC so the
 *   machine's timezone cannot move the day.
 */
export function readSheetRows(buffer: Uint8Array, fileName?: string): unknown[][] {
  const isCsv = (fileName ?? '').toLowerCase().endsWith('.csv');
  const wb = isCsv
    ? XLSX.read(decodeCsv(buffer), { type: 'string', raw: true })
    : XLSX.read(buffer, { type: 'buffer', cellDates: true });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) return [];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], {
    header: 1, defval: '', blankrows: false, UTC: true,
  });
  return rows.map((row) => row.map((cell) => (
    cell instanceof Date && !Number.isNaN(cell.getTime()) ? cell.toISOString().slice(0, 10) : cell
  )));
}
