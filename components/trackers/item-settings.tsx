'use client';
import type { ReactNode } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { MultiSelect } from '@/components/ui/multi-select';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { stagesOf, type ColumnItem, type Condition, type StageItem, type TrackerColumn, type TrackerItem } from '@/lib/services/tracker-rules';

type Person = { id: string; name: string };
const NONE = '__none';

function Choose({ label, value, onChange, options, none }: { label: string; value: string | null; onChange: (v: string | null) => void; options: Array<{ id: string; name: string }>; none?: string }) {
  return (
    <Select value={value ?? NONE} onValueChange={(v) => onChange(v === NONE ? null : v)}>
      <SelectTrigger className="h-9 bg-white text-sm" aria-label={label}><SelectValue placeholder="Choose" /></SelectTrigger>
      <SelectContent>{none && <SelectItem value={NONE}>{none}</SelectItem>}{options.map((o) => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}</SelectContent>
    </Select>
  );
}
const Field = ({ label, children }: { label: string; children: ReactNode }) => <div className="space-y-1.5"><Label className="text-xs text-slate-600">{label}</Label>{children}</div>;
const Tick = ({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) => (
  <label className="flex items-center gap-2 text-sm text-slate-700"><Checkbox checked={checked} onCheckedChange={(v) => onChange(v === true)} />{children}</label>
);

function ConditionEditor({ value, onChange, columns }: { value: Condition | null; onChange: (c: Condition | null) => void; columns: TrackerColumn[] }) {
  const col = columns.find((c) => c.id === value?.columnId);
  const ops = [{ id: 'filled', name: 'is filled in' }, { id: 'is', name: 'is' }, ...(col?.kind === 'amount' ? [{ id: 'above', name: 'is above' }, { id: 'below', name: 'is below' }] : [])];
  const list = col?.kind === 'choice' ? col.options : col?.kind === 'yesno' ? ['Yes', 'No'] : null;
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      <Choose label="Condition column" none="Always" value={value?.columnId ?? null} options={columns.map((c) => ({ id: c.id, name: `If ${c.name}` }))} onChange={(id) => onChange(id ? { columnId: id, op: 'filled', value: '' } : null)} />
      {value && <Choose label="Condition" value={value.op} options={ops} onChange={(op) => onChange({ ...value, op: (op ?? 'filled') as Condition['op'], value: '' })} />}
      {value && value.op !== 'filled' && (list
        ? <Choose label="Condition value" value={value.value || null} options={list.map((o) => ({ id: o, name: o }))} onChange={(v) => onChange({ ...value, value: v ?? '' })} />
        : <Input className="h-9 bg-white" aria-label="Condition value" inputMode={col?.kind === 'amount' ? 'decimal' : undefined} value={value.value} placeholder={col?.kind === 'amount' ? '50000000' : 'Value'} onChange={(e) => onChange({ ...value, value: e.target.value })} />)}
    </div>
  );
}

/** What one stage or column does: the menu of behaviours. */
export function ItemSettings({ item, items, columns, people, onChange }: { item: TrackerItem; items: TrackerItem[]; columns: Map<string, TrackerColumn>; people: Person[]; onChange: (i: TrackerItem) => void }) {
  const inTracker = items.flatMap((i) => (i.type === 'column' && !i.hidden && columns.has(i.columnId) ? [columns.get(i.columnId)!] : []));
  const staff = people.map((p) => ({ value: p.id, label: p.name }));
  const who = (label: string, blank: string) => <Field label={label}><MultiSelect options={staff} value={item.people} onChange={(v) => onChange({ ...item, people: v })} placeholder={blank} className="bg-white" /></Field>;

  if (item.type === 'column') {
    const set = (c: Partial<ColumnItem>) => onChange({ ...item, ...c });
    const col = columns.get(item.columnId);
    const choices = col?.kind === 'choice' ? col.options : col?.kind === 'yesno' ? ['Yes', 'No'] : null;
    return (
      <div className="grid gap-4 md:grid-cols-2">
        {who('Who can fill it in', 'Anyone who can edit the task')}
        {choices && <Field label="Waiting on the client when it is"><Choose label="Waiting on the client when" none="Never" value={item.waitingWhen} options={choices.map((c) => ({ id: c, name: c }))} onChange={(v) => set({ waitingWhen: v })} /></Field>}
        <div className="md:col-span-2"><Field label="When it applies"><ConditionEditor value={item.onlyIf} onChange={(c) => set({ onlyIf: c })} columns={inTracker.filter((c) => c.id !== item.columnId)} /></Field></div>
      </div>
    );
  }
  const set = (s: Partial<StageItem>) => onChange({ ...item, ...s });
  const then = (t: Partial<StageItem['then']>) => set({ then: { ...item.then, ...t } });
  const others = stagesOf(items).filter((s) => s.id !== item.id).map((s) => ({ id: s.id, name: s.name }));
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Field label="Name"><Input className="h-9 bg-white" value={item.name} maxLength={60} onChange={(e) => set({ name: e.target.value })} aria-label="Stage name" /></Field>
      {who('Who can sign it off', 'Anyone who can complete tasks')}
      <Field label="Opens after"><Choose label="Opens after" none="Any time" value={item.after} options={others} onChange={(v) => set({ after: v })} /></Field>
      <Field label="Must be someone other than who did"><Choose label="Must be someone other than who did" none="No restriction" value={item.notSameAs} options={others} onChange={(v) => set({ notSameAs: v })} /></Field>
      <div className="md:col-span-2"><Field label="When it applies"><ConditionEditor value={item.onlyIf} onChange={(c) => set({ onlyIf: c })} columns={inTracker} /></Field></div>
      <Field label="Must be filled in first"><MultiSelect options={inTracker.map((c) => ({ value: c.id, label: c.name }))} value={item.requires} onChange={(v) => set({ requires: v })} placeholder="Nothing" className="bg-white" /></Field>
      <Field label="Then tell"><MultiSelect options={staff} value={item.then.notify} onChange={(v) => then({ notify: v })} placeholder="Nobody" className="bg-white" /></Field>
      <div className="space-y-2 md:col-span-2">
        <Tick checked={item.then.notifyAssignee} onChange={(v) => then({ notifyAssignee: v })}>Tell the person the task is assigned to</Tick>
        <Tick checked={item.then.askFee} onChange={(v) => then({ askFee: v })}>Ask for the bill number and fee</Tick>
        <Tick checked={item.then.complete} onChange={(v) => then({ complete: v })}>Complete the task</Tick>
      </div>
    </div>
  );
}
