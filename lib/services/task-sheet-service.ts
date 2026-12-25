import { ServiceError } from '@/lib/actions/result';
import type { CellValue } from '@/lib/services/sheet/cells';
import { readOwnId, ownId, ownValue, toOwn } from '@/lib/services/sheet/library';
import type { Edit, RowSaved } from '@/lib/services/sheet/rows';
import { saveEach, type RowEdits } from '@/lib/services/sheet/save';
import { canEditTaskFields } from '@/lib/services/task-modify-guard';
import { TASK_FIELD, taskCells, taskFieldProblem, type TaskCan } from '@/lib/services/task-sheet';
import type { TrackerColumn } from '@/lib/services/tracker-rules';

// Saving the tasks sheet. Every rule of the task page holds here: who may change a finished task, what completing a task
// needs, and the locks of a service's tracker. Assigning many tasks sends each person one notice.

export interface Task {
  id: string; title: string; status: string; priority: string; due_date: string | null; assigned_to: string | null; sub_service_id: string | null;
  arn_reference: string | null; bill_reference: string | null; bill_amount: number | null; is_deleted?: boolean | null; assignees?: Array<{ id: string }>;
}
export interface TaskSheetDeps {
  getTask: (id: string) => Promise<Task | null>;
  listColumns: () => Promise<TrackerColumn[]>;
  /** The columns the tracker of a service shows. Empty when it has none. */
  trackerColumns: (subServiceId: string) => Promise<Set<string>>;
  listValues: (taskId: string) => Promise<Array<{ column_id: string; value: string }>>;
  listPeopleIds: () => Promise<string[]>;
  update: (id: string, fields: Record<string, unknown>) => Promise<void>;
  setPerson: (id: string, userId: string | null, by: string) => Promise<void>;
  setStatus: (id: string, to: string, by: string) => Promise<void>;
  saveValue: (taskId: string, columnId: string, value: string, by: string) => Promise<void>;
  /** A column of the service's tracker, with that tracker's own rules. */
  saveTrackerValue: (taskId: string, columnId: string, value: string, by: { id: string; isAdmin: boolean }) => Promise<void>;
  activity: (entry: { task_id: string; action: string; field_name: string; old_value: string | null; new_value: string | null; changed_by: string }) => Promise<unknown>;
  auditClosed: (task: Task, by: string, fields: Record<string, unknown>) => Promise<void>;
  auditAssign: (taskId: string, by: string, userId: string | null) => Promise<unknown>;
  tell: (given: Array<{ taskId: string; title: string; userId: string }>) => Promise<void>;
}

const text = (v: CellValue | undefined) => (v === null || v === undefined || v === '' ? null : String(v));

export function makeTaskSheetService(deps: TaskSheetDeps) {
  return {
    async saveRows(me: { id: string; isAdmin: boolean }, can: TaskCan, rows: RowEdits[], quiet = false): Promise<RowSaved[]> {
      const every = rows.flatMap((r) => r.edits);
      const own = every.some((e) => readOwnId(e.columnId));
      const [columns, people] = await Promise.all([own ? deps.listColumns() : [], own || every.some((e) => e.columnId === 'person') ? deps.listPeopleIds().then((l) => new Set(l)) : new Set<string>()]);
      const byId = new Map(columns.map((c) => [c.id, c]));
      const inTracker = new Map<string, Promise<Set<string>>>();
      const trackerOf = (id: string | null) => {
        if (!id) return Promise.resolve(new Set<string>());
        if (!inTracker.has(id)) inTracker.set(id, deps.trackerColumns(id));
        return inTracker.get(id)!;
      };
      const given: Array<{ taskId: string; title: string; userId: string }> = [];

      const out = await saveEach<Task>(rows, async (id, edits) => {
        const [task, values] = await Promise.all([deps.getTask(id), edits.some((e) => readOwnId(e.columnId)) ? deps.listValues(id) : []]);
        if (!task) throw new ServiceError('Task not found, or you can no longer see it', 'NOT_FOUND');
        const now = taskCells(task);
        for (const v of values) now[ownId({ id: v.column_id })] = ownValue(byId.get(v.column_id)?.kind ?? 'text', v.value);
        return { item: task, now };
      }, async (task, w) => {
        const before = taskCells(task);
        const allowed = (columnId: string, field: string, ok: boolean, what: string): boolean => {
          if (!ok) { w.refuse(columnId, `You do not have permission to ${what}`); return false; }
          const may = canEditTaskFields(task, [field], me);
          if (!may.ok) w.refuse(columnId, may.reason);
          return may.ok;
        };

        // The task's own fields go in one write.
        const fields: Edit[] = [];
        for (const e of w.edits) {
          const field = TASK_FIELD[e.columnId];
          if (!field) continue;
          const problem = taskFieldProblem(e.columnId, e.value);
          if (problem) { w.refuse(e.columnId, problem); continue; }
          if (allowed(e.columnId, field, can.edit, 'change tasks')) fields.push(typeof e.value === 'string' ? { ...e, value: e.value.trim() } : e);
        }
        if (fields.length) await w.attempt(fields, async () => {
          const payload = Object.fromEntries(fields.map((e) => [TASK_FIELD[e.columnId], e.value]));
          await deps.update(task.id, payload);
          await Promise.all(fields.map((e) => deps.activity({ task_id: task.id, action: 'updated', field_name: TASK_FIELD[e.columnId], old_value: text(before[e.columnId]), new_value: text(e.value), changed_by: me.id })));
          await deps.auditClosed(task, me.id, payload);
        });

        const shown = w.edits.some((e) => readOwnId(e.columnId)) ? await trackerOf(task.sub_service_id) : new Set<string>();
        for (const e of w.edits) {
          const id = readOwnId(e.columnId);
          if (!id) continue;
          const c = byId.get(id.columnId);
          const value = c?.scope === 'job' && !c.task_field ? toOwn(c, e.value, people) : { ok: false as const, error: 'This cell cannot be changed here' };
          if (!value.ok) { w.refuse(e.columnId, value.error); continue; }
          if (!allowed(e.columnId, 'tracker_values', can.edit || can.complete, 'change tasks')) continue;
          await w.attempt([e], async () => {
            if (shown.has(id.columnId)) { await deps.saveTrackerValue(task.id, id.columnId, value.value, me); return; }
            await deps.saveValue(task.id, id.columnId, value.value, me.id);
            await deps.activity({ task_id: task.id, action: 'tracker_value', field_name: c!.name, old_value: text(e.seen), new_value: value.value || null, changed_by: me.id });
            await deps.auditClosed(task, me.id, { [c!.name]: value.value });
          });
        }

        const person = w.get('person');
        if (person && allowed('person', 'the person', can.assign, 'assign tasks')) {
          const to = person.value === null ? null : String(person.value);
          if ((task.assignees ?? []).length > 1) w.refuse('person', 'Several people are on this task. Open it to change them');
          else if (to && !people.has(to)) w.refuse('person', 'Choose someone who works here');
          else if (await w.attempt([person], async () => {
            await deps.setPerson(task.id, to, me.id);
            await deps.activity({ task_id: task.id, action: 'assignment_changed', field_name: 'assignment', old_value: task.assigned_to, new_value: to, changed_by: me.id });
            await deps.auditAssign(task.id, me.id, to);
          }) && to && to !== me.id && to !== task.assigned_to) given.push({ taskId: task.id, title: task.title, userId: to });
        }

        // The status comes last: finishing a task may need the bill number typed beside it.
        const status = w.get('status');
        if (status) {
          if (!can.complete) w.refuse('status', 'You do not have permission to change the status');
          else if (task.status === 'completed') w.refuse('status', 'Open the task and reopen it, with the reason');
          else if (!['pending', 'in_progress', 'completed'].includes(String(status.value))) w.refuse('status', 'Choose a status');
          else await w.attempt([status], () => deps.setStatus(task.id, String(status.value), me.id));
        }
      });
      if (!quiet && given.length) await deps.tell(given);
      return out;
    },
  };
}
