import 'server-only';
import { ServiceError } from '@/lib/actions/result';
import { listTeamUsers } from '@/lib/repositories/clients';
import * as taskRepo from '@/lib/repositories/tasks';
import * as trackers from '@/lib/repositories/trackers';
import { writeAudit } from '@/lib/services/audit-service';
import { auditClosedTaskEdit } from '@/lib/services/task-edit-audit';
import { noticeTasksAssigned } from '@/lib/services/task-notices';
import { transitionTaskStatus } from '@/lib/services/task-service';
import { makeTaskSheetService, type Task } from '@/lib/services/task-sheet-service';
import { setValue } from '@/lib/services/tracker-service';
import type { TaskStatus } from '@/lib/validation/schemas';

const now = () => new Date().toISOString();

/** The tasks sheet wired to the services the task page uses. */
export const taskSheetFor = (me: { id: string; full_name: string | null; email: string }) => makeTaskSheetService({
  getTask: (id) => taskRepo.getTask(id) as Promise<Task | null>,
  listColumns: async () => (await trackers.listTrackerColumns()) ?? [],
  trackerColumns: async (id) => new Set(((await trackers.getTrackerItems(id)) ?? []).flatMap((i) => (i.type === 'column' ? [i.columnId] : []))),
  listValues: (id) => trackers.listTaskValues([id]),
  listPeopleIds: async () => (await listTeamUsers()).map((u) => u.id as string),
  update: (id, fields) => taskRepo.updateTaskRecord(id, { ...fields, updated_at: now() }),
  async setPerson(id, userId, by) {
    await taskRepo.updateTaskRecord(id, { assigned_to: userId, updated_at: now() });
    await taskRepo.setTaskRoleUser(id, 'assignee', userId, by);
  },
  async setStatus(id, to, by) {
    try { await transitionTaskStatus({ taskId: id, toStatus: to as TaskStatus, performedBy: by }); } catch (e: unknown) {
      if (e instanceof ServiceError && e.code === 'INVALID_TRANSITION') throw new ServiceError(to === 'completed' ? 'Set it to In progress first' : 'The task cannot go to this status', e.code);
      throw e;
    }
  },
  saveValue: trackers.saveTaskValue,
  saveTrackerValue: setValue,
  activity: taskRepo.addTaskActivity,
  auditClosed: (task, performedBy, fields) => auditClosedTaskEdit({ task, performedBy, fields }),
  auditAssign: (id, by, userId) => writeAudit({ action: 'task.assign', entity_type: 'task', entity_id: id, performed_by: by, details: { assigned_to: userId ? [userId] : [], from: 'sheet' } }),
  async tell(given) {
    const counts = new Map<string, number>();
    for (const g of given) counts.set(g.userId, (counts.get(g.userId) ?? 0) + 1);
    const one = given.length === 1 ? given[0] : null;
    await noticeTasksAssigned({ counts, by: me, label: one?.title ?? null, taskId: one?.taskId });
  },
});
