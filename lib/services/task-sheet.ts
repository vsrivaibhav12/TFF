// The tasks sheet: its columns and rows. What an edit may do is decided by the task services, as on the task page. Pure.
import type { CellKind, CellValue, SheetColumn } from '@/lib/services/sheet/cells';
import type { ImportRules } from '@/lib/services/sheet/import';
import type { LayoutRules } from '@/lib/services/sheet/layout';
import { OWN, ownColumn, ownId, ownValue, type Option } from '@/lib/services/sheet/library';
import type { SheetRecord } from '@/lib/services/sheet/rows';
import type { TrackerColumn } from '@/lib/services/tracker-rules';
import { formatPeriodColumns } from '@/lib/periods';

export interface TaskCan { edit: boolean; assign: boolean; complete: boolean }
export const TASK_LAYOUT: LayoutRules = { hidden: ['number', 'also', 'arn', 'bill_ref', 'bill_amount', 'waiting', 'finished', 'gst'], groupBy: null, askFirst: OWN };
export const TASK_IMPORT: ImportRules = {
  key: 'number', keyName: 'task number', rowName: 'task', none: 'No task in this list has this number', many: 'More than one task has this number',
  aliases: { 'task no': 'number', 'task no.': 'number', number: 'number', 'due date': 'due', 'assigned to': 'person', assignee: 'person' },
};
export const STATUS_LABEL: Record<string, string> = { pending: 'Pending', in_progress: 'In progress', completed: 'Completed', cancelled: 'Cancelled' };
export const PRIORITIES: Option[] = [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['urgent', 'Urgent']].map(([value, label]) => ({ value, label }));

/** Columns that hold a field of the task itself, and the field. */
export const TASK_FIELD: Record<string, string> = { title: 'title', priority: 'priority', due: 'due_date', arn: 'arn_reference', bill_ref: 'bill_reference', bill_amount: 'bill_amount' };

export function taskColumns(custom: TrackerColumn[], people: Option[], can: TaskCan): SheetColumn[] {
  const no = (ok: boolean, what: string) => (ok ? undefined : `You do not have permission to ${what}`);
  const read = (id: string, label: string, kind: CellKind, width: number, over: Partial<SheetColumn> = {}): SheetColumn => ({ id, label, kind, width, locked: true, why: 'Open the task to change this', ...over });
  const edit = (id: string, label: string, kind: CellKind, width: number, why: string | undefined, over: Partial<SheetColumn> = {}): SheetColumn => ({ id, label, kind, width, locked: !!why, why, ...over });
  const change = no(can.edit, 'change tasks');
  const list: SheetColumn[] = [
    read('client', 'Client', 'text', 220), read('number', 'Task number', 'reference', 120), edit('title', 'Task', 'text', 260, change, { required: true }),
    read('service', 'Service', 'text', 160), read('period', 'Period', 'text', 110), read('gst', 'GST registration', 'text', 150),
    edit('status', 'Status', 'choice', 120, no(can.complete, 'change the status'), {
      required: true, single: 'Change the status one task at a time', options: ['pending', 'in_progress', 'completed'].map((s) => ({ value: s, label: STATUS_LABEL[s] })), labels: STATUS_LABEL,
    }),
    edit('due', 'Due', 'date', 115, change), edit('person', 'Person', 'person', 150, no(can.assign, 'assign tasks'), { options: people }), read('also', 'Others on it', 'text', 160),
    edit('priority', 'Priority', 'choice', 105, change, { required: true, options: PRIORITIES }),
    read('waiting', 'Waiting on client', 'yesno', 130), edit('arn', 'ARN', 'reference', 140, change), edit('bill_ref', 'Bill number', 'text', 120, change),
    edit('bill_amount', 'Bill amount', 'amount', 120, change, { total: true }), read('finished', 'Finished on', 'date', 115),
  ];
  const taken = new Set(list.map((c) => c.label.toLowerCase()));
  // The library's ARN and bill columns show fields of the task, which are above already. Files are added on the task's tracker.
  const own = custom.filter((c) => c.scope === 'job' && !c.is_archived && !c.task_field && c.kind !== 'file');
  return [...list, ...own.map((c) => ownColumn(c, { people, locked: no(can.edit || can.complete, 'change tasks'), taken }))];
}

export interface SheetTask {
  id: string; task_number: string | null; title: string; status: string; priority: string; due_date: string | null; completed_date: string | null;
  period_key: string | null; period_year: number | null; period_month: number | null; period_quarter: number | null;
  assigned_to: string | null; also: string[]; is_blocked_on_client: boolean | null; arn_reference: string | null; bill_reference: string | null; bill_amount: number | null;
  client: string; service: string; gst: string;
}

export function taskCells(t: Omit<SheetTask, 'client' | 'service' | 'gst' | 'also' | 'period_key' | 'period_year' | 'period_month' | 'period_quarter' | 'completed_date' | 'is_blocked_on_client' | 'task_number'>): Record<string, CellValue> {
  return { title: t.title, status: t.status, due: t.due_date, person: t.assigned_to, priority: t.priority, arn: t.arn_reference || null, bill_ref: t.bill_reference || null, bill_amount: t.bill_amount === null ? null : Number(t.bill_amount) };
}

/** What cannot be changed on this task, whoever asks. The server decides again. */
export function taskLocks(t: { status: string; also: string[] }, isAdmin: boolean): Record<string, string> {
  if (t.status === 'cancelled') return { '*': 'This task was cancelled' };
  if (t.status === 'completed') {
    if (!isAdmin) return { '*': 'This task is finished. Only an admin can correct it' };
    const reopen = 'Open the task and reopen it to change this';
    return { status: reopen, due: reopen, person: reopen, priority: reopen };
  }
  return t.also.length > 0 ? { person: 'Several people are on this task. Open it to change them' } : {};
}

export function buildTaskRows(tasks: SheetTask[], values: Array<{ task_id: string; column_id: string; value: string }>, custom: TrackerColumn[], names: Map<string, string>, isAdmin: boolean): SheetRecord[] {
  const kinds = new Map(custom.map((c) => [c.id, c.kind]));
  const own = new Map<string, Record<string, CellValue>>();
  for (const v of values) {
    const kind = kinds.get(v.column_id);
    if (kind) own.set(v.task_id, { ...own.get(v.task_id), [ownId({ id: v.column_id })]: ownValue(kind, v.value) });
  }
  return tasks.map((t) => ({
    id: t.id, locks: taskLocks(t, isAdmin),
    values: {
      ...taskCells(t), client: t.client, number: t.task_number, service: t.service || null, period: formatPeriodColumns(t) || null, gst: t.gst || null,
      also: t.also.map((id) => names.get(id) ?? 'Someone who left').join(', ') || null, waiting: t.is_blocked_on_client ? 'Yes' : null, finished: t.completed_date, ...own.get(t.id),
    },
  }));
}

/** Why a value does not fit one of the task's own fields, or null. */
export function taskFieldProblem(columnId: string, value: CellValue): string | null {
  const text = typeof value === 'string' ? value.trim() : '';
  switch (columnId) {
    case 'title': return text.length >= 2 && text.length <= 200 ? null : 'Use 2 to 200 characters';
    case 'priority': return PRIORITIES.some((p) => p.value === value) ? null : 'Choose a priority';
    case 'due': return value === null || /^\d{4}-\d{2}-\d{2}$/.test(text) ? null : 'Enter a date';
    case 'arn': case 'bill_ref': return value === null || (text !== '' && text.length <= 100) ? null : 'Keep it to 100 characters';
    case 'bill_amount': return value === null || (typeof value === 'number' && value >= 0 && value < 1e12) ? null : 'Enter an amount';
    default: return 'This cell cannot be changed here';
  }
}
