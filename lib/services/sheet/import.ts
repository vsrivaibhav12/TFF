// Bringing an Excel file into a sheet: finding the row each line is about. It never creates a row. Pure.
import { readCell, type CellValue, type SheetColumn } from '@/lib/services/sheet/cells';
import type { PlannedCell } from '@/lib/services/sheet/clipboard';
import { refusalOf, type SheetRecord } from '@/lib/services/sheet/rows';

export interface ImportPlan { cells: PlannedCell[]; same: number; matched: number; skipped: Array<{ line: number; text: string; why: string }> }

/** How lines find their row: by one column, and by a second when the first is not enough. */
export interface ImportRules {
  key: string;
  also?: string;
  /** What the key and a row are called, for example 'bill number' and 'bill'. */
  keyName: string;
  rowName: string;
  /** Other headings people use for a column, in lower case. */
  aliases?: Record<string, string>;
  /** Said when no row has the key. */
  none: string;
  noneForAlso?: string;
  many: string;
}

export const squash = (v: unknown) => String(v ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Which sheet column each heading in the file looks like, by name. */
export function guessColumns(headings: string[], columns: SheetColumn[], rules: ImportRules): string[] {
  const used = new Set<string>();
  return headings.map((h) => {
    const id = rules.aliases?.[squash(h)] ?? columns.find((c) => squash(c.label) === squash(h))?.id ?? '';
    if (!id || used.has(id)) return '';
    used.add(id);
    return id;
  });
}

/** `mapping[i]` is the sheet column for column i of the file, or '' to leave it out. Blank cells in the file change nothing. */
export function planFile<R extends SheetRecord>(input: { lines: unknown[][]; mapping: string[]; rows: R[]; columns: SheetColumn[]; valueOf: (row: R, columnId: string) => CellValue; rules: ImportRules }): ImportPlan {
  const { lines, mapping, rows, columns, valueOf, rules } = input;
  const keyAt = mapping.indexOf(rules.key);
  const alsoAt = rules.also ? mapping.indexOf(rules.also) : -1;
  const byKey = new Map<string, R[]>();
  for (const r of rows) { const k = squash(valueOf(r, rules.key)); if (k) byKey.set(k, [...(byKey.get(k) ?? []), r]); }
  const byId = new Map(columns.map((c) => [c.id, c]));
  const plan: ImportPlan = { cells: [], same: 0, matched: 0, skipped: [] };
  const seen = new Map<string, number>();

  lines.forEach((cells, i) => {
    const line = i + 2; // as numbered in Excel, below the heading
    if (cells.every((c) => squash(c) === '')) return;
    const key = String(cells[keyAt] ?? '').trim();
    const also = alsoAt >= 0 ? squash(cells[alsoAt]) : '';
    const text = [key, alsoAt >= 0 ? String(cells[alsoAt] ?? '').trim() : ''].filter(Boolean).join(', ') || `No ${rules.keyName}`;
    const skip = (why: string) => { plan.skipped.push({ line, text, why }); };
    if (!key) return skip(`The ${rules.keyName} is blank`);
    const found = (byKey.get(squash(key)) ?? []).filter((r) => !also || squash(valueOf(r, rules.also!)) === also);
    if (found.length === 0) return skip(also && rules.noneForAlso ? rules.noneForAlso : rules.none);
    if (found.length > 1) return skip(rules.many);
    const row = found[0];
    if (seen.has(row.id)) return skip(`The same ${rules.rowName} is on line ${seen.get(row.id)}`);
    seen.set(row.id, line);
    plan.matched += 1;
    mapping.forEach((columnId, c) => {
      const column = byId.get(columnId);
      const raw = String(cells[c] ?? '').trim();
      if (!column || c === keyAt || c === alsoAt || raw === '') return;
      const read = readCell(column, raw);
      if (read.ok && read.value === valueOf(row, columnId)) { plan.same += 1; return; }
      const error = refusalOf(row, column) ?? (read.ok ? undefined : read.error);
      plan.cells.push({ rowId: row.id, columnId, value: read.ok && !error ? read.value : null, text: raw, ...(error ? { error } : {}) });
    });
  });
  return plan;
}
