// The task list: what each column holds, and what dropping a task somewhere asks for. Pure.
import type { ListRow } from '@/components/list/DataList';
import type { ListColumn, ListStart } from '@/lib/services/list-layout';
import type { Edit, RowSaved } from '@/lib/services/sheet/rows';
import { formatPeriodColumns } from '@/lib/periods';
import { displayTaskName } from '@/lib/utils';

export interface ListTask {
  id: string; task_number: string | null; title: string; status: string; priority: string; due_date: string | null; assigned_to?: string | null;
  period_year?: number | null; period_month?: number | null; period_quarter?: number | null; period_key?: string | null;
  is_stuck?: boolean | null; is_blocked_on_client?: boolean | null; is_verified?: boolean; verification_status?: string | null;
  clients?: { business_name: string } | null; users_profile?: { id?: string; full_name: string } | null; other_assignees?: string[];
  sub_services?: { id: string; code: string; name: string } | null; labels?: { code: string; display_name: string; color_hex: string | null }[];
  progress_pct?: number; step_total?: number; step_completed?: number; minutes_logged?: number;
  [k: string]: unknown;
}

export const TASK_STATUSES = [
  { value: 'pending', label: 'Pending' }, { value: 'in_progress', label: 'In progress' }, { value: 'waiting', label: 'Waiting on client' }, { value: 'stuck', label: 'Stuck' },
  { value: 'to_check', label: 'To check' }, { value: 'completed', label: 'Completed' }, { value: 'cancelled', label: 'Cancelled' },
];
const PRIORITY = [{ value: 'urgent', label: 'Urgent' }, { value: 'high', label: 'High' }, { value: 'medium', label: 'Medium' }, { value: 'low', label: 'Low' }];
export const TASK_START: ListStart = { sort: { columnId: 'due_date', dir: 'asc' }, density: 'compact' };

/** What a task's status says at a glance. What needs attention comes before the plain status. */
export function shownStatus(t: Pick<ListTask, 'status' | 'is_stuck' | 'is_blocked_on_client' | 'verification_status'>): string {
  if (t.status === 'completed') return t.verification_status === 'pending' ? 'to_check' : 'completed';
  if (t.status === 'cancelled') return 'cancelled';
  return t.is_stuck ? 'stuck' : t.is_blocked_on_client ? 'waiting' : t.status;
}

/** The ids are the ones saved views already use. */
export function taskListColumns(people: Array<{ value: string; label: string }>): ListColumn[] {
  return [
    { id: 'task_number', label: 'Number', kind: 'reference', width: 90, off: true },
    { id: 'sub_service', label: 'Task', kind: 'text', width: 180, fixed: true, grow: true },
    { id: 'client', label: 'Client', kind: 'text', width: 175, fixed: true, grow: true },
    { id: 'period', label: 'Period', kind: 'text', width: 98 },
    { id: 'progress', label: 'Steps', kind: 'amount', width: 72, hint: '% done' },
    { id: 'due_date', label: 'Due', kind: 'date', width: 98, fixed: true },
    { id: 'status', label: 'Status', kind: 'choice', width: 130, options: TASK_STATUSES },
    { id: 'time_spent', label: 'Time', kind: 'amount', width: 76, hint: 'hours' },
    { id: 'owner', label: 'Owner', kind: 'person', width: 118, options: people },
    { id: 'labels', label: 'Labels', kind: 'text', width: 140, off: true },
    { id: 'priority', label: 'Priority', kind: 'choice', width: 100, options: PRIORITY, off: true },
    { id: 'verified', label: 'Verified', kind: 'yesno', width: 95, off: true },
  ];
}

const RANK = new Map(PRIORITY.map((p, i) => [p.value, i]));
/** Months, quarters and years in the order they end. */
const periodOrder = (t: ListTask) => (t.period_year ? t.period_year * 100 + (t.period_month ?? (t.period_quarter ? t.period_quarter * 3 : 0)) : null);

export type TaskListRow = ListRow & { task: ListTask };
export function taskListRows(tasks: ListTask[]): TaskListRow[] {
  return tasks.map((t) => ({
    id: t.id, task: t,
    values: {
      task_number: t.task_number, sub_service: displayTaskName(t as never), client: t.clients?.business_name ?? null, period: formatPeriodColumns(t as never) || null,
      progress: t.step_total ? t.progress_pct ?? 0 : null, due_date: t.due_date, status: shownStatus(t), time_spent: t.minutes_logged ? Math.round((t.minutes_logged / 60) * 100) / 100 : null,
      owner: t.assigned_to ?? t.users_profile?.id ?? null, labels: t.labels?.map((l) => l.display_name).join(', ') || null, priority: t.priority, verified: t.is_verified ? 'Yes' : 'No',
    },
    sorts: {
      period: periodOrder(t), status: TASK_STATUSES.findIndex((s) => s.value === shownStatus(t)), priority: RANK.get(t.priority) ?? 9, owner: t.users_profile?.full_name ?? null,
    },
  }));
}

/** The change a drop asks for, sent the way the tasks sheet sends one, or why it cannot be made this way. */
export function dropEdit(t: ListTask, target: { columnId: string; value: string | null }): { edit: Edit } | { problem: string } {
  if (target.columnId === 'owner') return { edit: { columnId: 'person', seen: t.assigned_to ?? null, value: target.value } };
  if (t.status === target.value) return { problem: t.is_stuck ? 'It is marked as stuck. Open it to clear that' : t.is_blocked_on_client ? 'It waits on the client. Open it to clear that' : 'It is already there' };
  if (t.is_stuck && target.value === 'completed') return { problem: 'It is marked as stuck. Open it to clear that' };
  return { edit: { columnId: 'status', seen: t.status, value: target.value } };
}

/** What puts a saved change back, for the ones that can go back: a finished task is reopened with a reason instead. */
export function undoOf(sent: Array<{ id: string; edits: Edit[] }>, saved: RowSaved[]): Array<{ id: string; edits: Edit[] }> {
  const answers = new Map(saved.map((r) => [r.id, r]));
  return sent.flatMap(({ id, edits }) => {
    const r = answers.get(id);
    const back = edits.filter((e) => r && e.columnId in r.now && !r.clashed.includes(e.columnId) && !r.problems.some((p) => p.columnId === e.columnId) && !(e.columnId === 'status' && e.value === 'completed'))
      .map((e): Edit => ({ columnId: e.columnId, seen: e.value, value: e.seen }));
    return back.length ? [{ id, edits: back }] : [];
  });
}
