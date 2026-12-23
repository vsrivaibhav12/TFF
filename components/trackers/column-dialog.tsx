'use client';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { createTrackerColumnAction, updateTrackerColumnAction } from '@/lib/actions/trackers';
import { COLUMN_KINDS, COLUMN_SCOPES, KIND_LABEL, SCOPE_LABEL, type ColumnKind, type ColumnScope, type TrackerColumn } from '@/lib/services/tracker-rules';

/** A new column for the library, or a new name or choices for one that is there. */
export function ColumnDialog({ column, onSaved, onClose }: { column: TrackerColumn | null; onSaved: (c: TrackerColumn) => void; onClose: () => void }) {
  const [name, setName] = useState(column?.name ?? '');
  const [kind, setKind] = useState<ColumnKind>(column?.kind ?? 'text');
  const [scope, setScope] = useState<ColumnScope>(column?.scope ?? 'job');
  const [options, setOptions] = useState((column?.options ?? []).join('\n'));
  const [pending, start] = useTransition();
  const list = options.split('\n').map((o) => o.trim()).filter(Boolean);

  const save = () => start(async () => {
    const r = await (column ? updateTrackerColumnAction({ id: column.id, name, options: list }) : createTrackerColumnAction({ name, kind, scope: kind === 'file' ? 'job' : scope, options: list })).catch(() => null);
    if (!r?.success) { toast.error(r?.error ?? 'Could not save. Try again'); return; }
    onSaved(r.data);
    onClose();
  });
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{column ? `Edit ${column.name}` : 'New column'}</DialogTitle>
          <DialogDescription>{column ? 'This changes the column on every tracker that uses it. Values already filled in stay.' : 'It joins the library, so any service can use it.'}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5"><Label htmlFor="col-name">Name</Label><Input id="col-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></div>
          {!column && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5"><Label>Type</Label>
                <Select value={kind} onValueChange={(v) => setKind(v as ColumnKind)}><SelectTrigger aria-label="Type"><SelectValue /></SelectTrigger><SelectContent>{COLUMN_KINDS.map((k) => <SelectItem key={k} value={k}>{KIND_LABEL[k]}</SelectItem>)}</SelectContent></Select>
              </div>
              <div className="space-y-1.5"><Label>Kept</Label>
                <Select value={kind === 'file' ? 'job' : scope} onValueChange={(v) => setScope(v as ColumnScope)} disabled={kind === 'file'}><SelectTrigger aria-label="Kept"><SelectValue /></SelectTrigger><SelectContent>{COLUMN_SCOPES.map((s) => <SelectItem key={s} value={s}>{SCOPE_LABEL[s]}</SelectItem>)}</SelectContent></Select>
              </div>
              <p className="col-span-2 text-xs text-slate-500">The type and where it is kept cannot be changed later. A fact about the client, such as turnover, is typed once and shows on every tracker.</p>
            </div>
          )}
          {kind === 'choice' && <div className="space-y-1.5"><Label htmlFor="col-options">Choices, one on each line</Label><Textarea id="col-options" rows={5} value={options} onChange={(e) => setOptions(e.target.value)} placeholder={'Received\nPassword needed'} /></div>}
        </div>
        <DialogFooter><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={pending || !name.trim() || (kind === 'choice' && list.length < 2)}>{pending ? 'Saving…' : 'Save column'}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
