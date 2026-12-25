// How a person has a sheet laid out: columns, filters, sorting and grouping. Kept in a saved view. Pure.
import { FILTER_OPS, type Filter, type Sort } from '@/lib/services/sheet/arrange';
import type { SheetColumn } from '@/lib/services/sheet/cells';

export interface SheetLayout {
  /** Column ids in order. A column not named here comes after them. */
  order: string[];
  hidden: string[];
  widths: Record<string, number>;
  /** How many columns stay in place when scrolling sideways. */
  frozen: number;
  sort: Sort | null;
  /** A second sort, for the lists. */
  then?: Sort | null;
  filters: Filter[];
  groupBy: string | null;
}
export interface SheetView { id: string; owner_id: string; owner_name: string | null; name: string; layout: SheetLayout; is_shared: boolean; is_default: boolean }

/** What one kind of sheet starts with. */
export interface LayoutRules {
  hidden: readonly string[];
  /** The columns rows can be grouped by. Null: any. */
  groupBy: readonly string[] | null;
  /** Columns that stay hidden until someone asks for them, however many there are, by how their id starts. */
  askFirst?: string;
}
export const ANY_LAYOUT: LayoutRules = { hidden: [], groupBy: null };

export const MIN_WIDTH = 60;
export const MAX_WIDTH = 600;
export const emptyLayout = (rules: LayoutRules): SheetLayout => ({ order: [], hidden: [...rules.hidden], widths: {}, frozen: 1, sort: null, filters: [], groupBy: null });

const ID = /^[a-z0-9_:-]{1,60}$/i;
const ids = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && ID.test(x)))].slice(0, 200) : []);

/** Accepts anything and returns a layout that is safe to use. */
export function normalizeLayout(raw: unknown, rules: LayoutRules): SheetLayout {
  if (!raw || typeof raw !== 'object') return emptyLayout(rules);
  const r = raw as Record<string, any>;
  const widths: Record<string, number> = {};
  if (r.widths && typeof r.widths === 'object') {
    for (const [k, w] of Object.entries(r.widths).slice(0, 200)) if (ID.test(k) && typeof w === 'number' && Number.isFinite(w)) widths[k] = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(w)));
  }
  const filters = (Array.isArray(r.filters) ? r.filters : []).filter((f: any) => f && ID.test(String(f.columnId)) && FILTER_OPS.includes(f.op))
    .slice(0, 20).map((f: any): Filter => ({ columnId: String(f.columnId), op: f.op, value: String(f.value ?? '').slice(0, 200), ...(Array.isArray(f.values) ? { values: f.values.slice(0, 200).map((v: unknown) => String(v ?? '').slice(0, 200)) } : {}) }));
  const sort = (s: any): Sort | null => (s && ID.test(String(s.columnId)) ? { columnId: String(s.columnId), dir: s.dir === 'desc' ? 'desc' : 'asc' } : null);
  return {
    order: ids(r.order), hidden: Array.isArray(r.hidden) ? ids(r.hidden) : [...rules.hidden], widths, filters,
    frozen: Number.isInteger(r.frozen) ? Math.min(5, Math.max(0, r.frozen)) : 1,
    sort: sort(r.sort), ...(sort(r.then) ? { then: sort(r.then) } : {}),
    groupBy: typeof r.groupBy === 'string' && ID.test(r.groupBy) && (rules.groupBy === null || rules.groupBy.includes(r.groupBy)) ? r.groupBy : null,
  };
}

export const asksFirst = (rules: LayoutRules, id: string) => !!rules.askFirst && id.startsWith(rules.askFirst);

/** Every column in the person's order. Those that wait to be asked for stay hidden until they have been given a place. */
export function placeColumns(columns: SheetColumn[], layout: SheetLayout, rules: LayoutRules): Array<SheetColumn & { hidden: boolean }> {
  const place = new Map(layout.order.map((id, i) => [id, i]));
  const hidden = new Set(layout.hidden);
  return columns.map((c, i) => ({ c, i })).sort((a, b) => (place.get(a.c.id) ?? 1000 + a.i) - (place.get(b.c.id) ?? 1000 + b.i))
    .map(({ c }) => ({ ...c, width: layout.widths[c.id] ?? c.width, hidden: hidden.has(c.id) || (asksFirst(rules, c.id) && !place.has(c.id)) }));
}

/** Where a sheet's saved views are kept. A tracker and a register each have columns of their own, so each has its own views. */
export const VIEW_SCOPE = /^(billing|task_sheet|client_sheet|(tracker|register):[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;
