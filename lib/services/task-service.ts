import 'server-only';
import { ServiceError } from '@/lib/actions/result';
import type { TaskStatus } from '@/lib/validation/schemas';
import * as taskRepo from '@/lib/repositories/tasks';
import { canTransition } from '@/lib/services/task-transitions';
import { canModifyTask, canCheckTask, canCompleteTask } from '@/lib/services/task-modify-guard';
import { notify } from '@/lib/services/notification-service';
import { trackerHoldsBack } from '@/lib/services/tracker-jobs';
import { displayTaskName, todayIST } from '@/lib/utils';

export { canTransition, nextStatuses } from '@/lib/services/task-transitions';
export { canModifyTask, canCompleteTask } from '@/lib/services/task-modify-guard';

/** A task that has not been checked, and does not wait for a check. */
const NOT_VERIFIED = { verification_status: 'not_required', is_verified: false, verified_by_user_id: null, verified_at: null };

export interface TransitionInput {
  taskId: string;
  toStatus: TaskStatus;
  performedBy: string;
  note?: string;
  arnReference?: string;
  isArnClientVisible?: boolean;
  billReference?: string;
  billAmount?: number;
}

export async function transitionTaskStatus(input: TransitionInput) {
  const task = await taskRepo.getTask(input.taskId);
  if (!task) throw new ServiceError('Task not found', 'NOT_FOUND');
  if (!canModifyTask(task, input.toStatus)) {
    throw new ServiceError('Completed or deleted tasks cannot be modified', 'IMMUTABLE');
  }
  
  if (input.toStatus === 'completed') {
    // Bill details sent with the completion count, not only the ones already saved.
    const check = canCompleteTask(task, { bill_reference: input.billReference, bill_amount: input.billAmount });
    if (!check.ok) throw new ServiceError(check.reason, 'BILLING_REQUIRED');
  }
  
  if (!canTransition(task.status as TaskStatus, input.toStatus)) {
    throw new ServiceError(
      `Cannot transition ${task.status} → ${input.toStatus}`,
      'INVALID_TRANSITION',
    );
  }

  // Sign-off gate when completing.
  if (input.toStatus === 'completed') {
    const stepRows = await taskRepo.getTaskSteps(input.taskId);
    const required = (stepRows ?? []).filter((r) => r.is_required);
    const incomplete = required.filter((r) => !r.completed_at).length;
    if (required.length > 0 && incomplete > 0) {
      throw new ServiceError(
        `Cannot complete: ${incomplete} required checklist step${incomplete > 1 ? 's' : ''} still pending sign-off`,
        'STEPS_INCOMPLETE',
      );
    }
    // A stage that applies only to some clients is not "required" on the task: the tracker knows whether this one needs it.
    const held = await trackerHoldsBack(task);
    if (held) throw new ServiceError(held, 'STEPS_INCOMPLETE');
  }

  const today = todayIST();
  const updates: Record<string, any> = {
    status: input.toStatus,
    updated_at: new Date().toISOString(),
  };
  if (input.toStatus === 'in_progress' && !task.started_date) updates.started_date = today;
  if (task.status === 'completed') Object.assign(updates, NOT_VERIFIED, { completed_date: null });
  if (input.toStatus === 'completed') {
    updates.completed_date = today;
    // A task finished again needs its check again, but only if its service asks for one.
    Object.assign(updates, NOT_VERIFIED);
    if (task.sub_service_id && (await taskRepo.subServiceNeedsCheck(task.sub_service_id))) updates.verification_status = 'pending';
    if (input.arnReference !== undefined) updates.arn_reference = input.arnReference || null;
    if (input.isArnClientVisible !== undefined) updates.is_arn_client_visible = input.isArnClientVisible;
    if (input.billReference !== undefined) updates.bill_reference = input.billReference || null;
    if (input.billAmount !== undefined) updates.bill_amount = input.billAmount ?? null;
  }

  await taskRepo.updateTaskRecord(input.taskId, updates);

  await taskRepo.addTaskActivity({
    task_id: input.taskId,
    action: 'status_changed',
    field_name: 'status',
    old_value: task.status,
    new_value: input.toStatus,
    changed_by: input.performedBy,
  });

  if (input.note && input.note.trim()) {
    await taskRepo.addTaskNoteRecord({
      task_id: input.taskId,
      note_text: input.note.trim(),
      created_by: input.performedBy,
    });
  }
}

export async function addTaskNote(taskId: string, body: string, performedBy: string) {
  await taskRepo.addTaskNoteRecord({
    task_id: taskId,
    note_text: body,
    created_by: performedBy,
  });
  
  await taskRepo.addTaskActivity({
    task_id: taskId,
    action: 'note_added',
    field_name: 'note',
    new_value: body.slice(0, 200),
    changed_by: performedBy,
  });
}

export async function setTaskBlockedOnClient(
  taskId: string,
  blocked: boolean,
  performedBy: string,
) {
  await taskRepo.updateTaskRecord(taskId, { 
    is_blocked_on_client: blocked, 
    updated_at: new Date().toISOString() 
  });
  
  await taskRepo.addTaskActivity({
    task_id: taskId,
    action: blocked ? 'blocked_on_client' : 'unblocked_from_client',
    field_name: 'is_blocked_on_client',
    new_value: blocked ? 'true' : 'false',
    changed_by: performedBy,
  });
}

export async function setTaskStuck(
  taskId: string,
  stuck: boolean,
  performedBy: string,
  reason?: string | null,
  note?: string | null,
) {
  const updates: Record<string, any> = {
    is_stuck: stuck,
    stuck_reason_code: stuck ? (reason ?? null) : null,
    stuck_reason_note: stuck ? (note ?? null) : null,
    updated_at: new Date().toISOString(),
  };
  
  await taskRepo.updateTaskRecord(taskId, updates);
  
  await taskRepo.addTaskActivity({
    task_id: taskId,
    action: stuck ? 'task_stuck' : 'task_unstuck',
    field_name: 'is_stuck',
    new_value: stuck ? `${reason ?? 'other'}: ${note ?? ''}`.slice(0, 200) : 'false',
    changed_by: performedBy,
  });
}

type Checker = { id: string; isAdmin: boolean; canVerify: boolean };

async function taskToCheck(taskId: string, by: Checker) {
  const task = await taskRepo.getTask(taskId);
  if (!task) throw new ServiceError('Task not found', 'NOT_FOUND');
  const check = canCheckTask(task, by);
  if (!check.ok) throw new ServiceError(check.reason, 'NOT_ALLOWED');
  return task;
}

/** Sign off a finished task. */
export async function verifyTask(taskId: string, by: Checker) {
  await taskToCheck(taskId, by);
  const now = new Date().toISOString();
  await taskRepo.updateTaskRecord(taskId, { verification_status: 'verified', is_verified: true, verified_by_user_id: by.id, verified_at: now, updated_at: now });
  await taskRepo.addTaskActivity({ task_id: taskId, action: 'task_verified', field_name: 'verification_status', new_value: 'verified', changed_by: by.id });
}

/** Return a finished task to in progress, with what needs fixing as a note, and tell whoever did it. */
export async function sendBackTask(taskId: string, by: Checker, reason: string) {
  const task = await taskToCheck(taskId, by);
  await taskRepo.updateTaskRecord(taskId, { ...NOT_VERIFIED, status: 'in_progress', completed_date: null, updated_at: new Date().toISOString() });
  await taskRepo.addTaskActivity({ task_id: taskId, action: 'task_verified', field_name: 'verification_status', new_value: 'rejected', changed_by: by.id });
  await taskRepo.addTaskNoteRecord({ task_id: taskId, note_text: `Sent back: ${reason}`, created_by: by.id });
  const people = new Set([task.assigned_to, ...(task.assignees ?? []).map((a: { id: string }) => a.id)].filter((id): id is string => !!id && id !== by.id));
  // The task is already back; a failed notice must not look like a failed send-back.
  await Promise.allSettled([...people].map((user_id) => notify({ user_id, type: 'team_alert', title: `Sent back: ${displayTaskName(task)}`, message: reason, related_entity_type: 'task', related_entity_id: taskId })));
}
