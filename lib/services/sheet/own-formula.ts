// A formula somebody typed for a column of the firm's own, checked and ready to keep. Shared by every sheet that has them. Pure.
import { ServiceError } from '@/lib/actions/result';
import type { CellValue, SheetColumn } from '@/lib/services/sheet/cells';
import { formulaProblem, FormulaError, readFormulas, toStored, workOut, type Worked } from '@/lib/services/sheet/formula';

export interface FormulaColumn { id: string; name: string; formula: string | null; is_archived: boolean }

/** Columns a formula may use: amounts and dates. */
export const usableInFormulas = (columns: SheetColumn[]) => columns.filter((c) => c.kind === 'amount' || c.kind === 'date');

/** `all` is every column of the sheet but this one. Their names are taken, so a formula is never unclear. */
export function checkOwnColumn(id: string | null, columnName: string, typed: string | null, columns: FormulaColumn[], all: SheetColumn[]): string | null {
  if (all.some((c) => c.label.toLowerCase() === columnName.toLowerCase())) throw new ServiceError('The sheet already has a column with this name', 'DUPLICATE');
  if (typed === null) return null;
  const usable = usableInFormulas(all);
  try {
    const stored = toStored(typed, usable);
    if (stored.length > 500) throw new FormulaError('This formula is too long');
    const problem = formulaProblem(id, stored, new Set(usable.map((c) => c.id)), new Map(columns.filter((c) => c.formula && !c.is_archived && c.id !== id).map((c) => [c.id, c.formula!])));
    if (problem) throw new FormulaError(problem);
    return stored;
  } catch (e) {
    if (e instanceof FormulaError) throw new ServiceError(e.message, 'VALIDATION');
    throw e;
  }
}

/** What a cell holds. Calculated columns are worked out once for each row, and again only when the row changes. */
export function makeValueOf<R extends { values: Record<string, CellValue> }>(custom: FormulaColumn[], today: string): (row: R, columnId: string) => CellValue {
  const formulas = readFormulas(new Map(custom.filter((c) => c.formula && !c.is_archived).map((c) => [c.id, c.formula!])));
  const worked = new WeakMap<R, Map<string, Worked>>();
  return (row, columnId) => {
    if (!formulas.has(columnId)) return row.values[columnId] ?? null;
    let w = worked.get(row);
    if (!w) { w = workOut(formulas, (id) => row.values[id] ?? null, today); worked.set(row, w); }
    const v = w.get(columnId)!;
    return 'error' in v ? `Error: ${v.error}` : v.value;
  };
}
