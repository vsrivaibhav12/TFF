'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { History, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { AddRowDialog, RowDialog } from '@/components/registers/row-dialogs';
import { ColumnDialog, type ColumnApi } from '@/components/sheet/ColumnDialog';
import { Sheet } from '@/components/sheet/Sheet';
import { cellApi } from '@/components/sheet/use-saving';
import { Button } from '@/components/ui/button';
import { addRegisterRowsAction, createRegisterColumnAction, saveRegisterRowsAction, setRegisterRowDeletedAction, updateRegisterColumnAction } from '@/lib/actions/registers';
import { linesToAdd, REGISTER_LAYOUT, registerColumns, registerImport, type Register, type RegisterColumn } from '@/lib/services/registers';
import type { SheetView } from '@/lib/services/sheet/layout';
import type { Option } from '@/lib/services/sheet/library';
import { makeValueOf, usableInFormulas } from '@/lib/services/sheet/own-formula';
import type { SheetRecord } from '@/lib/services/sheet/rows';

export interface RegisterSheetProps { register: Register; rows: SheetRecord[]; readAt: number; custom: RegisterColumn[]; people: Option[]; subjects: Option[]; views: SheetView[]; canEdit: boolean; meId: string; isAdmin: boolean; today: string }

const NOUN = { one: 'row', many: 'rows' };
const SEARCH_IN = ['title', 'client', 'task'];
const nameOf = (r: SheetRecord) => String(r.values.title ?? r.values.client ?? r.values.task ?? 'this row');

/** Lines of the file that have no row yet, added on the person's word before the rest is brought in. */
function NewLines({ registerId, plan }: { registerId: string; plan: ReturnType<typeof linesToAdd> }) {
  const router = useRouter();
  const [busy, start] = React.useTransition();
  if (plan.add.length === 0 && plan.unknown.length === 0) return null;
  const add = () => start(async () => {
    const r = await addRegisterRowsAction({ registerId, rows: plan.add.map((a) => ({ ...a, taskId: null })) }).catch(() => null);
    if (!r?.success) { toast.error(r?.error ?? 'Could not add the rows. Try again'); return; }
    toast.success(`${r.data.length} ${r.data.length === 1 ? 'row' : 'rows'} added. See the changes to fill them in`);
    router.refresh();
  });
  return (
    <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
      {plan.add.length > 0 && <p className="text-slate-900">{plan.add.length} {plan.add.length === 1 ? 'line has' : 'lines have'} no row yet, such as {plan.add[0].title}.</p>}
      {plan.unknown.length > 0 && <p className="text-amber-700">Left out, no single client you can see has this name: {plan.unknown.slice(0, 5).join(', ')}{plan.unknown.length > 5 ? ` and ${plan.unknown.length - 5} more` : ''}.</p>}
      {plan.add.length > 0 && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={add}>{busy ? 'Adding…' : `Add ${plan.add.length} ${plan.add.length === 1 ? 'row' : 'rows'}`}</Button>}
    </div>
  );
}

export default function RegisterSheet({ register, rows, custom: given, people, subjects, canEdit, ...rest }: RegisterSheetProps) {
  const router = useRouter();
  const [custom, setCustom] = React.useState(given);
  const [adding, setAdding] = React.useState(false);
  const [looking, setLooking] = React.useState<SheetRecord | null>(null);
  const columns = React.useMemo(() => registerColumns(register, custom, people, canEdit), [register, custom, people, canEdit]);
  const valueOf = React.useMemo(() => makeValueOf<SheetRecord>(custom, rest.today), [custom, rest.today]);
  const api = React.useMemo(() => cellApi<SheetRecord>((i) => saveRegisterRowsAction({ registerId: register.id, ...i })), [register.id]);
  const columnApi = React.useMemo<ColumnApi<RegisterColumn>>(() => ({
    create: (v) => createRegisterColumnAction({ registerId: register.id, name: v.name, kind: v.kind, options: v.options, formula: v.formula }),
    update: (v) => updateRegisterColumnAction({ registerId: register.id, ...v }),
  }), [register.id]);
  const remove = async (row: SheetRecord) => {
    const send = (deleted: boolean) => setRegisterRowDeletedAction({ registerId: register.id, rowId: row.id, deleted }).catch(() => null);
    const r = await send(true);
    if (!r?.success) { toast.error(r?.error ?? 'Could not move it. Try again'); return; }
    router.refresh();
    toast.success(`${nameOf(row)} is in the bin`, { duration: 10000, action: { label: 'Undo', onClick: () => void send(false).then((u) => { if (!u?.success) toast.error(u?.error ?? 'Could not bring it back. Look in the bin'); router.refresh(); }) } });
  };

  return (
    <>
      <Sheet {...rest} rows={rows} people={people} columns={columns} cellOf={valueOf} api={api} canChange={canEdit}
        label={register.name} noun={NOUN} scope={`register:${register.id}`} layoutRules={REGISTER_LAYOUT} viewHint="Still open" viewNote={register.belongs_to === 'none' ? 'Everyone who can open this register sees the same rows.' : `Each person still sees only the rows of ${register.belongs_to}s they may see.`}
        memory={`tff-register-${register.id}:${rest.meId}`} searchIn={SEARCH_IN} searchHint={register.belongs_to === 'none' ? register.row_label : `${register.row_label} or client`} nameOf={nameOf} titleOf={(r) => [nameOf(r), String(r.values.client ?? '')]}
        importing={{
          rules: registerImport(register),
          about: register.belongs_to === 'task' ? `Lines are matched by ${register.row_label.toLowerCase()}. Rows about tasks are added one at a time, not from a file.` : `Lines are matched by ${register.row_label.toLowerCase()}${register.belongs_to === 'client' ? ' and client name' : ''}. Lines with no row yet can be added.`,
          extra: (lines, mapping) => <NewLines registerId={register.id} plan={linesToAdd({ lines, mapping, rows, belongsTo: register.belongs_to, clients: subjects })} />,
        }}
        own={{
          columns: custom,
          dialog: (edit, all, close, closed) => (
            <ColumnDialog column={edit === 'new' ? null : custom.find((c) => c.id === edit.id) ?? null} usable={usableInFormulas(all)} api={columnApi}
              about="It belongs to this register only. Keep passwords and PINs in the credentials vault." onClose={close} onClosed={closed} onSaved={(c) => setCustom((l) => (l.some((x) => x.id === c.id) ? l.map((x) => (x.id === c.id ? c : x)) : [...l, c]))} />
          ),
        }}
        onOpen={setLooking}
        actions={(current) => (
          <>
            <Button size="sm" variant="outline" disabled={!current} onClick={() => { if (current) setLooking(current); }}><History className="mr-1 h-4 w-4" />Row history</Button>
            {canEdit && <Button size="sm" variant="ghost" disabled={!current} onClick={() => { if (current) void remove(current); }}><Trash2 className="mr-1 h-4 w-4" />Move to bin</Button>}
            {canEdit && <Button size="sm" variant="teal" onClick={() => setAdding(true)}><Plus className="mr-1 h-4 w-4" />Add row</Button>}
          </>
        )}
        help="" fileName={register.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'register'} />
      {adding && <AddRowDialog register={register} subjects={subjects} onClose={() => setAdding(false)} onClosed={() => undefined} />}
      {looking && <RowDialog row={looking} columns={columns} custom={custom} people={people} label={register.row_label} valueOf={valueOf} onClose={() => setLooking(null)} onClosed={() => undefined} />}
    </>
  );
}
