'use client';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { showCell, type CellValue, type SheetColumn } from '@/lib/services/sheet/cells';
import type { Noun } from '@/components/sheet/use-saving';
import type { PlannedCell } from '@/lib/services/sheet/clipboard';
import type { SheetRecord } from '@/lib/services/sheet/rows';

export interface Preview { title: string; cells: PlannedCell[]; same: number; outside?: number; skipped?: Array<{ line: number; text: string; why: string }> }
const SHOWN = 200;
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What a paste or a file would change, before anything is saved. */
export function PreviewDialog<R extends SheetRecord>({ preview, rows, columns, valueOf, noun, titleOf, onSave, onClose, onClosed }: {
  preview: Preview; noun: Noun; /** What tells one row from another: its name, and something beside it. */ titleOf: (row: R) => [string, string]; rows: R[]; columns: SheetColumn[]; valueOf: (row: R, columnId: string) => CellValue; onSave: (cells: PlannedCell[]) => void; onClose: () => void; onClosed: () => void;
}) {
  const good = preview.cells.filter((c) => !c.error);
  const bad = preview.cells.filter((c) => c.error);
  const rowOf = new Map(rows.map((r) => [r.id, r]));
  const columnOf = new Map(columns.map((c) => [c.id, c]));
  const changed = new Set(good.map((c) => c.rowId)).size;
  const cleared = good.filter((c) => c.value === null).length;
  const line = (c: PlannedCell) => {
    const row = rowOf.get(c.rowId);
    const column = columnOf.get(c.columnId);
    if (!row || !column) return null;
    return (
      <tr key={`${c.rowId}-${c.columnId}`} className="border-t border-slate-100 align-top">
        <td className="px-2 py-1.5"><span className="font-medium text-slate-900">{titleOf(row)[0]}</span> <span className="text-slate-500">{titleOf(row)[1]}</span></td>
        <td className="px-2 py-1.5">{column.label}</td>
        <td className="px-2 py-1.5 text-slate-500">{showCell(column, valueOf(row, column.id)) || 'Blank'}</td>
        <td className={`px-2 py-1.5 ${c.error ? 'text-red-700' : 'text-slate-900'}`}>{c.error ?? (showCell(column, c.value) || 'Blank')}</td>
      </tr>
    );
  };
  const table = (cells: PlannedCell[], last: string) => (
    <div className="max-h-64 overflow-auto rounded-lg border border-slate-200">
      <table className="w-full text-left text-[13px]">
        <thead className="sticky top-0 bg-slate-50 text-xs text-slate-500"><tr><th className="px-2 py-1.5 font-medium">{noun.one.charAt(0).toUpperCase() + noun.one.slice(1)}</th><th className="px-2 py-1.5 font-medium">Column</th><th className="px-2 py-1.5 font-medium">Now</th><th className="px-2 py-1.5 font-medium">{last}</th></tr></thead>
        <tbody>{cells.slice(0, SHOWN).map(line)}</tbody>
      </table>
      {cells.length > SHOWN && <p className="border-t border-slate-100 p-2 text-xs text-slate-500">And {cells.length - SHOWN} more.</p>}
    </div>
  );
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent onCloseAutoFocus={onClosed} className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{preview.title}</DialogTitle>
          <DialogDescription>
            {good.length ? `${count(good.length, 'cell')} on ${count(changed, noun.one, noun.many)} will change${cleared ? `, ${cleared} of them to blank` : ''}.` : 'Nothing will change.'}
            {preview.same > 0 && ` ${count(preview.same, 'cell')} already ${preview.same === 1 ? 'has' : 'have'} this value.`}
            {!!preview.outside && ` ${count(preview.outside, 'cell')} would fall outside the sheet and ${preview.outside === 1 ? 'is' : 'are'} left out.`}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {good.length > 0 && table(good, 'Will be')}
          {bad.length > 0 && <section className="space-y-1.5"><h3 className="text-sm font-medium text-slate-900">{count(bad.length, 'cell')} cannot be saved</h3>{table(bad, 'Why')}</section>}
          {!!preview.skipped?.length && (
            <section className="space-y-1.5"><h3 className="text-sm font-medium text-slate-900">{count(preview.skipped.length, 'line')} in the file left out</h3>
              <ul className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2 text-[13px]">{preview.skipped.slice(0, SHOWN).map((s) => <li key={s.line}><span className="text-slate-500">Line {s.line}</span> {s.text}. <span className="text-red-700">{s.why}</span></li>)}</ul>
            </section>
          )}
        </div>
        <DialogFooter><Button variant="ghost" onClick={onClose}>{good.length ? 'Cancel' : 'Close'}</Button>{good.length > 0 && <Button onClick={() => onSave(good)}>Save {count(good.length, 'cell')}</Button>}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
