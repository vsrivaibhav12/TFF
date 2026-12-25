'use client';

import { useRef, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import type { ActionResult } from '@/lib/actions/result';
import { toShown, type NamedColumn } from '@/lib/services/sheet/formula';

const KINDS = [
  ['text', 'Text'], ['amount', 'Amount'], ['date', 'Date'], ['choice', 'Choice from a list'], ['yesno', 'Yes or no'], ['person', 'Person'], ['reference', 'Reference number'], ['calculated', 'Calculated from other columns'],
] as const;

export interface OwnColumn { id: string; name: string; kind: string; options: string[]; formula?: string | null; is_archived: boolean }
export interface ColumnValues { name: string; options: string[]; formula: string | null }
export interface ColumnApi<C extends OwnColumn> { create: (v: ColumnValues & { kind: string; scope: string }) => Promise<ActionResult<C>>; update: (v: ColumnValues & { id: string; hidden: boolean }) => Promise<ActionResult<C>> }

/** A new column for a sheet, or a new name, choices or formula for one that is there. */
export function ColumnDialog<C extends OwnColumn>({ column, usable, scopes = [], api, about, onSaved, onClose, onClosed }: { column: C | null; /** What a formula can use. Null when this sheet has no calculated columns. */ usable: NamedColumn[] | null; /** What one value may belong to, when there is a choice. */ scopes?: Array<[string, string]>; api: ColumnApi<C>; about: string; onSaved: (c: C) => void; onClose: () => void; onClosed: () => void }) {
  const [name, setName] = useState(column?.name ?? '');
  const [kind, setKind] = useState<string>(column ? (column.formula ? 'calculated' : column.kind) : 'text');
  const [scope, setScope] = useState(scopes[0]?.[0] ?? '');
  const [options, setOptions] = useState((column?.options ?? []).join('\n'));
  const [formula, setFormula] = useState(column?.formula ? toShown(column.formula, usable ?? []) : '');
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const box = useRef<HTMLTextAreaElement>(null);
  const list = options.split('\n').map((o) => o.trim()).filter(Boolean);
  const calculated = kind === 'calculated';

  const save = (hidden: boolean) => start(async () => {
    const values = { name, options: list, formula: calculated ? formula : null };
    const r = await (column ? api.update({ id: column.id, ...values, hidden }) : api.create({ kind, scope, ...values })).catch(() => null);
    if (!r?.success) { setError(r?.error ?? 'Could not save. Try again'); return; }
    toast.success(hidden ? `${r.data.name} is hidden for everyone. What was filled in is kept` : `Saved ${r.data.name}`);
    onSaved(r.data);
    onClose();
  });
  const insert = (label: string) => {
    const at = box.current?.selectionStart ?? formula.length;
    const end = box.current?.selectionEnd ?? at;
    setFormula(`${formula.slice(0, at)}[${label}]${formula.slice(end)}`);
    box.current?.focus();
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent onCloseAutoFocus={onClosed} className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{column ? `Edit ${column.name}` : 'New column'}</DialogTitle>
          <DialogDescription>{column ? 'This changes the column for everyone. What is already filled in stays.' : about}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5"><Label htmlFor="sheet-col-name">Name</Label><Input id="sheet-col-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></div>
          {!column && (
            <div className="space-y-1.5"><Label>Type</Label>
              <Select value={kind} onValueChange={(v) => { setKind(v); setError(null); }}><SelectTrigger aria-label="Type"><SelectValue /></SelectTrigger><SelectContent>{KINDS.filter(([k]) => usable || k !== 'calculated').map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select>
              <p className="text-xs text-slate-500">The type cannot be changed later.</p>
            </div>
          )}
          {!column && scopes.length > 1 && (
            <div className="space-y-1.5"><Label>Filled in</Label>
              <Select value={scope} onValueChange={setScope}><SelectTrigger aria-label="Filled in"><SelectValue /></SelectTrigger><SelectContent>{scopes.map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select>
            </div>
          )}
          {kind === 'choice' && <div className="space-y-1.5"><Label htmlFor="sheet-col-options">Choices, one on each line</Label><Textarea id="sheet-col-options" rows={5} value={options} onChange={(e) => setOptions(e.target.value)} placeholder={'Call back\nWaiting for approval'} /></div>}
          {calculated && (
            <div className="space-y-1.5">
              <Label htmlFor="sheet-col-formula">Formula</Label>
              <Textarea ref={box} id="sheet-col-formula" rows={3} value={formula} onChange={(e) => setFormula(e.target.value)} placeholder="[Open amount] * 0.1" className="font-mono text-sm" />
              <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto" role="group" aria-label="Add a column to the formula">
                {usable!.filter((c) => c.id !== column?.id).map((c) => <button key={c.id} type="button" onClick={() => insert(c.label)} className="rounded-md border border-slate-200 px-1.5 py-0.5 text-xs text-slate-600 hover:border-slate-400">{c.label}</button>)}
              </div>
              <p className="text-xs text-slate-500">Use + - * / and brackets, or IF, MIN, MAX, ROUND, DAYS and TODAY. For example IF(DAYS([Due date], TODAY()) &gt; 90, [Open amount], 0).</p>
            </div>
          )}
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        </div>
        <DialogFooter>
          {column && !column.is_archived && <Button variant="ghost" className="text-red-600 sm:mr-auto" onClick={() => save(true)} disabled={pending}>Hide for everyone</Button>}
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={() => save(false)} disabled={pending || !name.trim() || (kind === 'choice' && list.length < 2) || (calculated && !formula.trim())}>{pending ? 'Saving…' : column?.is_archived ? 'Bring back' : 'Save column'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
