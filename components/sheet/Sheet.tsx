'use client';

import * as React from 'react';
import { Columns3, Download, FileUp, Pencil, Plus, Search, Undo2, X } from 'lucide-react';
import { toast } from 'sonner';
import type { OwnColumn } from '@/components/sheet/ColumnDialog';
import { ColumnMenu } from '@/components/sheet/ColumnMenu';
import { ImportDialog } from '@/components/sheet/ImportDialog';
import { PreviewDialog, type Preview } from '@/components/sheet/PreviewDialog';
import { SheetGrid, type CellEdit, type Selection } from '@/components/sheet/sheet-grid';
import { useSaving, type Noun, type SheetApi } from '@/components/sheet/use-saving';
import { ViewsMenu } from '@/components/sheet/ViewsMenu';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { exportTableDataToExcelAction } from '@/lib/actions/export';
import { arrange, OP_LABEL, totalsOf } from '@/lib/services/sheet/arrange';
import { plainCell, type CellValue, type SheetColumn } from '@/lib/services/sheet/cells';
import { planPaste, type Box, type PlannedCell } from '@/lib/services/sheet/clipboard';
import type { ImportRules } from '@/lib/services/sheet/import';
import { asksFirst, emptyLayout, MAX_WIDTH, MIN_WIDTH, normalizeLayout, placeColumns, type LayoutRules, type SheetLayout, type SheetView } from '@/lib/services/sheet/layout';
import type { Apply, SheetRecord } from '@/lib/services/sheet/rows';

// The whole working screen around the grid: search, views, columns, paste with a preview, Excel in and out, saving and
// undo. Every list in the portal that opens as a sheet uses this one and only says what its rows are.

export interface SheetProps<R extends SheetRecord> {
  label: string;
  noun: Noun;
  /** Goes before the count, for example 'open'. */
  which?: string;
  rows: R[];
  /** The server's clock when the rows were read. */
  readAt: number;
  columns: SheetColumn[];
  /** A cell's value, for a sheet that works some out. Not called valueOf: every object has one of those. */
  cellOf?: (row: R, columnId: string) => CellValue;
  apply?: Apply<R>;
  api: SheetApi<R>;
  /** Called after changes were saved, for a sheet whose rows depend on more than the cell that changed. */
  onSaved?: () => void;
  canChange: boolean;
  meId: string;
  isAdmin: boolean;
  today: string;
  people: Array<{ value: string; label: string }>;
  /** Where this sheet's views are kept, and what its layout starts with. */
  scope: string;
  layoutRules: LayoutRules;
  views: SheetView[];
  viewHint: string;
  viewNote: string;
  /** Where the browser remembers this person's layout. */
  memory: string;
  searchIn: string[];
  searchHint: string;
  /** What a row is called in buttons and messages. */
  nameOf: (row: R) => string;
  titleOf: (row: R) => [string, string];
  /** The sheet's own rules on a paste or a file, so the preview can say what would be refused. */
  check?: (cells: PlannedCell[], rows: R[]) => PlannedCell[];
  importing?: { rules: ImportRules; about: string; extra?: (lines: string[][], mapping: string[]) => React.ReactNode };
  /** The firm's own columns and the dialog that makes and changes them. `edit` is a column, or 'new'. */
  own?: { columns: OwnColumn[]; /** The library id of a sheet column, where the two differ. */ idOf?: (columnId: string) => string; dialog: (edit: OwnColumn | 'new', all: SheetColumn[], close: () => void, closed: () => void) => React.ReactNode };
  onOpen: (row: R) => void;
  onAct?: (row: R, column: SheetColumn, columns: { toGrid: () => void }) => void;
  /** More buttons, given the row the keyboard is on. */
  actions?: (current: R | undefined) => React.ReactNode;
  /** Something before the search box, such as which rows to show. */
  leading?: React.ReactNode;
  /** What the last line under the sheet adds to the keys. */
  help: string;
  /** What a cell gives an Excel file, where that is not what it shows. */
  exportOf?: (row: R, columnId: string, value: CellValue) => CellValue;
  fileName: string;
}

const held = (row: SheetRecord, columnId: string): CellValue => row.values[columnId] ?? null;
type Picked = Selection & { ids?: [string | undefined, string | undefined] };
const START: Picked = { anchor: { r: 0, c: 0 }, focus: { r: 0, c: 0 } };

export function Sheet<R extends SheetRecord>(props: SheetProps<R>) {
  const { noun, meId, isAdmin, canChange, today, memory, layoutRules, people } = props;
  const valueOf: (row: R, columnId: string) => CellValue = props.cellOf ?? held;
  const custom = props.own?.columns ?? [];
  const ownOf = (columnId: string) => { const id = props.own?.idOf?.(columnId) ?? columnId; return custom.find((x) => x.id === id); };
  const [views, setViews] = React.useState(props.views);
  const [layout, setLayout] = React.useState<SheetLayout>(() => {
    // The way this person left the sheet on this computer, else the starting view an admin chose.
    try { const kept = localStorage.getItem(memory); if (kept) return normalizeLayout(JSON.parse(kept), layoutRules); } catch { /* start afresh */ }
    return props.views.find((v) => v.is_default)?.layout ?? emptyLayout(layoutRules);
  });
  const [search, setSearch] = React.useState('');
  const [picked, setPicked] = React.useState<Picked>(START);
  const grid = React.useRef<HTMLDivElement>(null);
  const toGrid = () => grid.current?.focus({ preventScroll: true });
  const [preview, setPreview] = React.useState<Preview | null>(null);
  const [importing, setImporting] = React.useState(false);
  const [editing, setEditing] = React.useState<OwnColumn | 'new' | null>(null);

  const all = React.useMemo(() => placeColumns(props.columns, layout, layoutRules), [props.columns, layout, layoutRules]);
  const columns = React.useMemo(() => all.filter((c) => !c.hidden), [all]);
  const byId = React.useMemo(() => new Map(all.map((c) => [c.id, c])), [all]);
  const textOf = (columnId: string, value: CellValue) => { const c = byId.get(columnId); return c ? plainCell(c, value) : String(value ?? ''); };
  const { rows, errors, saving, clashes, edit, undo, fail, dismiss, keepTheirs, useMine: takeMine } = useSaving({ incoming: props.rows, readAt: props.readAt, textOf, api: props.api, noun, apply: props.apply, onSaved: props.onSaved });

  // Like Excel, an edit does not make its row jump or vanish: the order is worked out when the filters or sorting
  // change or new rows arrive, and what is shown in it is always up to date.
  const [basis, setBasis] = React.useState({ incoming: props.rows, rows: props.rows });
  if (basis.incoming !== props.rows) setBasis({ incoming: props.rows, rows });
  const arranged = React.useMemo(
    () => arrange({ rows: basis.rows, columns: all, valueOf, search, searchIn: props.searchIn, filters: layout.filters, sort: layout.sort, groupBy: layout.groupBy }),
    [basis, all, valueOf, search, layout, props.searchIn],
  );
  const { shown, groups } = React.useMemo(() => {
    const now = new Map(rows.map((r) => [r.id, r]));
    const latest = (l: R[]) => l.map((r) => now.get(r.id)).filter((r): r is R => !!r);
    return { shown: latest(arranged.rows), groups: arranged.groups?.map((g) => { const l = latest(g.rows); return { ...g, rows: l, totals: totalsOf(l, columns, valueOf) }; }) ?? null };
  }, [arranged, rows, columns, valueOf]);
  // The selection belongs to the rows, not to their place: it follows them when new rows arrive.
  const selection = React.useMemo(() => follow(picked, shown, columns.length), [picked, shown, columns.length]);
  const select = (s: Selection) => setPicked({ ...s, ids: [shown[s.anchor.r]?.id, shown[s.focus.r]?.id] });
  const totals = React.useMemo(() => totalsOf(shown, columns, valueOf), [shown, columns, valueOf]);
  const filtered = React.useMemo(() => new Set(layout.filters.map((f) => f.columnId)), [layout.filters]);

  function changeLayout(change: Partial<SheetLayout>) {
    const next = { ...layout, ...change };
    setLayout(next);
    try { localStorage.setItem(memory, JSON.stringify(next)); } catch { /* it still holds until the page is closed */ }
    if ('sort' in change || 'filters' in change || 'groupBy' in change) { setBasis({ incoming: props.rows, rows }); setPicked(START); }
  }
  const find = (text: string) => { setSearch(text); setBasis({ incoming: props.rows, rows }); setPicked(START); };
  const move = (index: number, by: -1 | 1) => {
    const other = columns[index + by];
    if (!other) return;
    const order = all.map((c) => c.id);
    const [a, b] = [order.indexOf(columns[index].id), order.indexOf(other.id)];
    [order[a], order[b]] = [order[b], order[a]];
    changeLayout({ order });
  };
  /** Showing a column for the first time gives it a place, which is also what brings out those that wait to be asked for. */
  const toggle = (id: string, on: boolean) => changeLayout({ hidden: on ? layout.hidden.filter((h) => h !== id) : [...layout.hidden, id], order: on ? all.map((c) => c.id).filter((x) => x === id || !asksFirst(layoutRules, x) || layout.order.includes(x)) : layout.order });

  const showPreview = (p: Preview) => setPreview({ ...p, cells: props.check?.(p.cells, rows) ?? p.cells });

  function paste(block: string[][], box: Box) {
    const p = planPaste({ block, box, rows: shown, columns, valueOf });
    if (p.error) { toast.error(p.error); return; }
    const [only] = p.cells;
    if (p.cells.length === 0) { toast(p.outside ? 'That would fall outside the sheet' : 'These cells already hold this'); return; }
    if (p.cells.length > 1 || p.outside > 0) { showPreview({ title: 'Check before pasting', ...p }); return; }
    if (!only.error) edit([only]);
    else if (only.locked) toast.error(only.error);
    else fail([{ ...only, message: only.error }]);
  }

  async function exportSheet() {
    const data = shown.map((r) => Object.fromEntries(columns.map((c) => { const v = props.exportOf ? props.exportOf(r, c.id, valueOf(r, c.id)) : valueOf(r, c.id); return [c.label, typeof v === 'number' ? v : plainCell(c, v)]; })));
    const r = await exportTableDataToExcelAction(data, props.label.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31)).catch(() => null);
    if (!r?.success) { toast.error(r?.error ?? 'Could not export. Try again'); return; }
    const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(r.data.base64), (c) => c.charCodeAt(0))], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${props.fileName}-${today}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const current = shown[selection.focus.r];
  const nameOfPerson = (id: string | null) => people.find((p) => p.value === id)?.label ?? 'Someone else';
  const filterText = (id: string) => { const f = layout.filters.find((x) => x.columnId === id)!; const c = byId.get(id); return c ? `${c.label} ${c.kind === 'date' && f.op === 'above' ? 'is after' : c.kind === 'date' && f.op === 'below' ? 'is before' : OP_LABEL[f.op]}${f.value ? ` ${f.value}` : ''}` : null; };
  const status = saving.size > 0 ? 'Saving…' : errors.size > 0 ? `${errors.size} ${errors.size === 1 ? 'cell is' : 'cells are'} not saved, shown in red`
    : `${shown.length === rows.length ? '' : `${shown.length} of `}${rows.length}${props.which ? ` ${props.which}` : ''} ${rows.length === 1 ? noun.one : noun.many}. ${canChange ? 'Everything is saved' : 'You can look but not change'}`;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {props.leading}
        <div className="relative w-56"><Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-slate-400" aria-hidden="true" /><Input type="search" value={search} onChange={(e) => find(e.target.value)} placeholder={props.searchHint} aria-label="Search the sheet" className="h-8 pl-8 text-sm" /></div>
        <ViewsMenu scope={props.scope} hint={props.viewHint} note={props.viewNote} views={views} layout={layout} meId={meId} isAdmin={isAdmin} onChange={setViews} onApply={changeLayout} />
        <Popover>
          <PopoverTrigger asChild><Button variant="outline" size="sm"><Columns3 className="mr-1.5 h-4 w-4" />Columns</Button></PopoverTrigger>
          <PopoverContent align="start" className="w-72 p-0">
            <div className="max-h-80 overflow-y-auto p-1.5">
              {all.map((c) => {
                const own = ownOf(c.id);
                return (
                  <div key={c.id} className="flex items-center gap-1 rounded-lg px-2 py-1 hover:bg-slate-50">
                    <label className="flex min-w-0 flex-1 items-center gap-2 text-[13px] text-slate-800"><input type="checkbox" checked={!c.hidden} disabled={!c.hidden && columns.length === 1} onChange={(e) => toggle(c.id, e.target.checked)} className="h-3.5 w-3.5 accent-teal-600" /><span className="truncate">{c.label}</span></label>
                    {own && isAdmin && <button type="button" onClick={() => setEditing(own)} className="rounded p-1 text-slate-400 hover:text-slate-900" aria-label={`Edit ${own.name}`}><Pencil className="h-3.5 w-3.5" /></button>}
                  </div>
                );
              })}
              {isAdmin && custom.some((c) => c.is_archived) && <p className="px-2 pb-1 pt-2 text-xs font-medium text-slate-500">Hidden for everyone</p>}
              {isAdmin && custom.filter((c) => c.is_archived).map((c) => <button key={c.id} type="button" onClick={() => setEditing(c)} className="block w-full truncate rounded-lg px-2 py-1 text-left text-[13px] text-slate-500 hover:bg-slate-50">{c.name}</button>)}
            </div>
            <div className="flex gap-2 border-t border-[#E8EAEE] p-2.5">
              {isAdmin && props.own && <Button size="sm" className="flex-1" onClick={() => setEditing('new')}><Plus className="mr-1 h-4 w-4" />New column</Button>}
              <Button size="sm" variant="outline" className="flex-1" onClick={() => changeLayout(emptyLayout(layoutRules))}>Start again</Button>
            </div>
          </PopoverContent>
        </Popover>
        <div className="ml-auto flex flex-wrap gap-2">
          {canChange && <Button variant="ghost" size="sm" onClick={undo}><Undo2 className="mr-1.5 h-4 w-4" />Undo</Button>}
          {canChange && props.importing && <Button variant="outline" size="sm" onClick={() => setImporting(true)}><FileUp className="mr-1.5 h-4 w-4" />Bring in Excel</Button>}
          <Button variant="outline" size="sm" onClick={() => void exportSheet()} disabled={shown.length === 0}><Download className="mr-1.5 h-4 w-4" />Export</Button>
          {props.actions?.(current)}
        </div>
      </div>

      {(layout.filters.length > 0 || layout.groupBy) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {layout.filters.map((f) => { const text = filterText(f.columnId); return text && <button key={f.columnId} type="button" onClick={() => changeLayout({ filters: layout.filters.filter((x) => x !== f) })} className="tff-pill tff-pill-accent" aria-label={`Remove filter: ${text}`}>{text}<X className="h-3 w-3" aria-hidden="true" /></button>; })}
          {layout.groupBy && <button type="button" onClick={() => changeLayout({ groupBy: null })} className="tff-pill tff-pill-accent" aria-label="Stop grouping">By {byId.get(layout.groupBy)?.label.toLowerCase()}<X className="h-3 w-3" aria-hidden="true" /></button>}
        </div>
      )}

      {clashes.length > 0 && (
        <section aria-label="Changed by somebody else" className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm">
          {clashes.map((c) => (
            <div key={c.row.id} className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-slate-900">{nameOfPerson(c.by)} changed {props.nameOf(c.row)} before you did, so yours was not saved: {c.mine.map((m) => `${byId.get(m.columnId)?.label ?? ''} ${textOf(m.columnId, m.value) || 'blank'}`).join(', ')}.</p>
              <span className="flex gap-2"><Button size="sm" variant="outline" onClick={() => keepTheirs(c.row.id)}>Keep theirs</Button><Button size="sm" onClick={() => takeMine(c)}>Use mine</Button></span>
            </div>
          ))}
        </section>
      )}

      <SheetGrid
        gridRef={grid}
        label={props.label} noun={noun.one} columns={columns} frozen={layout.frozen} rows={shown} groups={groups} totals={totals} valueOf={valueOf}
        nameOf={props.nameOf} errors={errors} saving={saving} sort={layout.sort} filtered={filtered}
        selection={selection} onSelect={select}
        onEdit={(cells: CellEdit[]) => edit(cells)} onPaste={paste} onUndo={undo} onOpen={props.onOpen} onAct={(row, column) => props.onAct?.(row, column, { toGrid })} onDismiss={dismiss}
        onResize={(id, w) => changeLayout({ widths: { ...layout.widths, [id]: Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(w))) } })}
        menu={(c, i, close) => {
          const own = ownOf(c.id);
          return <ColumnMenu column={c} index={i} last={columns.length - 1} layout={layout} canGroup={layoutRules.groupBy === null ? c.kind !== 'action' && c.kind !== 'amount' : layoutRules.groupBy.includes(c.id)} onLayout={changeLayout} onMove={(by) => move(i, by)} onEdit={own && isAdmin ? () => setEditing(own) : undefined} close={close} />;
        }}
        status={status} empty={rows.length === 0 ? `No ${props.which ? `${props.which} ` : ''}${noun.many}.` : `No ${noun.many} match. Change the search or the filters.`}
      />
      <p className="text-xs text-slate-500">Type in a cell to change it, or press F2 to correct it. Copy and paste work both ways with Excel, Ctrl+D fills down, Ctrl+Z undoes, Alt+Down opens the column menu and Ctrl+Enter opens the {noun.one}. {props.help}</p>

      {editing && props.own?.dialog(editing, all, () => setEditing(null), toGrid)}
      {importing && props.importing && <ImportDialog rules={props.importing.rules} about={props.importing.about} extra={props.importing.extra} rows={rows} columns={all} valueOf={valueOf} onClose={() => setImporting(false)} onClosed={toGrid} onPlan={(p) => { setImporting(false); showPreview(p); }} />}
      {preview && <PreviewDialog preview={preview} noun={noun} titleOf={props.titleOf} rows={rows} columns={all} valueOf={valueOf} onClose={() => setPreview(null)} onClosed={toGrid} onSave={(cells) => { setPreview(null); edit(cells); }} />}
    </div>
  );
}

function follow(s: Picked, rows: SheetRecord[], columns: number): Selection {
  const at = (p: { r: number; c: number }, id: string | undefined) => {
    const r = id === undefined || rows[p.r]?.id === id ? p.r : rows.findIndex((x) => x.id === id);
    return { r: Math.max(0, Math.min(r === -1 ? p.r : r, rows.length - 1)), c: Math.max(0, Math.min(p.c, columns - 1)), lost: r === -1 };
  };
  const focus = at(s.focus, s.ids?.[1]);
  const anchor = at(s.anchor, s.ids?.[0]);
  // A block whose rows have moved apart would take in rows nobody selected, so only its active cell stays.
  const whole = !focus.lost && !anchor.lost && focus.r - anchor.r === s.focus.r - s.anchor.r;
  return { focus: { r: focus.r, c: focus.c }, anchor: whole ? { r: anchor.r, c: anchor.c } : { r: focus.r, c: focus.c } };
}
