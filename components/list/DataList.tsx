'use client';

import * as React from 'react';
import { DndContext, DragOverlay, KeyboardSensor, MeasuringStrategy, PointerSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors, type CollisionDetection, type DragEndEvent } from '@dnd-kit/core';
import { arrayMove } from '@dnd-kit/sortable';
import { useRouter } from 'next/navigation';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Download, GripVertical, RotateCcw, Rows3, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { useListLayout } from '@/components/list/use-list-layout';
import { ColumnMenu } from '@/components/sheet/ColumnMenu';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { TableToolbar } from '@/components/ui/table-enhancements';
import { exportTableDataToExcelAction } from '@/lib/actions/export';
import { saveExcel } from '@/lib/save-file';
import { canGroupBy, fitWidths, sortBy, type ListColumn, type ListStart } from '@/lib/services/list-layout';
import { arrange, filterText, tally, totalsOf } from '@/lib/services/sheet/arrange';
import { showCell, type CellValue, type SheetColumn } from '@/lib/services/sheet/cells';
import { ANY_LAYOUT, MAX_WIDTH, MIN_WIDTH, placeColumns } from '@/lib/services/sheet/layout';
import { formatMinutes } from '@/lib/services/workdone-report';
import { cn, formatCurrencyINR } from '@/lib/utils';

// The one list of the portal. Every page that shows rows says what its columns are and what each row holds; filtering,
// sorting, grouping, moving and resizing columns, dragging rows and remembering the layout are the same everywhere.

export interface ListRow {
  id: string;
  /** What each column holds: what is filtered, sorted, grouped and exported. */
  values: Record<string, CellValue>;
  /** What a column sorts by, where that is not what it holds. */
  sorts?: Record<string, CellValue>;
  /** What a cell looks like, where it is more than its value. May come ready drawn from the server. */
  cells?: Record<string, React.ReactNode>;
  /** The buttons at the end of the row. */
  actions?: React.ReactNode;
  /** Where a click anywhere on the row goes. */
  href?: string;
  /** Cannot be ticked. */
  noTick?: boolean;
}
/** Somewhere a row can be dropped, whether or not the list is grouped. */
export interface DropTarget { columnId: string; value: string | null; label: string; hint?: string; icon?: React.ReactNode }

export interface DataListProps<R extends ListRow> {
  /** Where the layout is remembered. */
  id: string;
  label: string;
  noun: { one: string; many: string };
  /** How many there are in all, when the rows are only one page of them. Sorting and filtering then work within the page, and the count says so. */
  of?: number;
  columns: ListColumn[];
  rows: R[];
  start?: ListStart;
  cell?: (row: R, columnId: string) => React.ReactNode;
  heights?: { compact: number; comfortable: number };
  /** Rows grow to fit what is in them, for lists with reasons or several lines in a cell. */
  tall?: boolean;
  /** The text in the search box. Without it there is none, for pages that search on the server. */
  search?: string;
  /** What is already typed in it when the page opens. */
  searchFor?: string;
  leading?: React.ReactNode;
  onRow?: (e: React.MouseEvent, row: R) => void;
  openId?: string | null;
  /** The rows in the order shown, for the side panel's next and previous. */
  onOrder?: (ids: string[]) => void;
  rowDomId?: (id: string) => string;
  selected?: Set<string>;
  onSelect?: (ids: Set<string>) => void;
  /** Ticks stay when their rows are filtered out of sight. Only for forms that show how many are ticked and what will happen before anything is saved. */
  keepTicks?: boolean;
  /** Rows can be picked up and dropped on these. */
  targets?: DropTarget[];
  onDrop?: (rows: R[], target: { columnId: string; value: string | null; label: string }) => void;
  busy?: Set<string>;
  /** A row on a phone. Without it, the first columns are listed under each other. */
  card?: (row: R) => React.ReactNode;
  fileName?: string;
  empty?: string;
  /** Room at the end of each row for its buttons. */
  actionsWidth?: number;
}

const HEAD = 38;
const GROUP = 36;
const START: ListStart = {};
const PHONE_ROWS = 50;
const COL = 'col:';
const ROW = 'row:';
const TO = 'to:';
const IN = 'in:';
const HOLDS_CLICK = 'a, button, input, select, textarea, label, [role="button"], [role="checkbox"], [role="combobox"], [role="dialog"], [role="option"]';

/** An amount as this column shows it. */
const amountText = (c: ListColumn & SheetColumn, n: number) => (c.money ? formatCurrencyINR(n) : c.time ? formatMinutes(n) : showCell(c, n));

const under: CollisionDetection = (args) => {
  const kind = String(args.active.id).startsWith(COL) ? [COL] : [TO, IN];
  const hits = pointerWithin(args);
  for (const k of kind) { const l = hits.filter((h) => String(h.id).startsWith(k)); if (l.length) return l; }
  return [];
};

export function DataList<R extends ListRow>(props: DataListProps<R>) {
  const { rows, noun, selected, onSelect, targets, onDrop, onOrder, tall, keepTicks } = props;
  const { layout, change, changed, reset } = useListLayout(props.id, props.columns, props.start ?? START);
  const router = useRouter();
  const [search, setSearch] = React.useState(props.searchFor ?? '');
  const [closed, setClosed] = React.useState<Set<string>>(new Set());
  const [menuFor, setMenuFor] = React.useState<string | null>(null);
  const [dragging, setDragging] = React.useState<string | null>(null);
  const [more, setMore] = React.useState(PHONE_ROWS);
  const scroller = React.useRef<HTMLDivElement>(null);
  const [room, setRoom] = React.useState(0);

  const all = React.useMemo(() => placeColumns(props.columns.map((c) => ({ ...c, locked: true })), layout, ANY_LAYOUT) as Array<ListColumn & SheetColumn & { hidden: boolean }>, [props.columns, layout]);
  const columns = React.useMemo(() => all.filter((c) => !c.hidden), [all]);
  const valueOf = React.useCallback((r: R, id: string): CellValue => r.values[id] ?? null, []);
  const orderOf = React.useCallback((r: R, id: string): CellValue => r.sorts?.[id] ?? r.values[id] ?? null, []);
  const searchIn = React.useMemo(() => props.columns.filter((c) => c.kind !== 'amount' && c.kind !== 'date').map((c) => c.id), [props.columns]);
  const arranged = React.useMemo(
    () => arrange({ rows, columns: all, valueOf, orderOf, search, searchIn, filters: layout.filters, sort: layout.sort, then: layout.then, groupBy: layout.groupBy }),
    [rows, all, valueOf, orderOf, search, searchIn, layout],
  );
  const totals = React.useMemo(() => totalsOf(arranged.rows, columns, valueOf), [arranged, columns, valueOf]);
  const order = React.useMemo(() => arranged.rows.map((r) => r.id), [arranged]);
  React.useEffect(() => { onOrder?.(order); }, [order, onOrder]);

  // What is ticked but filtered out of sight is let go, so a button never acts on rows nobody can see.
  React.useEffect(() => {
    if (!selected?.size || !onSelect || keepTicks) return;
    const seen = new Set(order);
    const still = [...selected].filter((id) => seen.has(id));
    if (still.length !== selected.size) onSelect(new Set(still));
  }, [order, selected, onSelect, keepTicks]);

  type Item = { kind: 'group'; at: number } | { kind: 'row'; row: R; group: string | null };
  const items = React.useMemo((): Item[] => (arranged.groups
    ? arranged.groups.flatMap((g, at): Item[] => [{ kind: 'group', at }, ...(closed.has(g.key) ? [] : g.rows.map((row): Item => ({ kind: 'row', row, group: g.key })))])
    : arranged.rows.map((row): Item => ({ kind: 'row', row, group: null }))), [arranged, closed]);

  const gutter = (targets?.length ? 22 : 0) + (selected ? 34 : 0);
  const end = props.actionsWidth ?? 0;
  React.useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const watch = new ResizeObserver(() => setRoom(el.clientWidth));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const widths = React.useMemo(() => fitWidths(columns, layout.widths, room - gutter - end - 12), [columns, layout.widths, room, gutter, end]);
  const total = gutter + end + 12 + widths.reduce((a, b) => a + b, 0);
  const lefts = React.useMemo(() => { let x = gutter + 12; return widths.map((w) => { const at = x; x += w; return at; }); }, [widths, gutter]);
  const stay = (i: number): React.CSSProperties => (i < layout.frozen ? { position: 'sticky', left: lefts[i], zIndex: 2 } : {});

  const height = (props.heights ?? { compact: 36, comfortable: 48 })[layout.density];
  const keyAt = React.useCallback((i: number) => { const x = items[i]; return !x ? i : x.kind === 'row' ? x.row.id : `g:${x.at}`; }, [items]);
  const virtual = useVirtualizer({
    count: items.length, getItemKey: keyAt, getScrollElement: () => scroller.current, estimateSize: (i) => (items[i]?.kind === 'group' ? GROUP : height),
    overscan: 10, scrollMargin: HEAD, scrollPaddingStart: HEAD + 4, scrollPaddingEnd: 40, initialRect: { width: 1000, height: 700 },
  });
  // Measured rows keep their heights when the list is sorted or filtered; the others all have the same one.
  React.useEffect(() => { if (!tall) virtual.measure(); }, [virtual, height, items, tall]);
  const { openId } = props;
  React.useEffect(() => {
    if (!openId) return;
    const at = items.findIndex((x) => x.kind === 'row' && x.row.id === openId);
    if (at >= 0) virtual.scrollToIndex(at, { align: 'auto' });
    // Only when another row is opened: scrolling away from it afterwards is the person's own choice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId]);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor));
  const byId = React.useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
  const picked = dragging?.startsWith(ROW) ? dragging.slice(ROW.length) : null;
  const carried = picked ? (selected?.has(picked) ? arranged.rows.filter((r) => selected.has(r.id)) : [byId.get(picked)].filter((r): r is R => !!r)) : [];
  const groupTarget = layout.groupBy ? targets?.filter((t) => t.columnId === layout.groupBy) ?? [] : [];

  function move(id: string, to: string) {
    const ids = all.map((c) => c.id);
    change({ order: arrayMove(ids, ids.indexOf(id), ids.indexOf(to)) });
  }
  function dropped(e: DragEndEvent) {
    setDragging(null);
    const from = String(e.active.id);
    const to = e.over ? String(e.over.id) : null;
    if (!to) return;
    if (from.startsWith(COL)) { if (to !== from) move(from.slice(COL.length), to.slice(COL.length)); return; }
    const target = to.startsWith(TO) ? targets?.[Number(to.slice(TO.length))] : groupTarget.find((t) => (t.value ?? '') === to.slice(IN.length + to.slice(IN.length).indexOf('|') + 1));
    if (!target) return;
    const going = carried.filter((r) => (r.values[target.columnId] ?? null) !== target.value);
    if (going.length === 0) { toast(`Already ${target.label}`); return; }
    onDrop?.(going, target);
  }

  const show = (r: R, c: ListColumn & SheetColumn): React.ReactNode => {
    const own = r.cells?.[c.id] ?? props.cell?.(r, c.id);
    if (own !== undefined) return own;
    const v = valueOf(r, c.id);
    if (v === null || v === '') return <span className="text-slate-300">—</span>;
    const text = typeof v === 'number' ? amountText(c, v) : showCell(c, v);
    return <span className="block truncate" title={text}>{text}</span>;
  };
  const tickable = arranged.rows.filter((r) => !r.noTick);
  const tickAll = () => { const next = new Set(selected); for (const r of tickable) { if (everything) next.delete(r.id); else next.add(r.id); } onSelect?.(next); };
  const everything = tickable.length > 0 && !!selected && tickable.every((r) => selected.has(r.id));
  const some = !!selected && selected.size > 0 && !everything;
  const toggle = (id: string) => { const next = new Set(selected); if (next.has(id)) next.delete(id); else next.add(id); onSelect?.(next); };

  async function exportExcel() {
    const shown = columns.filter((c) => !c.plain);
    const data = arranged.rows.map((r) => Object.fromEntries(shown.map((c) => { const v = valueOf(r, c.id); return [c.label, typeof v === 'number' ? v : showCell(c, v)]; })));
    const r = await exportTableDataToExcelAction(data, props.label.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31)).catch(() => null);
    if (r?.success) saveExcel(r.data.base64, `${props.fileName}.xlsx`); else toast.error(r?.error ?? 'Could not export. Try again');
  }

  const groupable = all.filter((c) => !c.plain && canGroupBy(c));
  const partial = props.of !== undefined && props.of > rows.length ? `, page of ${props.of.toLocaleString('en-IN')}` : '';
  const count = (arranged.rows.length === rows.length ? `${rows.length} ${rows.length === 1 ? noun.one : noun.many}` : `${arranged.rows.length} of ${rows.length} ${noun.many}`) + partial;
  const by = layout.groupBy ? all.find((c) => c.id === layout.groupBy) : null;
  const cards = items.filter((x): x is Extract<Item, { kind: 'row' }> => x.kind === 'row');

  return (
    <DndContext id={props.id} sensors={sensors} collisionDetection={under} measuring={{ droppable: { strategy: MeasuringStrategy.Always } }} onDragStart={(e) => setDragging(String(e.active.id))} onDragEnd={dropped} onDragCancel={() => setDragging(null)}>
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {props.leading}
          {props.search && <div className="relative w-full sm:w-60"><Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-slate-400" aria-hidden="true" /><Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={props.search} aria-label={props.search} className="h-8 pl-8 text-sm" /></div>}
          {layout.filters.map((f) => { const c = all.find((x) => x.id === f.columnId); return c && <button key={f.columnId} type="button" onClick={() => change({ filters: layout.filters.filter((x) => x.columnId !== f.columnId) })} className="tff-pill tff-pill-accent max-w-[18rem]" aria-label={`Remove filter: ${filterText(c, f)}`}><span className="truncate">{filterText(c, f)}</span><X className="h-3 w-3 shrink-0" aria-hidden="true" /></button>; })}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <span className="text-sm text-slate-500" aria-live="polite">{count}</span>
            <div className="flex items-center md:hidden">
              <select value={layout.sort?.columnId ?? ''} onChange={(e) => change({ sort: e.target.value ? { columnId: e.target.value, dir: 'asc' } : null, then: null })} aria-label="Sort by" className="h-8 max-w-[9rem] rounded-lg border border-[#E8EAEE] bg-white px-2 text-xs font-medium text-slate-700">
                <option value="">Sort by</option>{all.filter((c) => !c.plain).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
              {layout.sort && <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => change(sortBy(layout, layout.sort!.columnId, false))} aria-label="Turn the order round">{layout.sort.dir === 'asc' ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />}</Button>}
            </div>
            {groupable.length > 0 && (
              <label className={cn('inline-flex h-8 items-center gap-1.5 rounded-lg border bg-white pl-2.5 text-xs font-medium shadow-card', by ? 'border-teal-200 text-[#0B6B62]' : 'border-[#E8EAEE] text-slate-700')}>
                <Rows3 className="h-3.5 w-3.5" aria-hidden="true" />
                <select value={layout.groupBy ?? ''} onChange={(e) => { setClosed(new Set()); change({ groupBy: e.target.value || null }); }} aria-label="Group by" className="h-full cursor-pointer rounded-lg bg-transparent pr-1.5 outline-none">
                  <option value="">No groups</option>{groupable.map((c) => <option key={c.id} value={c.id}>By {c.label.toLowerCase()}</option>)}
                </select>
              </label>
            )}
            <TableToolbar className="max-md:hidden" columns={all.filter((c) => !c.plain).map((c) => ({ key: c.id, label: c.label, visible: !c.hidden, optional: !c.fixed }))}
              onColumnsChange={(l) => change({ order: l.map((c) => c.key), hidden: l.filter((c) => !c.visible).map((c) => c.key) })} density={layout.density} onDensityChange={(density) => change({ density })} onReset={reset} />
            {props.fileName && <Button variant="outline" size="sm" className="h-8 rounded-lg px-2.5 text-xs" disabled={arranged.rows.length === 0} onClick={() => void exportExcel()} aria-label="Export what is shown to Excel"><Download className="mr-1 h-3.5 w-3.5" aria-hidden="true" />Excel</Button>}
            {changed && <Button variant="ghost" size="icon" className="h-8 w-8 max-md:hidden" onClick={reset} title="Put this list back as it was" aria-label="Put this list back as it was"><RotateCcw className="h-3.5 w-3.5" /></Button>}
          </div>
        </div>

        {/* Phones */}
        <ul className="tff-card divide-y divide-slate-100 md:hidden">
          {cards.slice(0, more).map(({ row: r, group }, i) => (
            <React.Fragment key={r.id}>
              {group !== null && cards[i - 1]?.group !== group && <li className="bg-slate-50 px-3 py-2 text-xs font-medium text-slate-600">{arranged.groups?.find((g) => g.key === group)?.label}</li>}
              <li className={cn('flex gap-3 p-3', selected?.has(r.id) && 'bg-[#E6F6F3]/60')}>
                {selected && !r.noTick && <Checkbox className="mt-0.5" checked={selected.has(r.id)} onCheckedChange={() => toggle(r.id)} aria-label={`Select ${noun.one}`} />}
                <div className="min-w-0 flex-1">{props.card?.(r) ?? (
                  <div className="space-y-1.5 text-sm">
                    {columns.filter((c, n) => !c.plain && !c.wide && (n === 0 || !!props.cell || !!r.cells?.[c.id] || (r.values[c.id] ?? '') !== '')).slice(0, 7).map((c, n) => (n === 0 ? <div key={c.id} className="font-medium text-slate-900">{show(r, c)}</div> : <div key={c.id} className="flex justify-between gap-3 text-[13px]"><span className="shrink-0 text-slate-500">{c.label}</span><span className="min-w-0 text-right text-slate-800">{show(r, c)}</span></div>))}
                    {columns.filter((c) => c.plain && (props.cell || r.cells?.[c.id])).map((c) => <div key={c.id} className="pt-1">{show(r, c)}</div>)}
                    {r.actions && <div className="pt-1">{r.actions}</div>}
                  </div>
                )}</div>
              </li>
            </React.Fragment>
          ))}
          {cards.length > more && <li className="p-3 text-center"><Button variant="outline" size="sm" onClick={() => setMore(more + PHONE_ROWS)}>Show more</Button></li>}
          {arranged.rows.length === 0 && <li className="p-8 text-center text-sm text-slate-500">{rows.length === 0 ? props.empty ?? `No ${noun.many} yet.` : `No ${noun.many} match.`}</li>}
        </ul>

        {/* Computers */}
        <div ref={scroller} role="table" aria-label={props.label} aria-rowcount={arranged.rows.length} className="tff-card hidden overflow-auto md:block" style={{ maxHeight: 'max(360px, calc(100vh - 210px))' }}>
          <div role="row" className="sticky top-0 z-10 flex border-b border-[#E8EAEE] bg-slate-50 pl-3" style={{ height: HEAD, minWidth: total }}>
            {gutter > 0 && <div className="sticky left-0 z-[3] flex shrink-0 items-center justify-end bg-slate-50 pr-3" style={{ width: gutter }}>{selected && <Checkbox checked={everything ? true : some ? 'indeterminate' : false} onCheckedChange={tickAll} aria-label={`Select all ${tickable.length} shown`} data-testid="list-select-all" />}</div>}
            {columns.map((c, i) => (
              <Heading key={c.id} column={c} width={widths[i]} style={stay(i)} sort={layout.sort?.columnId === c.id ? layout.sort.dir : layout.then?.columnId === c.id ? layout.then.dir : null} second={layout.then?.columnId === c.id} filtered={layout.filters.some((f) => f.columnId === c.id)}
                onSort={(shift) => change(sortBy(layout, c.id, shift))} onResize={(w) => change({ widths: { ...layout.widths, [c.id]: w } })} onFit={() => { const { [c.id]: _gone, ...rest } = layout.widths; change({ widths: rest }); }}
                open={menuFor === c.id} onOpen={(o) => setMenuFor(o ? c.id : null)}
                menu={() => <ColumnMenu column={c} index={i} last={columns.length - 1} layout={layout} canGroup={canGroupBy(c)} canHide={!c.fixed} hint={c.hint}
                  tally={tally(arrange({ rows, columns: all, valueOf, search, searchIn, filters: layout.filters.filter((f) => f.columnId !== c.id), sort: null, groupBy: null }).rows, c, valueOf, orderOf)}
                  onLayout={change} onMove={(d) => { const other = columns[i + d]; if (other) move(c.id, other.id); }} close={() => setMenuFor(null)} />} />
            ))}
            {end > 0 && <div style={{ width: end }} className="sticky right-0 z-[3] ml-auto shrink-0 self-stretch bg-slate-50" />}
          </div>
          {arranged.rows.length === 0 && <p className="sticky left-0 p-10 text-center text-sm text-slate-500">{rows.length === 0 ? props.empty ?? `No ${noun.many} yet.` : <>No {noun.many} match. <button type="button" className="font-medium text-teal-700 hover:underline" onClick={() => { setSearch(''); change({ filters: [] }); }}>Clear the filters</button></>}</p>}
          <div style={{ height: virtual.getTotalSize(), position: 'relative', minWidth: total }}>
            {virtual.getVirtualItems().map((v) => {
              const item = items[v.index];
              if (!item) return null;
              const at: React.CSSProperties = { ...(tall && item.kind === 'row' ? { minHeight: height } : { height: v.size }), transform: `translateY(${v.start - HEAD}px)`, minWidth: total };
              if (item.kind === 'group') {
                const g = arranged.groups![item.at];
                const Fold = closed.has(g.key) ? ChevronRight : ChevronDown;
                return (
                  <Drop key={`g:${g.key}`} id={`${IN}head|${g.key}`} on={!!picked && groupTarget.some((t) => (t.value ?? '') === g.key)} className="absolute left-0 w-full border-b border-[#E8EAEE] bg-[#F3F6F6]" style={at}>
                    <button type="button" aria-expanded={!closed.has(g.key)} onClick={() => setClosed((now) => { const next = new Set(now); if (next.has(g.key)) next.delete(g.key); else next.add(g.key); return next; })} className="sticky left-0 flex h-full items-center gap-2 px-3 text-[13px] font-semibold text-slate-800">
                      <Fold className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />{g.label}<span className="rounded-full bg-white px-1.5 text-xs font-medium tabular-nums text-slate-500">{g.rows.length}</span>
                      {columns.filter((c) => c.total).map((c) => <span key={c.id} className="ml-3 text-xs font-normal text-slate-500">{c.label} <span className="font-medium tabular-nums text-slate-700">{amountText(c, g.totals[c.id])}</span></span>)}
                    </button>
                  </Drop>
                );
              }
              const r = item.row;
              return (
                <Drop key={r.id} id={`${IN}${r.id}|${item.group ?? ''}`} on={!!picked && item.group !== null && groupTarget.some((t) => (t.value ?? '') === item.group)} role="row" domId={props.rowDomId?.(r.id)} index={v.index} measure={tall ? virtual.measureElement : undefined} selected={openId === r.id} onClick={(e) => { if (props.onRow) props.onRow(e, r); else if (r.href && !(e.target as HTMLElement).closest(HOLDS_CLICK) && !window.getSelection()?.toString()) router.push(r.href, { scroll: false }); }}
                  className={cn('group/row absolute left-0 flex w-full border-b border-[#F0F2F4] bg-white pl-3 text-[13px] text-slate-700 transition-colors hover:bg-[#F8FBFB]', tall ? 'items-stretch' : 'items-center', (props.onRow || r.href) && 'cursor-pointer', selected?.has(r.id) && 'bg-[#EFF9F7]', openId === r.id && 'tff-row-open', props.busy?.has(r.id) && 'animate-pulse opacity-60')} style={at}>
                  {gutter > 0 && (
                    <div className={cn('sticky left-0 z-[3] flex shrink-0 items-center justify-end bg-inherit pr-3', !tall && 'h-full')} style={{ width: gutter }}>
                      {!!targets?.length && <Grip id={`${ROW}${r.id}`} label={`Move this ${noun.one}`} />}
                      {selected && !r.noTick && <Checkbox checked={selected.has(r.id)} onCheckedChange={() => toggle(r.id)} aria-label={`Select ${noun.one}`} data-testid={`list-select-${r.id}`} />}
                    </div>
                  )}
                  {columns.map((c, i) => <div key={c.id} role="cell" className={cn('flex min-w-0 shrink-0 items-center overflow-hidden pr-3', tall ? 'py-2' : 'h-full', c.mark ? 'bg-[#F1FAF8]' : 'bg-inherit', c.kind === 'amount' && 'justify-end tabular-nums')} style={{ width: widths[i], ...stay(i) }}><div className={cn('min-w-0 max-w-full', tall && c.kind !== 'amount' && 'w-full')}>{show(r, c)}</div></div>)}
                  {end > 0 && <div className={cn('sticky right-0 z-[3] ml-auto flex shrink-0 items-center justify-end bg-inherit pr-3', !tall && 'h-full')} style={{ width: end }}>{r.actions}</div>}
                </Drop>
              );
            })}
          </div>
          {arranged.rows.length > 0 && columns.some((c) => c.total) && (
            <div role="row" className="sticky bottom-0 z-10 flex h-9 items-center border-t border-[#E8EAEE] bg-slate-50 pl-3 text-[13px] font-semibold text-slate-900" style={{ minWidth: total }}>
              {gutter > 0 && <div style={{ width: gutter }} className="shrink-0" />}
              {columns.map((c, i) => <div key={c.id} role="cell" className={cn('shrink-0 truncate pr-3', c.kind === 'amount' && 'text-right tabular-nums')} style={{ width: widths[i] }}>{c.total ? amountText(c, totals[c.id]) : i === 0 ? 'Total' : ''}</div>)}
            </div>
          )}
        </div>
      </div>

      {picked && !!targets?.length && (
        <div className="fixed inset-x-0 bottom-5 z-[90] mx-auto hidden w-fit max-w-[92vw] flex-wrap justify-center gap-2 rounded-2xl border border-[#E8EAEE] bg-white/95 p-3 shadow-[0_18px_40px_-12px_rgba(15,42,46,0.35)] backdrop-blur md:flex">
          {targets.map((t, i) => <Target key={`${t.columnId}:${t.value}`} id={`${TO}${i}`} target={t} />)}
        </div>
      )}
      <DragOverlay dropAnimation={null} zIndex={95}>
        {dragging && (
          <div className="w-fit max-w-xs cursor-grabbing truncate rounded-lg border border-teal-300 bg-white px-3 py-1.5 text-[13px] font-medium text-slate-900 shadow-card-hover">
            {dragging.startsWith(COL) ? all.find((c) => c.id === dragging.slice(COL.length))?.label : carried.length > 1 ? `${carried.length} ${noun.many}` : carried[0] && [columns[0], columns[1]].filter(Boolean).map((c) => showCell(c, valueOf(carried[0], c.id))).filter(Boolean).join(', ')}
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}

function Grip({ id, label }: { id: string; label: string }) {
  const { setNodeRef, listeners, attributes } = useDraggable({ id });
  return <button ref={setNodeRef} type="button" {...listeners} {...attributes} aria-label={label} title="Drag to move" className="mr-1 flex h-6 w-4 shrink-0 cursor-grab touch-none items-center justify-center text-slate-300 opacity-0 hover:text-slate-600 focus-visible:opacity-100 active:cursor-grabbing group-hover/row:opacity-100"><GripVertical className="h-3.5 w-3.5" /></button>;
}

function Drop({ id, on, domId, index, measure, selected, className, ...rest }: { id: string; on: boolean; domId?: string; index?: number; measure?: (el: HTMLDivElement | null) => void; selected?: boolean } & React.HTMLAttributes<HTMLDivElement>) {
  const { setNodeRef, isOver } = useDroppable({ id, disabled: !on });
  // Rows answer the mouse here; their links and buttons answer the keyboard.
  const ref = React.useCallback((el: HTMLDivElement | null) => { setNodeRef(el); measure?.(el); }, [setNodeRef, measure]);
  return <div ref={ref} id={domId} data-index={index} aria-selected={selected} className={cn(className, on && isOver && 'bg-[#DDF3EF] ring-1 ring-inset ring-teal-400')} {...rest} />;
}

function Target({ id, target }: { id: string; target: DropTarget }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return <div ref={setNodeRef} className={cn('flex items-center gap-2 rounded-xl border px-3 py-2 text-[13px] font-medium text-slate-800', isOver ? 'border-teal-500 bg-[#DDF3EF] text-[#0B6B62]' : 'border-[#E8EAEE] bg-white')}>{target.icon}<span>{target.label}{target.hint && <span className="ml-1.5 text-xs font-normal text-slate-500">{target.hint}</span>}</span></div>;
}

function Heading({ column: c, width, style, sort, second, filtered, onSort, onResize, onFit, open, onOpen, menu }: {
  column: ListColumn; width: number; style: React.CSSProperties; sort: 'asc' | 'desc' | null; second: boolean; filtered: boolean;
  onSort: (shift: boolean) => void; onResize: (width: number) => void; onFit: () => void; open: boolean; onOpen: (open: boolean) => void; menu: () => React.ReactNode;
}) {
  const drag = useDraggable({ id: `${COL}${c.id}`, disabled: c.plain });
  const drop = useDroppable({ id: `${COL}${c.id}`, disabled: c.plain });
  const [live, setLive] = React.useState<number | null>(null);
  const from = React.useRef({ x: 0, w: 0 });
  const wide = (x: number) => Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(from.current.w + x - from.current.x)));
  const Arrow = sort === 'desc' ? ArrowDown : ArrowUp;
  if (c.plain) return <div role="columnheader" className="flex shrink-0 items-center text-xs font-medium text-slate-500" style={{ width, ...style }}>{c.label}</div>;
  return (
    <div ref={drop.setNodeRef} role="columnheader" aria-sort={sort ? (sort === 'asc' ? 'ascending' : 'descending') : undefined} className={cn('group/head relative flex shrink-0 items-center pr-2 text-xs font-medium text-slate-500', c.mark ? 'bg-[#E6F6F3]' : 'bg-slate-50', drop.isOver && !drag.isDragging && 'bg-[#DDF3EF]', drag.isDragging && 'opacity-40')} style={{ width, position: 'relative', ...style }}>
      <button ref={drag.setNodeRef} type="button" {...drag.listeners} onClick={(e) => onSort(e.shiftKey)} title="Click to sort, Shift and click to sort within, drag to move" className={cn('flex h-full min-w-0 flex-1 cursor-pointer items-center gap-1 text-left hover:text-slate-900', c.kind === 'amount' && 'flex-row-reverse', (sort || filtered) && 'text-[#0B6B62]')}>
        <span className="min-w-0 truncate">{c.label}{c.note && <span className="block text-[10.5px] font-normal leading-tight tabular-nums text-slate-500">{c.note}</span>}</span>{sort && <Arrow className="h-3 w-3 shrink-0" aria-hidden="true" />}{sort && second && <span className="text-[10px]">2</span>}
      </button>
      <Popover open={open} onOpenChange={onOpen}>
        <PopoverTrigger asChild><button type="button" aria-label={`Sort, filter and more for ${c.label}`} className={cn('mr-1 flex h-5 w-5 shrink-0 items-center justify-center rounded hover:bg-slate-200 focus-visible:opacity-100 group-hover/head:opacity-100', filtered || open ? 'bg-teal-600 text-white opacity-100 hover:bg-teal-700' : 'text-slate-500 opacity-0')}><ChevronDown className="h-3.5 w-3.5" aria-hidden="true" /></button></PopoverTrigger>
        <PopoverContent align="start" className="max-h-[70vh] w-64 overflow-y-auto p-1.5">{open && menu()}</PopoverContent>
      </Popover>
      <span role="separator" aria-orientation="vertical" aria-label={`Width of ${c.label}`} title="Drag to resize, double-click to put back" className={cn('absolute inset-y-0 right-0 z-[4] w-2 cursor-col-resize touch-none after:absolute after:inset-y-2.5 after:right-0.5 after:w-px after:bg-slate-300 hover:after:inset-y-0 hover:after:w-0.5 hover:after:bg-teal-500', live !== null && 'after:inset-y-0 after:w-0.5 after:bg-teal-500')}
        style={live === null ? undefined : { transform: `translateX(${live - from.current.w}px)` }}
        onDoubleClick={onFit}
        onPointerDown={(e) => { e.stopPropagation(); e.preventDefault(); from.current = { x: e.clientX, w: width }; setLive(width); e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => { if (live !== null) setLive(wide(e.clientX)); }}
        onPointerUp={(e) => { if (live === null) return; const w = wide(e.clientX); setLive(null); if (w !== from.current.w) onResize(w); }}
        onPointerCancel={() => setLive(null)} />
    </div>
  );
}
