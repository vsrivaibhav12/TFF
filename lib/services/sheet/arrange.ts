// Filtering, sorting, grouping and totals for a sheet. Pure.
import { readAmount, showCell, type CellValue, type SheetColumn } from '@/lib/services/sheet/cells';
import { dayFirstDate } from '@/lib/services/day-first-date';

export const FILTER_OPS = ['has', 'is', 'not', 'blank', 'filled', 'above', 'below'] as const;
export type FilterOp = (typeof FILTER_OPS)[number];
export const OP_LABEL: Record<FilterOp, string> = { has: 'contains', is: 'is', not: 'is not', blank: 'is blank', filled: 'is filled in', above: 'is above', below: 'is below' };
export interface Filter { columnId: string; op: FilterOp; value: string }
export interface Sort { columnId: string; dir: 'asc' | 'desc' }

/** The ways each kind of column can be filtered. For dates, above is after and below is before. */
export function opsFor(column: Pick<SheetColumn, 'kind'>): FilterOp[] {
  if (column.kind === 'amount' || column.kind === 'date') return ['above', 'below', 'is', 'blank', 'filled'];
  if (column.kind === 'text' || column.kind === 'reference') return ['has', 'is', 'not', 'blank', 'filled'];
  return ['is', 'not', 'blank', 'filled'];
}

export type ValueOf<R> = (row: R, columnId: string) => CellValue;

function passes(column: SheetColumn, value: CellValue, f: Filter): boolean {
  const blank = value === null || value === '';
  if (f.op === 'blank') return blank;
  if (f.op === 'filled') return !blank;
  const want = f.value.trim();
  if (want === '') return true; // a filter still being typed hides nothing
  if (column.kind === 'amount' || column.kind === 'date') {
    const w = column.kind === 'amount' ? readAmount(want) : dayFirstDate(want);
    if (w === null) return true;
    if (blank) return false;
    return f.op === 'above' ? value! > w : f.op === 'below' ? value! < w : value === w;
  }
  const shown = showCell(column, value).toLowerCase();
  const w = want.toLowerCase();
  if (f.op === 'has') return shown.includes(w);
  const same = shown === w || String(value ?? '').toLowerCase() === w;
  return f.op === 'not' ? !same : same;
}

function compare(column: SheetColumn, a: CellValue, b: CellValue): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (column.kind === 'date') return String(a).localeCompare(String(b));
  return showCell(column, a).localeCompare(showCell(column, b), 'en', { numeric: true, sensitivity: 'base' });
}

export interface Group<R> { key: string; label: string; rows: R[]; totals: Record<string, number> }

export function totalsOf<R>(rows: R[], columns: SheetColumn[], valueOf: ValueOf<R>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of columns) {
    if (!c.total) continue;
    // In paise, so that a long column adds up exactly.
    out[c.id] = rows.reduce((s, r) => { const v = valueOf(r, c.id); return s + (typeof v === 'number' ? Math.round(v * 100) : 0); }, 0) / 100;
  }
  return out;
}

export function arrange<R extends { id: string }>(input: {
  rows: R[]; columns: SheetColumn[]; valueOf: ValueOf<R>; search: string; searchIn: string[]; filters: Filter[]; sort: Sort | null; groupBy: string | null;
}): { rows: R[]; groups: Group<R>[] | null } {
  const { columns, valueOf } = input;
  const byId = new Map(columns.map((c) => [c.id, c]));
  const q = input.search.trim().toLowerCase();
  const filters = input.filters.filter((f) => byId.has(f.columnId));
  let rows = input.rows.filter((r) =>
    (!q || input.searchIn.some((id) => { const c = byId.get(id); return !!c && showCell(c, valueOf(r, id)).toLowerCase().includes(q); }))
    && filters.every((f) => passes(byId.get(f.columnId)!, valueOf(r, f.columnId), f)));

  const sortColumn = input.sort ? byId.get(input.sort.columnId) : undefined;
  if (sortColumn) {
    const sign = input.sort!.dir === 'desc' ? -1 : 1;
    rows = rows.map((r, i) => ({ r, i, v: valueOf(r, sortColumn.id) })).sort((a, b) => {
      const ab = a.v === null || a.v === '';
      const bb = b.v === null || b.v === '';
      if (ab || bb) return ab === bb ? a.i - b.i : ab ? 1 : -1; // blanks last either way, as in Excel
      return sign * compare(sortColumn, a.v, b.v) || a.i - b.i;
    }).map((x) => x.r);
  }

  const groupColumn = input.groupBy ? byId.get(input.groupBy) : undefined;
  if (!groupColumn) return { rows, groups: null };
  const groups = new Map<string, Group<R>>();
  for (const r of rows) {
    const v = valueOf(r, groupColumn.id);
    const key = String(v ?? '');
    if (!groups.has(key)) groups.set(key, { key, label: showCell(groupColumn, v) || `No ${groupColumn.label.toLowerCase()}`, rows: [], totals: {} });
    groups.get(key)!.rows.push(r);
  }
  const list = [...groups.values()].sort((a, b) => (a.key === '' ? 1 : b.key === '' ? -1 : a.label.localeCompare(b.label, 'en', { numeric: true, sensitivity: 'base' })));
  for (const g of list) g.totals = totalsOf(g.rows, columns, valueOf);
  return { rows: list.flatMap((g) => g.rows), groups: list };
}
