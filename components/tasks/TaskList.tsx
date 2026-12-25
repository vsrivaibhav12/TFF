'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Check, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { DataList, type DropTarget } from '@/components/list/DataList';
import BulkActionsBar, { type BulkActionConfig } from '@/components/sophistication/bulk-actions-bar';
import { EditableCell } from '@/components/tasks/editable-cell';
import { StatusPill, TaskCellContent, type CellContext } from '@/components/tasks/task-cells';
import { useTaskPanel } from '@/components/tasks/use-task-panel';
import { InitialsAvatar } from '@/components/ui/initials-avatar';
import { SwipeableRow } from '@/components/ui/swipeable-row';
import { useConfirm } from '@/components/ui/use-confirm';
import { bulkDeleteTasksAction, bulkUpdateTasksAction, transitionTaskAction, updateTaskAction } from '@/lib/actions/tasks';
import { saveTaskSheetAction } from '@/lib/actions/task-sheet';
import { dropEdit, taskListColumns, taskListRows, TASK_START, undoOf, type ListTask, type TaskListRow } from '@/lib/services/task-list';
import type { Edit } from '@/lib/services/sheet/rows';
import { TASK_TABLE_ID } from '@/lib/tasks/table-layout';
import type { TaskStatus } from '@/lib/validation/schemas';

export interface TaskCanDo { edit: boolean; complete: boolean; assign: boolean; delete: boolean }
interface Props {
  /** On every page. */
  total?: number;
  tasks: ListTask[]; todayIso: string; base: '/admin' | '/team'; isAdmin: boolean; can: TaskCanDo;
  people: Array<{ id: string; full_name: string }>;
  /** Open tasks each person holds, shown when a task is dragged to them. */
  load: Record<string, number>;
  leading?: React.ReactNode;
}

const STATUS_OPTIONS = [
  { value: 'pending', label: 'Pending', color: 'warning' }, { value: 'in_progress', label: 'In progress', color: 'teal' },
  { value: 'completed', label: 'Completed', color: 'success' }, { value: 'cancelled', label: 'Cancelled', color: 'outline' },
];
const PRIORITY_OPTIONS = [
  { value: 'low', label: 'Low', color: 'outline' }, { value: 'medium', label: 'Medium', color: 'warning' }, { value: 'high', label: 'High', color: 'destructive' }, { value: 'urgent', label: 'Urgent', color: 'destructive' },
];
const NOUN = { one: 'task', many: 'tasks' };
const BATCH = 50;
const LOST = 'Could not reach the server. Try again';

/** The task list of both workspaces. What a person may do decides which buttons, editors and drop places they get. */
export default function TaskList({ total, tasks, todayIso, base, isAdmin, can, people, load, leading }: Props) {
  const router = useRouter();
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [order, setOrder] = React.useState<string[]>([]);
  const [busy, setBusy] = React.useState<Set<string>>(new Set());
  const [ConfirmDialog, confirm] = useConfirm();

  const rows = React.useMemo(() => taskListRows(tasks), [tasks]);
  const columns = React.useMemo(() => {
    const names = new Map(people.map((p) => [p.id, p.full_name]));
    // Someone who has left still shows by name on the tasks they hold.
    for (const t of tasks) { const id = t.assigned_to ?? t.users_profile?.id; if (id && !names.has(id) && t.users_profile) names.set(id, t.users_profile.full_name); }
    return taskListColumns([...names].map(([value, label]) => ({ value, label })));
  }, [people, tasks]);
  const inOrder = React.useMemo(() => order.map((id) => ({ id })), [order]);
  const { openId, openRow } = useTaskPanel(inOrder);

  const targets = React.useMemo((): DropTarget[] => [
    ...(can.complete ? STATUS_OPTIONS.slice(0, 3).map((s) => ({ columnId: 'status', value: s.value, label: s.label })) : []),
    ...(can.assign ? people.map((p) => ({ columnId: 'owner', value: p.id, label: p.full_name.split(' ')[0], hint: `${load[p.id] ?? 0} open`, icon: <InitialsAvatar name={p.full_name} /> })) : []),
  ], [can.complete, can.assign, people, load]);

  /** Saves through the same action as the sheet, so every rule of the task page is applied to each task. */
  async function save(sent: Array<{ id: string; edits: Edit[] }>, done: (n: number) => string, undoing = false) {
    const names = new Map(tasks.map((t) => [t.id, t.clients?.business_name ?? t.title]));
    setBusy(new Set(sent.map((s) => s.id)));
    let saved = 0;
    const back: Array<{ id: string; edits: Edit[] }> = [];
    const left: string[] = [];
    for (let i = 0; i < sent.length; i += BATCH) {
      const part = sent.slice(i, i + BATCH);
      const r = await saveTaskSheetAction({ rows: part }).catch(() => null);
      if (!r?.success) { left.push(r?.error ?? LOST); continue; }
      for (const x of r.data) {
        const why = x.clashed.length ? 'Somebody changed it first, so it was left as it is' : x.problems[0]?.error;
        if (why) left.push(`${names.get(x.id) ?? 'A task'}: ${why}`); else saved += 1;
      }
      back.push(...undoOf(part, r.data));
    }
    setBusy(new Set());
    router.refresh();
    if (saved > 0) toast.success(undoing ? 'Put back' : done(saved), back.length && !undoing ? { duration: 10_000, action: { label: 'Undo', onClick: () => void save(back, done, true) } } : undefined);
    if (left.length) toast.error(left.length === 1 ? 'Not moved' : `${left.length} not moved`, { description: left.slice(0, 3).join('. '), duration: 9_000 });
  }

  function drop(dropped: TaskListRow[], target: { columnId: string; value: string | null; label: string }) {
    const plans = dropped.map((r) => ({ t: r.task, plan: dropEdit(r.task, target) }));
    const refused = plans.flatMap(({ t, plan }) => ('problem' in plan ? [`${t.clients?.business_name ?? t.title}: ${plan.problem}`] : []));
    if (refused.length) toast.error(refused.length === 1 ? 'Not moved' : `${refused.length} not moved`, { description: refused.slice(0, 3).join('. ') });
    const sent = plans.flatMap(({ t, plan }) => ('edit' in plan ? [{ id: t.id, edits: [plan.edit] }] : []));
    if (sent.length) void save(sent, (n) => `${n} ${n === 1 ? 'task' : 'tasks'} ${target.columnId === 'owner' ? 'given' : 'moved'} to ${target.label}`);
  }

  const answer = async (p: Promise<{ success: boolean; error?: string }>, failed: string) => {
    const r = await p.catch(() => null);
    if (r?.success) { router.refresh(); return true; }
    toast.error(r?.error ?? failed);
    return false;
  };
  const setStatus = (id: string, to: string) => answer(transitionTaskAction({ task_id: id, to_status: to as TaskStatus }), 'Could not change the status');

  const ctx: CellContext = {
    todayIso, base, canEdit: can.edit, isAdmin,
    statusSlot: can.complete ? (t) => (t.is_stuck || t.is_blocked_on_client || t.verification_status === 'pending' ? <StatusPill status={t.is_blocked_on_client && t.status !== 'completed' ? 'blocked' : t.status} stuck={t.is_stuck} toCheck={t.verification_status === 'pending'} /> : <EditableCell value={t.status} options={STATUS_OPTIONS} onSave={(v) => setStatus(t.id, v)} />) : undefined,
    prioritySlot: can.edit ? (t) => <EditableCell value={t.priority ?? ''} options={PRIORITY_OPTIONS} onSave={(v) => answer(updateTaskAction({ task_id: t.id, priority: v as 'low' }), 'Could not change the priority')} /> : undefined,
  };
  const cell = (r: TaskListRow, col: string) => <TaskCellContent col={col} t={r.task as never} ctx={ctx} />;

  const update = async (ids: string[], updates: Parameters<typeof bulkUpdateTasksAction>[0]['updates']) => {
    const r = await bulkUpdateTasksAction({ task_ids: ids, updates });
    if (!r.success) throw new Error(r.error);
    router.refresh();
    return { success: r.data.success, failed: r.data.failed };
  };
  const actions: BulkActionConfig[] = [
    ...(can.complete ? [{ type: 'select' as const, label: 'Set status', options: STATUS_OPTIONS.slice(1), onApply: async (ids: string[], to?: string) => {
      const count = { success: 0, failed: 0 };
      const queue = [...ids];
      await Promise.all(Array.from({ length: 6 }, async () => { for (let id = queue.shift(); id; id = queue.shift()) { const r = await transitionTaskAction({ task_id: id, to_status: to as TaskStatus }).catch(() => null); count[r?.success ? 'success' : 'failed'] += 1; } }));
      router.refresh();
      return count;
    } }] : []),
    ...(can.assign && can.edit ? [{ type: 'select' as const, label: 'Assignee', options: [{ value: 'unassigned', label: 'Unassigned' }, ...people.map((p) => ({ value: p.id, label: p.full_name }))], onApply: (ids: string[], to?: string) => update(ids, { assigned_to: to === 'unassigned' ? null : to }) }] : []),
    ...(can.edit ? [
      { type: 'select' as const, label: 'Priority', options: PRIORITY_OPTIONS, onApply: (ids: string[], v?: string) => update(ids, { priority: v as 'low' }) },
      { type: 'select' as const, label: 'Billable', options: [{ value: 'true', label: 'Mark as billable' }, { value: 'false', label: 'Mark non-billable' }], onApply: (ids: string[], v?: string) => update(ids, { is_billable: v === 'true' }) },
    ] : []),
    ...(can.delete ? [{ type: 'button' as const, label: 'Delete', icon: Trash2, variant: 'danger' as const, onApply: async (ids: string[]) => {
      if (!(await confirm({ title: 'Delete tasks', description: `Delete ${ids.length} ${ids.length === 1 ? 'task' : 'tasks'}?` }))) return { success: 0, failed: 0 };
      const r = await bulkDeleteTasksAction(ids);
      if (!r.success) throw new Error(r.error);
      router.refresh();
      return { success: ids.length, failed: 0 };
    } }] : []),
  ];

  return (
    <>
      <ConfirmDialog />
      <DataList<TaskListRow> id={TASK_TABLE_ID} label="Tasks" noun={NOUN} of={total} columns={columns} rows={rows} start={TASK_START} cell={cell} leading={leading}
        onRow={(e, r) => openRow(e, r.id)} openId={openId} onOrder={setOrder} rowDomId={(id) => `task-row-${id}`}
        selected={actions.length ? selected : undefined} onSelect={setSelected} targets={targets} onDrop={drop} busy={busy}
        card={(r) => {
          const card = (
            <div className="space-y-1.5 bg-white">
              <div className="flex items-start justify-between gap-2"><div className="min-w-0">{cell(r, 'sub_service')}</div><div className="shrink-0">{cell(r, 'due_date')}</div></div>
              <div className="min-w-0 text-sm text-slate-600">{cell(r, 'client')}</div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">{cell(r, 'status')}{cell(r, 'period')}{cell(r, 'owner')}</div>
            </div>
          );
          return can.complete && r.task.status !== 'completed' ? <SwipeableRow rightActions={[{ label: 'Complete', icon: <Check className="h-4 w-4" />, color: '#16A34A', onClick: () => void setStatus(r.id, 'completed').then((ok) => { if (ok) toast.success('Task marked complete'); }) }]}>{card}</SwipeableRow> : card;
        }} />
      <BulkActionsBar ids={[...selected]} onClear={() => setSelected(new Set())} actions={actions} />
    </>
  );
}
