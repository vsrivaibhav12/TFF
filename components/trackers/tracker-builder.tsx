'use client';
import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ChevronDown, Columns3, GripVertical, Info, ListChecks, Pencil, Plus, Trash2, TriangleAlert, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import BackButton from '@/components/sophistication/back-button';
import { ColumnDialog } from '@/components/trackers/column-dialog';
import { ItemSettings } from '@/components/trackers/item-settings';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useConfirm } from '@/components/ui/use-confirm';
import { publishTrackerAction } from '@/lib/actions/trackers';
import { copyItems, describe, moveItem, removeItem, startFromChecklist } from '@/lib/services/tracker-draft';
import { itemKey, KIND_LABEL, newColumnItem, newStage, SCOPE_LABEL, stagesOf, stageState, trackerProblems, type TrackerColumn, type TrackerItem } from '@/lib/services/tracker-rules';
import { cn } from '@/lib/utils';

const newId = () => crypto.randomUUID();

export function TrackerBuilder({ service, library: initial, ready, published, template, others, people, openTasks }: {
  service: { id: string; name: string; requires_verification: boolean }; library: TrackerColumn[]; ready: boolean; published: TrackerItem[] | null;
  template: Array<{ id: string; title: string }>; others: Array<{ sub_service_id: string; name: string; items: TrackerItem[] }>; people: Array<{ id: string; name: string }>; openTasks: number;
}) {
  const router = useRouter();
  const [library, setLibrary] = useState(initial);
  const [items, setItems] = useState<TrackerItem[]>(() => published ?? startFromChecklist(template, newId));
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [dialog, setDialog] = useState<TrackerColumn | 'new' | null>(null);
  const [ConfirmDialog, confirm] = useConfirm();
  const [pending, start] = useTransition();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  const columns = useMemo(() => new Map(library.map((c) => [c.id, c])), [library]);
  const names = useMemo(() => Object.fromEntries(people.map((p) => [p.id, p.name])), [people]);
  const live = useMemo(() => new Set((published ?? []).map(itemKey)), [published]);
  const shown = items.filter((i) => !i.hidden);
  const hidden = items.filter((i) => i.hidden);
  const problems = trackerProblems(items, library);
  const label = (i: TrackerItem) => (i.type === 'stage' ? i.name || 'Unnamed stage' : columns.get(i.columnId)?.name ?? 'Removed column');
  const checksTwice = service.requires_verification && stagesOf(items).some((s) => /verif|check|review/i.test(s.name));

  const change = (next: TrackerItem) => setItems((all) => all.map((i) => (itemKey(i) === itemKey(next) ? next : i)));
  const show = (key: string) => setItems((all) => all.map((i) => (itemKey(i) === key ? { ...i, hidden: false } : i)));
  function addStage() {
    const s = newStage(newId(), 'New stage');
    setItems((all) => [...all, s]);
    setOpenKey(s.id);
  }
  function addColumn(id: string) {
    setItems((all) => (all.some((i) => itemKey(i) === id) ? all.map((i) => (itemKey(i) === id ? { ...i, hidden: false } : i)) : [...all, newColumnItem(id)]));
  }
  async function copy(id: string) {
    const from = others.find((o) => o.sub_service_id === id);
    if (!from) return;
    if (shown.length > 0 && !(await confirm({ title: `Copy from ${from.name}`, description: 'This replaces the design on this page. Nothing changes for the team until you publish.' }))) return;
    // What tasks already carry is hidden rather than lost.
    setItems((all) => {
      const kept = shown.reduce((a, i) => removeItem(a, itemKey(i), live), all);
      const copied = copyItems(from.items, newId);
      const keys = new Set(copied.map(itemKey));
      return [...copied, ...kept.filter((i) => !keys.has(itemKey(i)))];
    });
  }
  async function publish() {
    const before = new Set((published ?? []).filter((i) => !i.hidden).map(itemKey));
    const fresh = stagesOf(items).filter((s) => !before.has(s.id));
    const gone = (published ?? []).filter((i) => !i.hidden && !shown.some((x) => itemKey(x) === itemKey(i)));
    const lines = [
      openTasks === 0 ? 'No task of this service is open now, so this applies to the next ones.'
        : `${openTasks} open ${openTasks === 1 ? 'task' : 'tasks'} will follow this tracker${fresh.length > 0 ? `. They cannot be completed until these are signed off where they apply: ${fresh.map((s) => s.name).join(', ')}` : ''}.`,
      gone.length > 0 ? `Hidden, with what was recorded kept: ${gone.map(label).join(', ')}.` : '',
      'Completed tasks stay as they are.',
    ].filter(Boolean);
    if (!(await confirm({ title: `Publish the ${service.name} tracker`, description: lines.join(' '), confirmText: 'Publish', isDestructive: false }))) return;
    start(async () => {
      const r = await publishTrackerAction({ sub_service_id: service.id, items }).catch(() => null);
      if (!r?.success) { toast.error(r?.error ?? 'Could not publish. Try again'); return; }
      toast.success(`Published. ${r.data.open_tasks} open ${r.data.open_tasks === 1 ? 'task follows' : 'tasks follow'} it`);
      router.push(`/admin/trackers?service=${service.id}`);
    });
  }
  const addable = library.filter((c) => !c.is_archived && !shown.some((i) => itemKey(i) === c.id));

  return (
    <div className="space-y-5">
      <ConfirmDialog />
      <BackButton href="/admin/trackers" label="Trackers" />
      <PageHeader title={`${service.name} tracker`} subtitle="Drag to set the order. Open an item to choose how it behaves." showBreadcrumbs={false}
        actions={<Button onClick={() => void publish()} disabled={pending || !ready || problems.length > 0}>{pending ? 'Publishing…' : 'Publish'}</Button>} />
      {!ready && <p className="tff-note tff-pill-warn"><Info className="h-4 w-4 shrink-0" /> Publishing and the column library work once the tracker database update is applied.</p>}
      {!published && template.length > 0 && <p className="text-sm text-slate-600">Started from this service&apos;s checklist. Sign-offs already made on it carry over.</p>}
      {checksTwice && <p className="tff-note tff-pill-warn"><Info className="h-4 w-4 shrink-0" /> Finished {service.name} tasks already wait under To check. With a checking stage here too, the work is checked twice. You can switch the other one off on the Services screen.</p>}
      {problems.length > 0 && shown.length > 0 && <ul className="tff-note tff-pill-bad flex-col items-start gap-1">{problems.map((p) => <li key={p} className="flex items-center gap-2"><TriangleAlert className="h-4 w-4 shrink-0" />{p}</li>)}</ul>}

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={addStage}><Plus className="h-4 w-4" /> Stage</Button>
        <Select value="" onValueChange={addColumn} disabled={addable.length === 0}>
          <SelectTrigger className="h-9 w-64 bg-white text-sm" aria-label="Add a column from the library"><SelectValue placeholder="Add a column from the library" /></SelectTrigger>
          <SelectContent>{addable.map((c) => <SelectItem key={c.id} value={c.id}>{c.name} ({KIND_LABEL[c.kind].toLowerCase()})</SelectItem>)}</SelectContent>
        </Select>
        <Button size="sm" variant="outline" onClick={() => setDialog('new')} disabled={!ready}><Plus className="h-4 w-4" /> New column</Button>
        {others.length > 0 && (
          <Select value="" onValueChange={(v) => void copy(v)}>
            <SelectTrigger className="h-9 w-56 bg-white text-sm" aria-label="Copy from another service"><SelectValue placeholder="Copy from another service" /></SelectTrigger>
            <SelectContent>{others.map((o) => <SelectItem key={o.sub_service_id} value={o.sub_service_id}>{o.name}</SelectItem>)}</SelectContent>
          </Select>
        )}
      </div>

      {shown.length === 0 ? <div className="tff-card px-5 py-12 text-center text-sm text-slate-500">Add the stages this work goes through, such as Prepared, Checked and Filed.</div> : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={({ active, over }) => { if (over) setItems((all) => moveItem(all, String(active.id), String(over.id))); }}>
          <SortableContext items={shown.map(itemKey)} strategy={verticalListSortingStrategy}>
            <ul className="tff-card" data-testid="tracker-items">
              {shown.map((i) => {
                const key = itemKey(i);
                const col = i.type === 'column' ? columns.get(i.columnId) : null;
                return (
                  <Row key={key} id={key} name={label(i)} icon={i.type === 'stage' ? <ListChecks className="h-4 w-4 text-teal-700" aria-hidden="true" /> : <Columns3 className="h-4 w-4 text-slate-400" aria-hidden="true" />}
                    kind={i.type === 'stage' ? 'Stage' : col ? `${KIND_LABEL[col.kind]}. ${SCOPE_LABEL[col.scope]}` : ''} rules={describe(i, items, (id) => columns.get(id)?.name ?? 'a removed column', (id) => names[id] ?? 'someone who left')}
                    open={openKey === key} onToggle={() => setOpenKey(openKey === key ? null : key)} onRemove={() => setItems((all) => removeItem(all, key, live))}
                    onEdit={col && ready && !col.task_field ? () => setDialog(col) : undefined}>
                    <ItemSettings item={i} items={items} columns={columns} people={people} onChange={change} />
                  </Row>
                );
              })}
            </ul>
          </SortableContext>
        </DndContext>
      )}

      {hidden.length > 0 && (
        <div className="space-y-2 text-sm">
          <h2 className="font-medium text-slate-900">Hidden</h2>
          <p className="text-slate-500">Not on the tracker. What was recorded is kept and returns with them.</p>
          <div className="flex flex-wrap gap-2">{hidden.map((i) => <Button key={itemKey(i)} size="sm" variant="outline" onClick={() => show(itemKey(i))}><Undo2 className="h-3.5 w-3.5" /> {label(i)}</Button>)}</div>
        </div>
      )}

      {shown.length > 0 && <Preview items={shown} columns={columns} names={names} label={label} />}
      {dialog && <ColumnDialog column={dialog === 'new' ? null : dialog} onClose={() => setDialog(null)} onSaved={(c) => {
        setLibrary((all) => [...all.filter((x) => x.id !== c.id), c].sort((a, b) => a.name.localeCompare(b.name)));
        if (dialog === 'new') addColumn(c.id);
      }} />}
    </div>
  );
}

function Row({ id, name, icon, kind, rules, open, onToggle, onRemove, onEdit, children }: {
  id: string; name: string; icon: React.ReactNode; kind: string; rules: string[]; open: boolean; onToggle: () => void; onRemove: () => void; onEdit?: () => void; children: React.ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className={cn('tff-row bg-white', isDragging && 'relative z-10 shadow-lg')}>
      <div className="flex items-center gap-2 px-3 py-2.5">
        <button type="button" className="cursor-grab touch-none rounded p-1 text-slate-400 hover:text-slate-700" aria-label={`Move ${name}`} {...attributes} {...listeners}><GripVertical className="h-4 w-4" /></button>
        {icon}
        <button type="button" onClick={onToggle} aria-expanded={open} className="min-w-0 flex-1 text-left">
          <span className="block text-sm font-medium text-slate-900">{name}</span>
          <span className="block text-xs text-slate-500">{[kind, ...rules].filter(Boolean).join('. ')}</span>
        </button>
        {onEdit && <Button size="icon" variant="ghost" className="h-8 w-8" onClick={onEdit} aria-label={`Edit the column ${name}`} title="Rename or change choices"><Pencil className="h-3.5 w-3.5" /></Button>}
        <Button size="icon" variant="ghost" className="h-8 w-8" onClick={onRemove} aria-label={`Remove ${name}`} title="Remove"><Trash2 className="h-3.5 w-3.5" /></Button>
        <Button size="icon" variant="ghost" className="h-8 w-8" onClick={onToggle} aria-label={`${open ? 'Close' : 'Open'} ${name}`}><ChevronDown className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} /></Button>
      </div>
      {open && <div className="border-t border-slate-100 bg-slate-50 px-4 py-4">{children}</div>}
    </li>
  );
}

/** How a new job would look, using the same rules as the tracker. */
function Preview({ items, columns, names, label }: { items: TrackerItem[]; columns: Map<string, TrackerColumn>; names: Record<string, string>; label: (i: TrackerItem) => string }) {
  const job = { signed: {}, values: {} };
  const cell = (i: TrackerItem) => {
    if (i.type === 'column') return <span className="text-slate-400">Add</span>;
    const st = stageState(i, items, job, { id: '', isAdmin: false }, { columns, people: names });
    if (st.state === 'waiting' || st.state === 'others') return <span className="text-xs text-slate-500">{st.why}</span>;
    return st.state === 'not_needed' ? <span className="text-xs text-slate-500">Not needed</span> : <span className="rounded-md border border-slate-200 px-2 py-1 text-xs font-medium">Sign off</span>;
  };
  const th = 'whitespace-nowrap px-3 py-2.5 text-left text-xs font-medium text-slate-500';
  return (
    <section className="space-y-2" aria-label="Preview">
      <h2 className="text-sm font-medium text-slate-900">Preview of a new job</h2>
      <div className="tff-card overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead><tr className="border-b border-[#E8EAEE]">{['Client', 'Person', 'Target', 'Due'].map((h) => <th key={h} className={th}>{h}</th>)}{items.map((i) => <th key={itemKey(i)} className={th}>{label(i)}</th>)}<th className={th}>Notes</th></tr></thead>
          <tbody><tr><td className="whitespace-nowrap px-3 py-3 font-medium">Sample client</td><td className="px-3 text-slate-500">Name</td><td className="px-3 text-slate-400">Add</td><td className="px-3 text-slate-500">Date</td>{items.map((i) => <td key={itemKey(i)} className="whitespace-nowrap px-3">{cell(i)}</td>)}<td className="px-3 text-slate-400">Add</td></tr></tbody>
        </table>
      </div>
    </section>
  );
}
