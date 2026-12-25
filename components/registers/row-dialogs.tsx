'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { addRegisterRowsAction, readRegisterHistoryAction } from '@/lib/actions/registers';
import type { Register, RegisterColumn } from '@/lib/services/registers';
import { plainCell, type CellValue, type SheetColumn } from '@/lib/services/sheet/cells';
import { ownValue, type Option } from '@/lib/services/sheet/library';
import type { SheetRecord } from '@/lib/services/sheet/rows';
import { formatDateIST, formatTimeIST } from '@/lib/utils';

export function AddRowDialog({ register, subjects, onClose, onClosed }: { register: Register; /** The clients or tasks a row can be about. */ subjects: Option[]; onClose: () => void; onClosed: () => void }) {
  const router = useRouter();
  const [title, setTitle] = React.useState('');
  const [about, setAbout] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const kind = register.belongs_to;
  const options = React.useMemo(() => subjects.map((s) => ({ ...s, searchString: s.label.toLowerCase() })), [subjects]);
  const ready = kind === 'none' ? !!title.trim() : !!about;
  const save = () => start(async () => {
    const r = await addRegisterRowsAction({ registerId: register.id, rows: [{ title, clientId: kind === 'client' ? about : null, taskId: kind === 'task' ? about : null }] }).catch(() => null);
    if (!r?.success) { setError(r?.error ?? 'Could not save. Try again'); return; }
    toast.success('Row added at the end');
    router.refresh();
    onClose();
  });
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent onCloseAutoFocus={onClosed} className="sm:max-w-md">
        <DialogHeader><DialogTitle>Add a row</DialogTitle><DialogDescription>Fill in the rest in the sheet.</DialogDescription></DialogHeader>
        <form id="add-row" className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (ready && !pending) save(); }}>
          {kind !== 'none' && <div className="space-y-1.5"><Label>{kind === 'client' ? 'Client' : 'Task'}</Label><SearchableSelect options={options} value={about} onChange={setAbout} placeholder={`Choose a ${kind}`} searchPlaceholder="Search" className="w-full" /></div>}
          <div className="space-y-1.5"><Label htmlFor="row-title">{register.row_label}</Label><Input id="row-title" value={title} maxLength={300} onChange={(e) => setTitle(e.target.value)} /></div>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        </form>
        <DialogFooter><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" form="add-row" disabled={!ready || pending}>{pending ? 'Saving…' : 'Add row'}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type Change = Extract<Awaited<ReturnType<typeof readRegisterHistoryAction>>, { success: true }>['data'][number];
/** One row on its own: everything in it, and what happened to it. */
export function RowDialog({ row, columns, custom, people, label, valueOf, onClose, onClosed }: { row: SheetRecord; columns: SheetColumn[]; custom: RegisterColumn[]; people: Option[]; label: string; valueOf: (row: SheetRecord, id: string) => CellValue; onClose: () => void; onClosed: () => void }) {
  const [changes, setChanges] = React.useState<Change[] | null>(null);
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => {
    let on = true;
    readRegisterHistoryAction(row.id).then((r) => { if (on) { if (r.success) setChanges(r.data); else setFailed(true); } }, () => { if (on) setFailed(true); });
    return () => { on = false; };
  }, [row.id]);
  const names = new Map(people.map((p) => [p.value, p.label]));
  const byId = new Map(custom.map((c) => [c.id, c]));
  const shown = (columnId: string | null, v: string | null) => {
    if (v === null) return 'blank';
    const c = byId.get(columnId ?? '');
    return c ? plainCell({ kind: c.kind, options: c.kind === 'person' ? people : undefined }, ownValue(c.kind, v)) || v : v;
  };
  const line = (c: Change) => (c.what === 'added' ? 'Added' : c.what === 'deleted' ? 'Moved to the bin' : c.what === 'restored' ? 'Brought back from the bin'
    : `${c.what === 'title' ? label : byId.get(c.column_id ?? '')?.name ?? 'A column'}: ${shown(c.column_id, c.old_value)} to ${shown(c.column_id, c.new_value)}`);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent onCloseAutoFocus={onClosed} className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>{String(row.values.title ?? row.values.client ?? row.values.task ?? 'Row')}</DialogTitle><DialogDescription>Everything in this row, and what happened to it.</DialogDescription></DialogHeader>
        <dl className="grid grid-cols-2 gap-3 text-sm">{columns.map((c) => <div key={c.id}><dt className="text-xs text-slate-500">{c.label}</dt><dd className="break-words text-slate-900">{plainCell(c, valueOf(row, c.id)) || 'Blank'}</dd></div>)}</dl>
        <section aria-label="History" className="space-y-2">
          <h3 className="text-sm font-medium text-slate-900">History</h3>
          {failed ? <p className="text-sm text-red-600">Could not read the history. Try again</p> : !changes ? <p className="text-sm text-slate-500">Reading…</p>
            : <ol className="space-y-2">{changes.map((c) => <li key={c.id} className="text-sm"><span className="break-words text-slate-900">{line(c)}</span><span className="block text-xs text-slate-500">{(c.changed_by && names.get(c.changed_by)) ?? (c.changed_by ? 'Someone who left' : 'A rule')}, {formatDateIST(c.changed_at)}, {formatTimeIST(c.changed_at)}</span></li>)}</ol>}
        </section>
      </DialogContent>
    </Dialog>
  );
}
