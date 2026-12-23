export function canModifyTask(
  task: { status: string; is_deleted?: boolean | null },
  toStatus?: string
): boolean {
  if (task.is_deleted) return false;
  if (task.status === 'completed' && toStatus !== 'in_progress') return false;
  return true;
}

/** Fields an admin may still correct on a completed task. Everything else needs a reopen. */
export const CLOSED_TASK_EDITABLE_FIELDS: readonly string[] = [
  'title',
  'description',
  'period_year',
  'period_month',
  'period_quarter',
  'period_key',
  'period_type',
  'sub_service_id',
  'gst_registration_id',
  'task_template_id',
  'is_billable',
  'bill_reference',
  'bill_amount',
  'arn_reference',
  'is_arn_client_visible',
  'labels',
  'custom_fields',
  'tracker_values',
];

export type EditCheck =
  | { ok: true }
  | { ok: false; code: 'IMMUTABLE' | 'FORBIDDEN'; reason: string };

type EditableTaskState = { status: string; is_deleted?: boolean | null };

/** Decide whether the actor may change the given fields of a task in its current state. */
export function canEditTaskFields(
  task: EditableTaskState,
  fields: readonly string[],
  actor: { isAdmin: boolean },
): EditCheck {
  if (task.is_deleted) {
    return { ok: false, code: 'IMMUTABLE', reason: 'Deleted tasks cannot be modified' };
  }
  if (task.status !== 'completed') return { ok: true };
  if (!actor.isAdmin) {
    return { ok: false, code: 'FORBIDDEN', reason: 'Only admins can edit completed tasks' };
  }
  const locked = fields.filter((f) => !CLOSED_TASK_EDITABLE_FIELDS.includes(f));
  if (locked.length > 0) {
    return {
      ok: false,
      code: 'IMMUTABLE',
      reason: `Reopen the task to change ${locked.join(', ')}`,
    };
  }
  return { ok: true };
}

export type TaskEditMode = 'full' | 'limited' | 'none';

/** What the task panel should offer: every field, only the correctable ones, or nothing. */
export function taskEditMode(
  task: EditableTaskState,
  actor: { canEdit: boolean; isAdmin: boolean },
): TaskEditMode {
  if (!actor.canEdit || task.is_deleted) return 'none';
  if (task.status === 'completed') return actor.isAdmin ? 'limited' : 'none';
  return 'full';
}

type VerifiableTask = { status: string; verification_status?: string | null; assigned_to?: string | null; assignees?: { id: string }[] | null };

export const isOwnTask = (task: VerifiableTask, userId: string): boolean =>
  task.assigned_to === userId || (task.assignees ?? []).some((a) => a.id === userId);

/** Whether this person may sign off or send back the task now. Team members never check their own work. */
export function canCheckTask(
  task: VerifiableTask,
  actor: { id: string; isAdmin: boolean; canVerify: boolean },
): { ok: true } | { ok: false; reason: string } {
  if (task.status !== 'completed') return { ok: false, reason: 'Only finished tasks can be checked' };
  if (task.verification_status !== 'pending') return { ok: false, reason: 'This task is not waiting for a check' };
  if (actor.isAdmin) return { ok: true };
  if (!actor.canVerify) return { ok: false, reason: 'You do not have permission to verify tasks' };
  if (isOwnTask(task, actor.id)) return { ok: false, reason: 'Someone else needs to check this task' };
  return { ok: true };
}

export function canCompleteTask(
  task: { status: string; is_billable?: boolean | null; bill_reference?: string | null; bill_amount?: number | null },
  payload?: { bill_reference?: string; bill_amount?: number }
): { ok: true } | { ok: false; reason: string } {
  if (task.status === 'completed') return { ok: false, reason: 'Task is already completed' };
  if (task.is_billable) {
    const ref = payload?.bill_reference ?? task.bill_reference;
    const amt = payload?.bill_amount ?? task.bill_amount;
    if (!ref) {
      return { ok: false, reason: 'Billable tasks require a bill reference before completion' };
    }
    if (amt == null || amt <= 0) {
      return { ok: false, reason: 'Billable tasks require a bill amount before completion' };
    }
  }
  return { ok: true };
}
