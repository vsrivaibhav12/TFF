// How one of the portal's lists is laid out: what the page starts with, and what a person has changed since. Pure.
import type { SheetColumn } from '@/lib/services/sheet/cells';
import type { SheetLayout } from '@/lib/services/sheet/layout';
import type { TableLayout } from '@/lib/services/saved-views';

export type Density = 'compact' | 'comfortable';
export interface ListColumn extends Omit<SheetColumn, 'locked'> {
  /** Hidden until someone asks for it. */
  off?: boolean;
  /** Always shown. */
  fixed?: boolean;
  /** Takes up the room that is left over, until someone sets its width. */
  grow?: boolean;
  /** Whether rows can be grouped by it. Amounts and dates cannot unless this says so. */
  group?: boolean;
  /** Shown with a rupee sign. */
  money?: boolean;
  /** An amount held in minutes and shown as hours and minutes. */
  time?: boolean;
  /** Left off the cards on a phone. */
  wide?: boolean;
  /** What an amount is counted in, such as hours. */
  hint?: string;
  /** A second line under its heading, such as how much of it is done. */
  note?: string;
  /** Tinted, to pick out the current one. */
  mark?: boolean;
  /** Its heading does nothing: a column of buttons. */
  plain?: boolean;
}
export interface ListLayout extends SheetLayout { then: SheetLayout['sort']; density: Density }
export type ListStart = Partial<Pick<ListLayout, 'sort' | 'groupBy' | 'density'>>;

/** The tick box and the buttons at the end of a row are not columns of a layout, though old saved ones name them. */
const NOT_COLUMNS = new Set(['select', 'actions']);

export function toLayout(saved: TableLayout, columns: ListColumn[], start: ListStart = {}): ListLayout {
  const l = saved.list;
  const known = new Set(columns.map((c) => c.id));
  return {
    order: saved.order.filter((id) => !NOT_COLUMNS.has(id)),
    hidden: columns.filter((c) => !c.fixed && !(saved.visible[c.id] ?? !c.off)).map((c) => c.id),
    widths: l?.widths ?? {},
    // Lists start with nothing frozen; an old layout does not say.
    frozen: l?.frozen ?? 0,
    sort: l ? l.sort : start.sort ?? null,
    then: l?.then ?? null,
    // A filter on a column this list no longer has would hide rows with nothing to show why.
    filters: (l?.filters ?? []).filter((f) => known.has(f.columnId)),
    groupBy: l ? (l.groupBy && known.has(l.groupBy) ? l.groupBy : null) : start.groupBy ?? null,
    density: saved.density ?? start.density ?? 'compact',
  };
}

export function fromLayout(layout: ListLayout, columns: ListColumn[]): TableLayout {
  const hidden = new Set(layout.hidden);
  const { widths, sort, then, filters, groupBy, frozen, density } = layout;
  return { order: layout.order, visible: Object.fromEntries(columns.map((c) => [c.id, !hidden.has(c.id)])), density, list: { widths, sort, then, filters, groupBy, frozen } };
}

/** A click on a heading: first A to Z, then Z to A. With Shift it settles ties in the sort there already is. */
export function sortBy(layout: Pick<ListLayout, 'sort' | 'then'>, columnId: string, shift: boolean): Pick<ListLayout, 'sort' | 'then'> {
  const flip = (dir: 'asc' | 'desc') => (dir === 'asc' ? 'desc' as const : 'asc' as const);
  if (shift && layout.sort && layout.sort.columnId !== columnId) {
    return { sort: layout.sort, then: { columnId, dir: layout.then?.columnId === columnId ? flip(layout.then.dir) : 'asc' } };
  }
  return { sort: { columnId, dir: layout.sort?.columnId === columnId ? flip(layout.sort.dir) : 'asc' }, then: layout.then?.columnId === columnId ? null : layout.then };
}

export const canGroupBy = (c: ListColumn) => c.group ?? (c.kind !== 'amount' && c.kind !== 'date' && c.kind !== 'action' && c.kind !== 'reference');

/** Widths in pixels. Room left over goes to the columns that grow and that nobody has set a width for. */
export function fitWidths(columns: ListColumn[], set: Record<string, number>, room: number): number[] {
  const widths = columns.map((c) => set[c.id] ?? c.width);
  const spare = room - widths.reduce((a, b) => a + b, 0);
  const growing = columns.map((c) => !!c.grow && set[c.id] === undefined);
  const total = widths.reduce((a, w, i) => a + (growing[i] ? w : 0), 0);
  if (spare <= 0 || total === 0) return widths;
  return widths.map((w, i) => (growing[i] ? w + Math.floor((spare * w) / total) : w));
}
