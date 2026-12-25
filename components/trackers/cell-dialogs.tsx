'use client';

import { useRef, useState } from 'react';
import { Check, Paperclip, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { ValueInput } from '@/components/trackers/value-input';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { attachTrackerFileAction, openTrackerFileAction, signStageAction, undoStageAction } from '@/lib/actions/trackers';
import { MAX_TRACKER_FILE, type StageItem, type TrackerColumn } from '@/lib/services/tracker-rules';
import type { TrackerRow } from '@/lib/services/tracker-view';
import { formatDateIST } from '@/lib/utils';

interface Common { row: TrackerRow; onDone: () => void; onClose: () => void; onClosed: () => void }
const COULD_NOT = 'Could not save. Try again';

/** Sign a stage and say how it went. Used by the dialog and by the one-click sign-off. */
export async function sign(stage: StageItem, row: TrackerRow, onDone: () => void, extra: Pick<Parameters<typeof signStageAction>[0], 'values' | 'bill'> = {}): Promise<boolean> {
  const r = await signStageAction({ task_id: row.taskId, stage_id: stage.id, ...extra }).catch(() => null);
  if (!r?.success) toast.error(r?.error ?? COULD_NOT);
  else if (r.data.note) toast.warning(r.data.note);
  else {
    const undo = async () => { const u = await undoStageAction({ task_id: row.taskId, stage_id: stage.id }).catch(() => null); if (u?.success) toast.success('Sign-off undone'); else toast.error(u?.error ?? COULD_NOT); onDone(); };
    toast.success(r.data.completed ? `${stage.name} signed for ${row.client} and the task is completed` : `${stage.name} signed for ${row.client}`, r.data.completed ? undefined : { action: { label: 'Undo', onClick: undo } });
  }
  onDone();
  return !!r?.success;
}

/** What a stage asks before it can be signed, or, once signed, who signed it. */
export function StageDialog({ stage, row, columns, people, bill: askBill, onDone, onClose, onClosed }: Common & { stage: StageItem; columns: Map<string, TrackerColumn>; people: Record<string, string>; bill: boolean }) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [bill, setBill] = useState({ reference: row.billReference, amount: row.billAmount ? String(row.billAmount) : '' });
  const [busy, setBusy] = useState(false);
  const st = row.stages[stage.id];
  const missing = st?.state === 'ready' ? st.missing : [];
  const files = missing.filter((id) => columns.get(id)?.kind === 'file');
  const typed = missing.filter((id) => columns.get(id)?.kind !== 'file');
  const amount = Number(bill.amount.replace(/[,\s]/g, ''));

  const submit = async () => {
    setBusy(true);
    const saved = await sign(stage, row, onDone, { values, ...(askBill && bill.amount.trim() ? { bill: { reference: bill.reference, amount } } : {}) });
    setBusy(false);
    if (saved) onClose();
  };
  const undo = async () => {
    setBusy(true);
    const r = await undoStageAction({ task_id: row.taskId, stage_id: stage.id }).catch(() => null);
    setBusy(false);
    if (r?.success) onClose(); else toast.error(r?.error ?? COULD_NOT);
    onDone();
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-sm" onCloseAutoFocus={onClosed}>
        <DialogHeader><DialogTitle>{stage.name}</DialogTitle><DialogDescription>{row.client}{row.registration ? `, ${row.registration}` : ''}</DialogDescription></DialogHeader>
        {st?.state === 'done' ? (
          <>
            <p className="text-sm text-slate-900">Signed by {st.signed.byName ?? 'someone who left'} on {formatDateIST(st.signed.at)}.</p>
            <DialogFooter><Button variant="ghost" onClick={onClose}>Close</Button><Button variant="outline" disabled={busy} onClick={undo}><RotateCcw className="mr-1 h-4 w-4" />Undo sign-off</Button></DialogFooter>
          </>
        ) : (
          <form className="space-y-3 text-sm" onSubmit={(e) => { e.preventDefault(); submit(); }}>
            {files.map((id) => <p key={id} className="text-slate-600">Attach {columns.get(id)?.name} in its column first.</p>)}
            {typed.map((id) => <div key={id} className="space-y-1"><Label className="text-xs">{columns.get(id)?.name}</Label><ValueInput column={columns.get(id)!} people={people} value={values[id] ?? ''} onChange={(v) => setValues((x) => ({ ...x, [id]: v }))} /></div>)}
            {askBill && (
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1"><Label className="text-xs" htmlFor="stage-bill">Bill number</Label><Input id="stage-bill" className="h-9" value={bill.reference} onChange={(e) => setBill({ ...bill, reference: e.target.value })} /></div>
                <div className="space-y-1"><Label className="text-xs" htmlFor="stage-fee">Fee</Label><Input id="stage-fee" className="h-9" inputMode="decimal" value={bill.amount} onChange={(e) => setBill({ ...bill, amount: e.target.value })} /></div>
                {!row.billable && <p className="col-span-2 text-xs text-slate-500">This task is marked as not billable, so these can stay blank.</p>}
              </div>
            )}
            <DialogFooter><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || files.length > 0 || typed.some((id) => !values[id]?.trim()) || (askBill && !!bill.amount.trim() && !(amount >= 0))}><Check className="mr-1 h-4 w-4" />{busy ? 'Saving…' : 'Sign off'}</Button></DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Open the file in a cell, or attach one. */
export function FileDialog({ column, row, canAttach, onDone, onClose, onClosed }: Common & { column: TrackerColumn; canAttach: boolean }) {
  const [busy, setBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const cell = row.cells[column.id];
  const open = async () => {
    setBusy(true);
    const r = await openTrackerFileAction(cell.value).catch(() => null);
    setBusy(false);
    if (r?.success) window.location.assign(r.data.url); else toast.error(r?.error ?? 'This file could not be opened');
  };
  const attach = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > MAX_TRACKER_FILE) { toast.error('The file must be 4 MB or less'); return; }
    const form = new FormData();
    form.set('task_id', row.taskId); form.set('column_id', column.id); form.set('file', f);
    setBusy(true);
    const r = await attachTrackerFileAction(form).catch(() => null);
    setBusy(false);
    if (r?.success) { toast.success(`${column.name} attached for ${row.client}`); onClose(); } else toast.error(r?.error ?? COULD_NOT);
    onDone();
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-sm" onCloseAutoFocus={onClosed}>
        <DialogHeader><DialogTitle>{column.name}</DialogTitle><DialogDescription>{row.client}{row.registration ? `, ${row.registration}` : ''}</DialogDescription></DialogHeader>
        <p className="break-words text-sm text-slate-900">{cell?.shown || 'No file yet. It can be up to 4 MB.'}</p>
        <DialogFooter>
          {canAttach && <Button variant="outline" disabled={busy} onClick={() => picker.current?.click()}><Paperclip className="mr-1 h-4 w-4" />{cell?.value ? 'Replace' : 'Choose a file'}</Button>}
          {cell?.value && <Button disabled={busy} onClick={open}>Open file</Button>}
          <input ref={picker} type="file" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; attach(f); }} />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
