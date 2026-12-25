'use client';

import * as React from 'react';
import { defaultRangeExtractor, useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, ArrowUp, ChevronDown, Filter as FilterIcon, PanelRightOpen } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { plainCell, readCell, safeForExcel, showAmount, showCell, type CellValue, type SheetColumn } from '@/lib/services/sheet/cells';
import { MAX_PASTE_ROWS, parseClipboard, toClipboard, type Box } from '@/lib/services/sheet/clipboard';
import { lockOf, refusalOf, type SheetRecord } from '@/lib/services/sheet/rows';
import type { Group, Sort } from '@/lib/services/sheet/arrange';

// A sheet that works like Excel. It knows about cells and nothing about what the rows are: whoever uses it says what a
// cell holds, saves what was typed and decides what a paste does.

export interface CellEdit { rowId: string; columnId: string; value: CellValue }
export interface Selection { anchor: { r: number; c: number }; focus: { r: number; c: number } }
export const boxOf = (s: Selection): Box => ({
  top: Math.min(s.anchor.r, s.focus.r), bottom: Math.max(s.anchor.r, s.focus.r), left: Math.min(s.anchor.c, s.focus.c), right: Math.max(s.anchor.c, s.focus.c),
});
export const cellKey = (rowId: string, columnId: string) => `${rowId}\u0000${columnId}`;

interface Props<R extends SheetRecord> {
  label: string;
  /** What one row is, for messages. */
  noun: string;
  columns: SheetColumn[];
  /** How many columns stay in place when scrolling sideways. */
  frozen: number;
  rows: R[];
  groups: Group<R>[] | null;
  totals: Record<string, number>;
  valueOf: (row: R, columnId: string) => CellValue;
  /** What a row is called, for the button that opens it. */
  nameOf: (row: R) => string;
  /** Cells that could not be saved: what was typed, and why. */
  errors: Map<string, { text: string; message: string }>;
  saving: Set<string>;
  sort: Sort | null;
  filtered: Set<string>;
  selection: Selection;
  onSelect: (s: Selection) => void;
  onEdit: (cells: CellEdit[]) => void;
  onPaste: (block: string[][], box: Box) => void;
  onUndo: () => void;
  onOpen: (row: R) => void;
  /** Work an action cell. */
  onAct?: (row: R, column: SheetColumn) => void;
  onDismiss: (rowId: string, columnId: string) => void;
  onResize: (columnId: string, width: number) => void;
  /** What the menu on a column heading holds. */
  menu: (column: SheetColumn, index: number, close: () => void) => React.ReactNode;
  /** Shown at the left of the bar under the sheet. */
  status: string;
  empty: string;
  /** The sheet itself, for whoever has to give the keyboard back to it after a dialog. */
  gridRef: React.RefObject<HTMLDivElement | null>;
}

const ROW = 32;
const HEAD = 34;
const GUTTER = 48;
/** The open cell, by its row and column and not by its place: rows can move while someone is typing. */
type Editing = { rowId: string; columnId: string; text: string; error: string | null };
type Item = { kind: 'group'; group: number } | { kind: 'row'; row: number };
const LISTS = new Set(['choice', 'person', 'yesno']);

export function SheetGrid<R extends SheetRecord>(props: Props<R>) {
  const { columns, rows, groups, valueOf, errors, saving, selection, onSelect, totals } = props;
  const uid = React.useId();
  const box = boxOf(selection);
  const { r: ar, c: ac } = selection.focus;
  const activeRow = rows[ar];
  const activeColumn = columns[ac];
  const scroller = props.gridRef;
  const [editing, setEditing] = React.useState<Editing | null>(null);
  const [menuFor, setMenuFor] = React.useState<string | null>(null);
  const [note, setNote] = React.useState<string | null>(null);
  /** The open cell went away with its row. */
  const [lost, setLost] = React.useState(false);

  // Where each column starts, and what scrolls under the frozen ones.
  const lefts = React.useMemo(() => {
    const at: number[] = [];
    let x = GUTTER;
    for (const c of columns) { at.push(x); x += c.width; }
    return { at, total: x };
  }, [columns]);
  const frozen = Math.min(props.frozen, columns.length);
  const frozenWidth = lefts.at[frozen] ?? lefts.total;

  // Group headings sit between the rows on screen but are not rows: selecting and pasting pass over them.
  const { items, place } = React.useMemo(() => {
    const list: Item[] = [];
    const at: number[] = [];
    let n = 0;
    const add = (count: number) => { for (let i = 0; i < count; i += 1) { at.push(list.length); list.push({ kind: 'row', row: n }); n += 1; } };
    if (groups) groups.forEach((g, i) => { list.push({ kind: 'group', group: i }); add(g.rows.length); });
    else add(rows.length);
    return { items: list, place: at };
  }, [groups, rows.length]);

  const editedRow = React.useMemo(() => (editing ? rows.findIndex((x) => x.id === editing.rowId) : -1), [editing, rows]);
  if (editing && (editedRow === -1 || !columns.some((c) => c.id === editing.columnId))) {
    setEditing(null);
    setLost(true);
  }
  const editedItem = editing ? place[editedRow] : undefined;
  const virtual = useVirtualizer({
    count: items.length, getScrollElement: () => scroller.current, estimateSize: () => ROW, overscan: 10,
    scrollMargin: HEAD, scrollPaddingStart: HEAD, scrollPaddingEnd: ROW + 4,
    // The cell being edited stays on the page even when scrolled away, so nothing typed is lost.
    rangeExtractor: (range) => {
      const list = defaultRangeExtractor(range);
      return editedItem === undefined || list.includes(editedItem) ? list : [...list, editedItem].sort((a, b) => a - b);
    },
  });

  const focusGrid = () => scroller.current?.focus({ preventScroll: true });

  /** The keyboard goes back at once: the menu's own hand-over comes only after it has faded, when a dialog may be open. */
  React.useEffect(() => { if (lost) scroller.current?.focus({ preventScroll: true }); }, [lost]);
  const closeMenu = () => { setMenuFor(null); focusGrid(); };

  function show(r: number, c: number) {
    if (place[r] !== undefined) virtual.scrollToIndex(place[r], { align: 'auto' });
    const el = scroller.current;
    if (!el || c < frozen || !columns[c]) return;
    const left = lefts.at[c];
    const right = left + columns[c].width;
    if (left < el.scrollLeft + frozenWidth) el.scrollLeft = left - frozenWidth;
    else if (right > el.scrollLeft + el.clientWidth) el.scrollLeft = right - el.clientWidth;
  }

  function go(r: number, c: number, extend = false) {
    if (rows.length === 0 || columns.length === 0) return;
    const to = { r: Math.max(0, Math.min(rows.length - 1, r)), c: Math.max(0, Math.min(columns.length - 1, c)) };
    onSelect({ anchor: extend ? selection.anchor : to, focus: to });
    setNote(null);
    setLost(false);
    show(to.r, to.c);
  }

  function startEdit(r: number, c: number, typed?: string) {
    const row = rows[r];
    const column = columns[c];
    if (!row || !column) return;
    const lock = lockOf(row, column);
    if (lock !== null) { setNote(lock); return; }
    if (column.kind === 'action') { onSelect({ anchor: { r, c }, focus: { r, c } }); props.onAct?.(row, column); return; }
    const failed = errors.get(cellKey(row.id, column.id));
    onSelect({ anchor: { r, c }, focus: { r, c } });
    setNote(null);
    setLost(false);
    setEditing({ rowId: row.id, columnId: column.id, text: typed ?? failed?.text ?? plainCell(column, valueOf(row, column.id)), error: null });
  }

  /** Keep what was typed. False when it does not fit the column: the cell stays open and says why. */
  function commit(text: string, leaving = false): boolean {
    if (!editing) return true;
    const row = rows.find((x) => x.id === editing.rowId);
    const column = columns.find((x) => x.id === editing.columnId);
    const read = row && column ? readCell(column, text) : null;
    if (read && !read.ok && !leaving) { setEditing({ ...editing, text, error: read.error }); return false; }
    setEditing(null);
    if (!row || !column || !read) return true;
    if (!read.ok) { setNote(`Not saved. ${read.error}`); return true; }
    if (read.value !== valueOf(row, column.id) || errors.has(cellKey(row.id, column.id))) props.onEdit([{ rowId: row.id, columnId: column.id, value: read.value }]);
    return true;
  }

  const tooMany = () => {
    if (box.bottom - box.top + 1 <= MAX_PASTE_ROWS) return false;
    setNote(`Change up to ${MAX_PASTE_ROWS} rows at a time`);
    return true;
  };

  function clear() {
    if (tooMany()) return;
    const cells: CellEdit[] = [];
    for (let r = box.top; r <= box.bottom && rows[r]; r += 1) for (const c of columns.slice(box.left, box.right + 1)) {
      if (!refusalOf(rows[r], c) && !c.required && valueOf(rows[r], c.id) !== null) cells.push({ rowId: rows[r].id, columnId: c.id, value: null });
    }
    if (cells.length > 0) props.onEdit(cells);
    else setNote((activeRow && activeColumn && (refusalOf(activeRow, activeColumn) ?? (activeColumn.required ? `${activeColumn.label} cannot be blank` : null))) || 'Nothing to clear');
  }

  /** The top row of the selection goes into the rows below it. With one row selected, it takes the row above. */
  function fillDown() {
    if (tooMany()) return;
    const from = box.top === box.bottom ? box.top - 1 : box.top;
    if (!rows[from]) return;
    const cells: CellEdit[] = [];
    for (let c = box.left; c <= box.right; c += 1) {
      const value = valueOf(rows[from], columns[c].id);
      if (value === null && columns[c].required) continue;
      for (let r = from + 1; r <= box.bottom; r += 1) if (!refusalOf(rows[r], columns[c]) && valueOf(rows[r], columns[c].id) !== value) cells.push({ rowId: rows[r].id, columnId: columns[c].id, value });
    }
    if (cells.length > 0) props.onEdit(cells);
    else setNote((activeRow && activeColumn && refusalOf(activeRow, activeColumn)) || 'Nothing to fill');
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.target !== scroller.current || e.nativeEvent.isComposing) return;
    const ctrl = e.ctrlKey || e.metaKey;
    const page = Math.max(1, Math.floor(((scroller.current?.clientHeight ?? 400) - HEAD - ROW) / ROW) - 1);
    const last = { r: rows.length - 1, c: columns.length - 1 };
    const act = (): boolean => {
      if (e.altKey) {
        if (e.key === 'ArrowDown' && activeColumn) { setMenuFor(activeColumn.id); return true; }
        return false;
      }
      if (ctrl) {
        switch (e.key.toLowerCase()) {
          case 'z': if (e.shiftKey) return false; props.onUndo(); return true;
          case 'd': fillDown(); return true;
          case 'a': onSelect({ anchor: { r: 0, c: 0 }, focus: { r: Math.max(0, last.r), c: Math.max(0, last.c) } }); return true;
          case 'home': go(0, 0, e.shiftKey); return true;
          case 'end': go(last.r, last.c, e.shiftKey); return true;
          case 'arrowup': go(0, ac, e.shiftKey); return true;
          case 'arrowdown': go(last.r, ac, e.shiftKey); return true;
          case 'arrowleft': go(ar, 0, e.shiftKey); return true;
          case 'arrowright': go(ar, last.c, e.shiftKey); return true;
          case 'enter': if (activeRow) props.onOpen(activeRow); return true;
          default: return false; // Ctrl+C and Ctrl+V arrive as copy and paste; the rest belongs to the browser and the portal
        }
      }
      switch (e.key) {
        case 'ArrowUp': go(ar - 1, ac, e.shiftKey); return true;
        case 'ArrowDown': go(ar + 1, ac, e.shiftKey); return true;
        case 'ArrowLeft': go(ar, ac - 1, e.shiftKey); return true;
        case 'ArrowRight': go(ar, ac + 1, e.shiftKey); return true;
        case 'PageUp': go(ar - page, ac, e.shiftKey); return true;
        case 'PageDown': go(ar + page, ac, e.shiftKey); return true;
        case 'Home': go(ar, 0, e.shiftKey); return true;
        case 'End': go(ar, last.c, e.shiftKey); return true;
        case 'Tab': {
          // Tab moves along the row and, from its end, out of the sheet, so nobody is caught in it.
          const c = ac + (e.shiftKey ? -1 : 1);
          if (c < 0 || c > last.c) return false;
          go(ar, c);
          return true;
        }
        case 'Enter': if (activeRow && activeColumn && lockOf(activeRow, activeColumn) !== null) props.onOpen(activeRow); else startEdit(ar, ac); return true;
        case 'F2': startEdit(ar, ac); return true;
        case 'Delete': case 'Backspace': clear(); return true;
        case 'Escape':
          if (activeRow && activeColumn && errors.has(cellKey(activeRow.id, activeColumn.id))) { props.onDismiss(activeRow.id, activeColumn.id); return true; }
          if (box.top === box.bottom && box.left === box.right) return false;
          onSelect({ anchor: selection.focus, focus: selection.focus });
          return true;
        default:
          if (e.key.length === 1) { startEdit(ar, ac, e.key); return true; }
          return false;
      }
    };
    // Letters typed here are for the cell, never for the page's own shortcuts.
    if (act()) { e.preventDefault(); e.stopPropagation(); }
  }

  function onCopy(e: React.ClipboardEvent) {
    if (e.target !== scroller.current || rows.length === 0) return;
    const text = rows.slice(box.top, box.bottom + 1).map((row) => columns.slice(box.left, box.right + 1).map((c) => safeForExcel(plainCell(c, valueOf(row, c.id)))));
    e.clipboardData.setData('text/plain', toClipboard(text));
    e.preventDefault();
    const n = (box.bottom - box.top + 1) * (box.right - box.left + 1);
    setNote(`${n} ${n === 1 ? 'cell' : 'cells'} copied`);
  }
  function onPaste(e: React.ClipboardEvent) {
    if (e.target !== scroller.current) return;
    e.preventDefault();
    const block = parseClipboard(e.clipboardData.getData('text/plain'));
    if (block.length > 0 && rows.length > 0) props.onPaste(block, box);
  }

  const cellAt = (t: EventTarget): { r: number; c: number } | null => {
    const el = (t as HTMLElement).closest?.<HTMLElement>('[data-c]');
    return el && scroller.current?.contains(el) ? { r: Number(el.dataset.r), c: Number(el.dataset.c) } : null;
  };
  function onMouseDown(e: React.MouseEvent) {
    if (e.button !== 0 || (e.target as HTMLElement).closest('input, select, button')) return;
    const at = cellAt(e.target);
    if (!at) return;
    e.preventDefault(); // no text selection; an open editor is still left, because focus moves here
    focusGrid();
    onSelect({ anchor: e.shiftKey ? selection.anchor : at, focus: at });
    setNote(null);
    setLost(false);
  }
  function onMouseMove(e: React.MouseEvent) {
    if (e.buttons !== 1 || editing || document.activeElement !== scroller.current) return;
    const at = cellAt(e.target);
    if (at && (at.r !== ar || at.c !== ac)) onSelect({ anchor: selection.anchor, focus: at });
  }

  const sticky = (i: number): React.CSSProperties | undefined => (i < frozen ? { position: 'sticky', left: lefts.at[i], zIndex: 10 } : undefined);
  const edge = (i: number) => i === frozen - 1 && 'border-r-slate-300';
  const failed = activeRow && activeColumn ? errors.get(cellKey(activeRow.id, activeColumn.id)) : undefined;

  // Count and sum of the selected cells, as Excel shows them.
  const picked = React.useMemo(() => {
    const b = boxOf(selection);
    if (b.top === b.bottom && b.left === b.right) return null;
    let filled = 0;
    let sum = 0;
    let numbers = 0;
    for (const row of rows.slice(b.top, b.bottom + 1)) for (const c of columns.slice(b.left, b.right + 1)) {
      const v = valueOf(row, c.id);
      if (v === null || v === '') continue;
      filled += 1;
      if (typeof v === 'number') { numbers += 1; sum += Math.round(v * 100); }
    }
    return `Count ${filled}${numbers ? `, sum ${showAmount(sum / 100)}` : ''}`;
  }, [selection, rows, columns, valueOf]);

  const amounts = (values: Record<string, number>) => columns.map((c, i) => (
    <div key={c.id} style={{ width: c.width, ...sticky(i) }} className={cn('shrink-0 truncate border-r border-transparent bg-inherit px-2 text-right tabular-nums', edge(i))}>
      {c.total ? showAmount(values[c.id] ?? 0) : ''}
    </div>
  ));

  return (
    <div className="tff-card overflow-hidden">
      <div
        ref={scroller} role="grid" tabIndex={0} aria-label={props.label} aria-rowcount={rows.length + 1} aria-colcount={columns.length} aria-multiselectable
        aria-activedescendant={activeRow && !editing ? `${uid}-${ar}-${ac}` : undefined}
        onKeyDown={onKeyDown} onCopy={onCopy} onPaste={onPaste} onMouseDown={onMouseDown} onMouseMove={onMouseMove}
        onDoubleClick={(e) => { const at = cellAt(e.target); if (at && !editing) startEdit(at.r, at.c); }}
        style={{ outline: 'none' }} // the active cell shows where the keyboard is
        className="group/grid relative h-[calc(100dvh-19rem)] min-h-[20rem] select-none overflow-auto bg-white text-[13px]"
      >
        <div role="row" aria-rowindex={1} style={{ width: lefts.total, height: HEAD }} className="sticky top-0 z-20 flex border-b border-slate-300 bg-slate-50">
          <div style={{ width: GUTTER }} className="sticky left-0 z-10 shrink-0 border-r border-slate-200 bg-slate-50" />
          {columns.map((c, i) => {
            const sorted = props.sort?.columnId === c.id ? props.sort.dir : null;
            const Arrow = sorted === 'asc' ? ArrowUp : ArrowDown;
            return (
              <div key={c.id} role="columnheader" aria-colindex={i + 1} aria-sort={sorted ? (sorted === 'asc' ? 'ascending' : 'descending') : undefined}
                style={{ width: c.width, ...sticky(i), ...(i < frozen ? {} : { position: 'relative' }) }} className={cn('flex shrink-0 border-r border-slate-200', c.locked ? 'bg-slate-100' : 'bg-white', edge(i))}>
                <Popover open={menuFor === c.id} onOpenChange={(o) => { if (o) setMenuFor(c.id); else closeMenu(); }}>
                  <PopoverTrigger asChild>
                    <button type="button" tabIndex={-1} title={c.locked ? `${c.label}. ${c.why ?? ''}` : c.label} className={cn('flex min-w-0 flex-1 items-center gap-1 px-2 text-left text-xs font-medium hover:bg-slate-200/60', c.locked ? 'text-slate-500' : 'text-slate-900')}>
                      <span className="truncate">{c.label}</span>
                      {sorted && <Arrow className="h-3 w-3 shrink-0 text-teal-700" aria-hidden="true" />}
                      {props.filtered.has(c.id) && <FilterIcon className="h-3 w-3 shrink-0 text-teal-700" aria-label="Filtered" />}
                      <ChevronDown className="ml-auto h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent align="start" className="w-64 p-1.5" onCloseAutoFocus={(e) => e.preventDefault()}>{menuFor === c.id && props.menu(c, i, closeMenu)}</PopoverContent>
                </Popover>
                <Resizer width={c.width} onResize={(w) => props.onResize(c.id, w)} />
              </div>
            );
          })}
        </div>

        <div style={{ height: virtual.getTotalSize(), width: lefts.total }} className="relative">
          {virtual.getVirtualItems().map((v) => {
            const item = items[v.index];
            const style: React.CSSProperties = { position: 'absolute', top: v.start - HEAD, height: ROW, width: lefts.total };
            if (item.kind === 'group') {
              const g = groups![item.group];
              // The name lies over the empty cells; the subtotals stay under their columns.
              return (
                <div key={`g-${g.key}`} role="row" style={style} className="flex items-center border-b border-slate-200 bg-teal-50 font-medium text-slate-900">
                  <div role="gridcell" className="sticky left-0 z-[11] w-0 overflow-visible whitespace-nowrap"><span className="bg-teal-50 px-3 pr-4">{g.label} <span className="font-normal text-slate-500">{g.rows.length}</span></span></div>
                  <div style={{ width: GUTTER }} className="shrink-0" />
                  {amounts(g.totals)}
                </div>
              );
            }
            const r = item.row;
            const row = rows[r];
            const inRow = r >= box.top && r <= box.bottom;
            return (
              <div key={row.id} role="row" aria-rowindex={r + 2} style={style} className="group flex border-b border-slate-100">
                <div role="rowheader" style={{ width: GUTTER }} className={cn('sticky left-0 z-[11] flex shrink-0 items-center justify-center border-r border-slate-200 text-xs tabular-nums', inRow ? 'bg-teal-100 text-teal-900' : 'bg-slate-50 text-slate-500')}>
                  <button type="button" tabIndex={-1} onClick={() => props.onOpen(row)} aria-label={`Open ${props.nameOf(row)}`} title={`Open ${props.nameOf(row)}`} className="flex h-full w-full items-center justify-center gap-0.5 hover:text-teal-700">
                    {r + 1}<PanelRightOpen className="h-3 w-3 text-slate-400" aria-hidden="true" />
                  </button>
                </div>
                {columns.map((c, i) => {
                  const active = r === ar && i === ac;
                  const selected = inRow && i >= box.left && i <= box.right;
                  const key = cellKey(row.id, c.id);
                  const bad = errors.get(key);
                  const text = bad ? bad.text : showCell(c, valueOf(row, c.id));
                  const lock = lockOf(row, c);
                  const open = editing?.rowId === row.id && editing.columnId === c.id;
                  return (
                    <div key={c.id} id={`${uid}-${r}-${i}`} role="gridcell" aria-colindex={i + 1} aria-selected={selected} aria-readonly={lock !== null || undefined} aria-invalid={bad ? true : undefined}
                      data-r={r} data-c={i} title={bad ? bad.message : text.length > 18 ? text : lock !== null && !c.locked ? lock : undefined} style={{ width: c.width, ...sticky(i), ...(open ? { overflow: 'visible', zIndex: 12, position: i < frozen ? 'sticky' : 'relative' } : {}) }}
                      className={cn('shrink-0 truncate border-r border-slate-100 px-2 leading-[31px]', edge(i),
                        c.kind === 'amount' && 'text-right tabular-nums', lock !== null ? 'text-slate-600' : 'text-slate-900',
                        bad ? 'bg-red-50 text-red-700' : selected ? 'bg-teal-50' : lock !== null ? 'bg-slate-50' : 'bg-white',
                        saving.has(key) && 'italic text-slate-400', active && 'outline outline-2 -outline-offset-2 outline-slate-300 group-focus/grid:outline-teal-600', open && 'p-0 outline-none')}>
                      {open ? (
                        <CellEditor key={key} column={c} text={editing.text} error={editing.error} onKeep={commit} onCancel={() => { setEditing(null); focusGrid(); }}
                          onMove={(dr, dc) => { focusGrid(); go(r + dr, i + dc); }} />
                      ) : c.kind === 'action' && lock === null && text ? (
                        <button type="button" tabIndex={-1} onClick={() => { focusGrid(); startEdit(r, i); }} className="max-w-full truncate rounded border border-slate-200 bg-white px-1.5 leading-6 text-teal-700 hover:border-teal-600">{text}</button>
                      ) : text}
                    </div>
                  );
                })}
              </div>
            );
          })}
          {rows.length === 0 && <p className="sticky left-0 w-[min(100vw,40rem)] p-8 text-center text-sm text-slate-500">{props.empty}</p>}
        </div>

        <div role="row" style={{ width: lefts.total, height: ROW }} className="sticky bottom-0 z-20 flex items-center border-t border-slate-300 bg-slate-50 font-medium text-slate-900">
          <div style={{ width: GUTTER }} className="sticky left-0 z-10 shrink-0 bg-slate-50 px-2 text-xs">Total</div>
          {amounts(totals)}
        </div>
      </div>

      <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-4 border-t border-slate-200 bg-slate-50 px-3 py-1 text-xs text-slate-500">
        <p role="status" className={cn((lost || failed) && 'text-red-700')}>{lost ? `Not saved. The ${props.noun} or column you were typing in is no longer in the list` : failed ? `Not saved: ${failed.message}. Press Enter to correct it or Escape to leave it` : note ?? props.status}</p>
        {picked && <p className="tabular-nums text-slate-900">{picked}</p>}
      </div>
    </div>
  );
}

/** The handle on the right edge of a heading. The heading's menu does the same for people who do not use a mouse. */
function Resizer({ width, onResize }: { width: number; onResize: (width: number) => void }) {
  const from = React.useRef<{ x: number; width: number } | null>(null);
  return (
    <span aria-hidden="true" className="absolute right-0 top-0 z-10 h-full w-1.5 cursor-col-resize touch-none hover:bg-teal-600/50"
      onPointerDown={(e) => { from.current = { x: e.clientX, width }; e.currentTarget.setPointerCapture(e.pointerId); e.preventDefault(); }}
      onPointerMove={(e) => { if (from.current) onResize(from.current.width + e.clientX - from.current.x); }}
      onPointerUp={() => { from.current = null; }} onPointerCancel={() => { from.current = null; }} />
  );
}

function CellEditor({ column, text, error, onKeep, onCancel, onMove }: {
  column: SheetColumn; text: string; error: string | null; onKeep: (text: string, leaving?: boolean) => boolean; onCancel: () => void; onMove: (dr: number, dc: number) => void;
}) {
  const isList = LISTS.has(column.kind);
  const options = column.kind === 'yesno' ? ['Yes', 'No'] : (column.options ?? []).map((o) => o.label);
  // Typing a letter on a list cell goes to the first name starting with it.
  const [value, setValue] = React.useState(isList && !options.includes(text) ? options.find((o) => text !== '' && o.toLowerCase().startsWith(text.toLowerCase())) ?? '' : text);
  const done = React.useRef(false);
  const list = React.useRef<HTMLSelectElement>(null);
  const input = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (list.current) {
      list.current.focus({ preventScroll: true });
      try { list.current.showPicker(); } catch { /* the list opens on a click instead */ }
    } else if (input.current) {
      input.current.focus({ preventScroll: true });
      // A letter just typed stays and the next one follows it; an existing value is selected, ready to be replaced.
      if (input.current.value.length > 1) input.current.select();
    }
  }, []);

  const keep = (v: string, dr: number, dc: number) => {
    done.current = true;
    if (onKeep(v)) onMove(dr, dc); else done.current = false;
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter') { e.preventDefault(); keep(value, e.shiftKey ? -1 : 1, 0); }
    else if (e.key === 'Tab') { e.preventDefault(); keep(value, 0, e.shiftKey ? -1 : 1); }
    else if (e.key === 'Escape') { e.preventDefault(); done.current = true; onCancel(); }
  };
  // Clicking elsewhere keeps what was typed, as in Excel.
  const onBlur = () => { if (!done.current) { done.current = true; onKeep(value, true); } };
  const shared = { 'aria-label': column.label, 'aria-invalid': error ? true : undefined, onKeyDown, onBlur, className: 'h-[31px] w-full min-w-0 select-text border-2 border-teal-600 bg-white px-1.5 text-[13px] text-slate-900 outline-none' };

  return (
    <div className="relative">
      {isList ? (
        <select ref={list} value={value} {...shared} onChange={(e) => { setValue(e.target.value); keep(e.target.value, 0, 0); }}>
          <option value="">{column.kind === 'person' ? 'Nobody' : 'Blank'}</option>
          {options.map((o, i) => <option key={`${i}-${o}`} value={o}>{o}</option>)}
        </select>
      ) : (
        <input ref={input} value={value} {...shared} onChange={(e) => setValue(e.target.value)} autoComplete="off" inputMode={column.kind === 'amount' ? 'decimal' : undefined} placeholder={column.kind === 'date' ? 'DD-MM-YYYY' : undefined} />
      )}
      {error && <p role="alert" className="absolute left-0 top-full z-30 w-64 whitespace-normal rounded-b-lg border border-red-200 bg-red-50 px-2 py-1 text-left text-xs leading-4 text-red-700">{error}</p>}
    </div>
  );
}
