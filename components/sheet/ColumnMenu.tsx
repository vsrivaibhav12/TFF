'use client';

import { useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, EyeOff, Minus, Pencil, Pin, PinOff, Plus, Rows3 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { opsFor, OP_LABEL, type Filter, type FilterOp } from '@/lib/services/sheet/arrange';
import type { SheetColumn } from '@/lib/services/sheet/cells';
import type { SheetLayout } from '@/lib/services/sheet/layout';
import { cn } from '@/lib/utils';

/** What can be done with one column: sort, filter, group, move, freeze, widen, hide. */
export function ColumnMenu({ column, index, last, layout, canGroup, onLayout, onMove, onEdit, close }: {
  column: SheetColumn; index: number; last: number; layout: SheetLayout; canGroup: boolean;
  onLayout: (change: Partial<SheetLayout>) => void; onMove: (by: -1 | 1) => void; onEdit?: () => void; close: () => void;
}) {
  const now = layout.filters.find((f) => f.columnId === column.id);
  const ops = opsFor(column);
  const [op, setOp] = useState<FilterOp>(now?.op ?? ops[0]);
  const [value, setValue] = useState(now?.value ?? '');
  const others = layout.filters.filter((f) => f.columnId !== column.id);
  const blankOp = op === 'blank' || op === 'filled';
  const choices = column.options?.map((o) => o.label) ?? (column.labels ? Object.values(column.labels).filter(Boolean) : column.kind === 'yesno' ? ['Yes', 'No'] : null);
  const setFilter = (f: Filter | null) => onLayout({ filters: f ? [...others, f] : others });
  const change = (o: FilterOp, v: string) => { setOp(o); setValue(v); setFilter(o === 'blank' || o === 'filled' || v.trim() ? { columnId: column.id, op: o, value: o === 'blank' || o === 'filled' ? '' : v } : null); };
  const dates = column.kind === 'date';
  const label = (o: FilterOp) => (dates && o === 'above' ? 'is after' : dates && o === 'below' ? 'is before' : OP_LABEL[o]);
  const sorted = layout.sort?.columnId === column.id ? layout.sort.dir : null;
  const words = column.kind === 'amount' ? ['Smallest first', 'Largest first'] : dates ? ['Earliest first', 'Latest first'] : ['A to Z', 'Z to A'];
  const item = (Icon: typeof ArrowUp, text: string, run: () => void, on = false, disabled = false) => (
    <button type="button" disabled={disabled} aria-pressed={on || undefined} onClick={run} className={cn('flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] text-slate-700 hover:bg-slate-50 disabled:opacity-40', on && 'bg-[#E6F6F3] font-medium text-[#0B6B62]')}><Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{text}</button>
  );
  const sort = (dir: 'asc' | 'desc') => { onLayout({ sort: sorted === dir ? null : { columnId: column.id, dir } }); close(); };
  return (
    <div className="space-y-1">
      {item(ArrowUp, words[0], () => sort('asc'), sorted === 'asc')}
      {item(ArrowDown, words[1], () => sort('desc'), sorted === 'desc')}
      <div className="space-y-1.5 border-y border-slate-100 px-2 py-2">
        <p className="text-xs font-medium text-slate-500">Show only where {column.label}</p>
        <select value={op} onChange={(e) => change(e.target.value as FilterOp, value)} aria-label="Condition" className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2 text-[13px]">{ops.map((o) => <option key={o} value={o}>{label(o)}</option>)}</select>
        {!blankOp && (choices
          ? <select value={value} onChange={(e) => change(op, e.target.value)} aria-label="Value" className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2 text-[13px]"><option value="">Choose</option>{choices.map((c) => <option key={c} value={c}>{c}</option>)}</select>
          : <Input value={value} onChange={(e) => change(op, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') close(); }} aria-label="Value" placeholder={dates ? 'DD-MM-YYYY' : undefined} className="h-8 text-[13px]" />)}
        {now && <button type="button" onClick={() => { setValue(''); setFilter(null); close(); }} className="text-xs text-teal-700 hover:text-teal-800">Remove this filter</button>}
      </div>
      {canGroup && item(Rows3, layout.groupBy === column.id ? 'Stop grouping' : 'Group by this column', () => { onLayout({ groupBy: layout.groupBy === column.id ? null : column.id }); close(); }, layout.groupBy === column.id)}
      <div className="grid grid-cols-2 gap-1">
        {item(ArrowLeft, 'Move left', () => onMove(-1), false, index === 0)}
        {item(ArrowRight, 'Move right', () => onMove(1), false, index === last)}
        {item(Minus, 'Narrower', () => onLayout({ widths: { ...layout.widths, [column.id]: Math.max(60, column.width - 30) } }))}
        {item(Plus, 'Wider', () => onLayout({ widths: { ...layout.widths, [column.id]: Math.min(600, column.width + 30) } }))}
      </div>
      {layout.frozen === index + 1 ? item(PinOff, 'Stop freezing columns', () => { onLayout({ frozen: 0 }); close(); }, true) : item(Pin, 'Freeze up to here', () => { onLayout({ frozen: index + 1 }); close(); }, false, index > 4)}
      {item(EyeOff, 'Hide', () => { onLayout({ hidden: [...layout.hidden.filter((h) => h !== column.id), column.id] }); close(); }, false, last === 0)}
      {onEdit && item(Pencil, 'Edit column', () => { close(); onEdit(); })}
    </div>
  );
}
