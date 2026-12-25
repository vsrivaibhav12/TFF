// Filtering, sorting, grouping and totals for a sheet. Pure.
import { readAmount, showCell, type CellValue, type SheetColumn } from '@/lib/services/sheet/cells';
import { dayFirstDate } from '@/lib/services/day-first-date';

export const FILTER_OPS = ['has', 'is', 'not', 'blank', 'filled', 'above', 'below', 'any', 'between'] as const;
export type FilterOp = (typeof FILTER_OPS)[number];
export const OP_LABEL: Record<FilterOp, string> = { has: 'contains', is: 'is', not: 'is not', blank: 'is blank', filled: 'is filled in', above: 'is above', below: 'is below', any: 'is any of', between: 'is between' };
/** `values` holds what was ticked for 'any' (as shown, '' for blank), and from and to for 'between'. */
export interface Filter { columnId: string; op: FilterOp; value: string; values?: string[] }
export interface Sort { columnId: string; dir: 'asc' | 'desc' }

/** The ways each kind of column can be filtered. For dates, above is after and below is before. */
export function opsFor(column: Pick<SheetColumn, 'kind'>): FilterOp[] {
  if (column.kind === 'amount' || column.kind === 'date') return ['between', 'above', 'below', 'is', 'blank', 'filled'];
  if (column.kind === 'text' || column.kind === 'reference') return ['has', 'is', 'not', 'blank', 'filled'];
  return ['is', 'not', 'blank', 'filled'];
}

export type ValueOf<R> = (row: R, columnId: string) => CellValue;

function passes(column: SheetColumn, value: CellValue, f: Filter): boolean {
  const blank = value === null || value === '';
  if (f.op === 'blank') return blank;
  if (f.op === 'filled') return !blank;
  if (f.op === 'any') return !f.values?.length || f.values.includes(showCell(column, value));
  if (f.op === 'between') {
    const read = (t: string | undefined) => (column.kind === 'amount' ? readAmount(t ?? '') : dayFirstDate(t ?? ''));
    const [from, to] = [read(f.values?.[0]), read(f.values?.[1])];
    if (from === null && to === null) return true;
    return !blank && (from === null || value! >= from) && (to === null || value! <= to);
  }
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

/** A filter in words, for the button that removes it. */
export function filterText(column: Pick<SheetColumn, 'label' | 'kind'>, f: Filter): string {
  const date = column.kind === 'date';
  if (f.op === 'any') { const l = (f.values ?? []).map((v) => v || 'blank'); return `${column.label}: ${l.slice(0, 2).join(', ')}${l.length > 2 ? ` and ${l.length - 2} more` : ''}`; }
  if (f.op === 'between') { const [a, b] = f.values ?? []; return `${column.label} ${a && b ? `${a} to ${b}` : a ? `from ${a}` : `up to ${b ?? ''}`}`; }
  return `${column.label} ${date && f.op === 'above' ? 'is after' : date && f.op === 'below' ? 'is before' : OP_LABEL[f.op]}${f.value ? ` ${f.value}` : ''}`;
}

/** Each different value a column shows and how many rows have it, for ticking. In the column's own order, blanks last. */
export function tally<R>(rows: R[], column: SheetColumn, valueOf: ValueOf<R>, orderOf: ValueOf<R> = valueOf): Array<{ text: string; count: number }> {
  const seen = new Map<string, { count: number; at: CellValue }>();
  for (const r of rows) {
    const text = showCell(column, valueOf(r, column.id));
    const now = seen.get(text);
    if (now) now.count += 1; else seen.set(text, { count: 1, at: orderOf(r, column.id) });
  }
  const options = new Map((column.kind === 'choice' ? column.options ?? [] : []).map((o, i) => [o.label, i]));
  return [...seen].sort(([a, x], [b, y]) => (a === '' ? 1 : b === '' ? -1 : options.size ? (options.get(a) ?? 999) - (options.get(b) ?? 999) : compare(column, x.at, y.at)))
    .map(([text, { count }]) => ({ text, count }));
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
  /** Settles rows the first sort leaves equal. */
  then?: Sort | null;
  /** What a column sorts by, where that is not what it holds: a period shows 'Sep 2026' and sorts by its month. */
  orderOf?: ValueOf<R>;
}): { rows: R[]; groups: Group<R>[] | null } {
  const { columns, valueOf } = input;
  const orderOf = input.orderOf ?? valueOf;
  const byId = new Map(columns.map((c) => [c.id, c]));
  const q = input.search.trim().toLowerCase();
  const filters = input.filters.filter((f) => byId.has(f.columnId));
  let rows = input.rows.filter((r) =>
    (!q || input.searchIn.some((id) => { const c = byId.get(id); return !!c && showCell(c, valueOf(r, id)).toLowerCase().includes(q); }))
    && filters.every((f) => passes(byId.get(f.columnId)!, valueOf(r, f.columnId), f)));

  for (const sort of [input.then, input.sort]) { // the sort is stable, so the main one goes last
    const sortColumn = sort ? byId.get(sort.columnId) : undefined;
    if (!sort || !sortColumn) continue;
    const sign = sort.dir === 'desc' ? -1 : 1;
    rows = rows.map((r, i) => ({ r, i, v: orderOf(r, sortColumn.id) })).sort((a, b) => {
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
  const first = new Map([...groups.values()].map((g) => [g.key, orderOf(g.rows[0], groupColumn.id)]));
  const place = new Map((groupColumn.kind === 'choice' ? groupColumn.options ?? [] : []).map((o, i) => [o.value, i]));
  // Days read latest first; any other column in its own order, unless the list is sorted the other way by it.
  const way = input.sort?.columnId === groupColumn.id ? (input.sort.dir === 'desc' ? -1 : 1) : groupColumn.kind === 'date' ? -1 : 1;
  const inOrder = (a: Group<R>, b: Group<R>) => way * (place.size ? (place.get(a.key) ?? 999) - (place.get(b.key) ?? 999) : input.orderOf ? compare(groupColumn, first.get(a.key)!, first.get(b.key)!) : 0);
  const list = [...groups.values()].sort((a, b) => (a.key === '' ? 1 : b.key === '' ? -1 : inOrder(a, b) || a.label.localeCompare(b.label, 'en', { numeric: true, sensitivity: 'base' })));
  for (const g of list) g.totals = totalsOf(g.rows, columns, valueOf);
  return { rows: list.flatMap((g) => g.rows), groups: list };
}
