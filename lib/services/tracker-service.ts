import 'server-only';
import { ServiceError } from '@/lib/actions/result';
import { listTeamUsers } from '@/lib/repositories/clients';
import * as taskRepo from '@/lib/repositories/tasks';
import * as repo from '@/lib/repositories/trackers';
import { notify } from '@/lib/services/notification-service';
import { auditClosedTaskEdit } from '@/lib/services/task-edit-audit';
import { canEditTaskFields } from '@/lib/services/task-modify-guard';
import { setTaskBlockedOnClient, transitionTaskStatus } from '@/lib/services/task-service';
import { loadTaskTracker, type TaskTracker } from '@/lib/services/tracker-jobs';
import { cleanValue, columnState, dependentSigned, jobYear, MAX_TRACKER_FILE, stagesOf, stageState, type ColumnItem, type Viewer } from '@/lib/services/tracker-rules';
import type { TaskStatus } from '@/lib/validation/schemas';

type Task = NonNullable<Awaited<ReturnType<typeof taskRepo.getTask>>>;
type Open = { task: Task; tracker: TaskTracker; names: { columns: Map<string, TaskTracker['columns'][number]>; people: Record<string, string> } };

export async function peopleNames(): Promise<Record<string, string>> {
  return Object.fromEntries((await listTeamUsers()).map((u) => [u.id as string, (u.full_name ?? u.email) as string]));
}

async function open(taskId: string, fields: string[], viewer: Viewer): Promise<Open> {
  const [task, people] = await Promise.all([taskRepo.getTask(taskId), peopleNames()]);
  if (!task) throw new ServiceError('Task not found', 'NOT_FOUND');
  const may = canEditTaskFields(task, fields, viewer);
  if (!may.ok) throw new ServiceError(may.reason, may.code);
  const tracker = await loadTaskTracker(task as unknown as Parameters<typeof loadTaskTracker>[0], people);
  if (!tracker) throw new ServiceError('This service has no tracker', 'NOT_FOUND');
  return { task, tracker, names: { columns: new Map(tracker.columns.map((c) => [c.id, c])), people } };
}

/** Database refusals written for people (see guard_tracker_stage) are passed on; anything else is not. */
function refused(e: unknown): never {
  const err = e as { code?: string; message?: string };
  if (e instanceof ServiceError) throw e;
  if (err?.code === '42501') throw new ServiceError(/row-level security/i.test(err.message ?? '') ? 'You do not have access to change this' : err.message ?? 'Not allowed', 'NOT_ALLOWED');
  throw new ServiceError('Could not save. Try again', 'DB');
}

async function writeValue(o: Open, columnId: string, raw: string, viewer: Viewer): Promise<void> {
  const { task, tracker, names } = o;
  const item = tracker.items.find((i): i is ColumnItem => i.type === 'column' && i.columnId === columnId && !i.hidden);
  const col = names.columns.get(columnId);
  if (!item || !col) throw new ServiceError('This column is not in the tracker', 'NOT_FOUND');
  const st = columnState(item, tracker.job, viewer, names);
  if (st.state === 'locked') throw new ServiceError(st.why, 'NOT_ALLOWED');
  if (st.state === 'not_needed') throw new ServiceError(`${col.name} does not apply to this client`, 'NOT_ALLOWED');
  const clean = cleanValue(col, raw);
  if (!clean.ok) throw new ServiceError(clean.error, 'VALIDATION');
  // A file value is a storage path; one from another task would point the reader at something else.
  if (col.kind === 'file' && clean.value && !clean.value.startsWith(`${task.id}/`)) throw new ServiceError('Upload the file from this row', 'VALIDATION');
  const before = tracker.job.values[columnId] ?? '';
  if (clean.value === before) return;
  try {
    if (col.task_field) await taskRepo.updateTaskRecord(task.id, { [col.task_field]: clean.value ? (col.task_field === 'bill_amount' ? Number(clean.value) : clean.value) : null, updated_at: new Date().toISOString() });
    else if (col.scope === 'job') await repo.saveTaskValue(task.id, columnId, clean.value, viewer.id);
    else {
      const fy = col.scope === 'client_year' ? jobYear(task) : '';
      if (col.scope === 'client_year' && !fy) throw new ServiceError(`Give the task a period or due date first: ${col.name} is kept for each financial year`, 'VALIDATION');
      if (!task.client_id) throw new ServiceError('This task has no client', 'VALIDATION');
      await repo.saveClientValue(task.client_id, columnId, fy, clean.value, viewer.id);
    }
  } catch (e: unknown) { refused(e); }
  if (clean.value) tracker.job.values[columnId] = clean.value; else delete tracker.job.values[columnId];
  await taskRepo.addTaskActivity({ task_id: task.id, action: 'tracker_value', field_name: col.name, old_value: before || null, new_value: clean.value || null, changed_by: viewer.id });
  await auditClosedTaskEdit({ task, performedBy: viewer.id, fields: { [col.name]: clean.value } });
  if (item.waitingWhen && task.status !== 'completed') {
    const waits = clean.value === item.waitingWhen;
    // Only this column's own mark is cleared, so a wait someone set by hand for another reason stays.
    if (waits || before === item.waitingWhen) await setTaskBlockedOnClient(task.id, waits, viewer.id);
  }
}

export async function setValue(taskId: string, columnId: string, value: string, viewer: Viewer): Promise<void> {
  const o = await open(taskId, ['tracker_values'], viewer);
  await writeValue(o, columnId, value, viewer);
}

export interface SignInput { taskId: string; stageId: string; values?: Record<string, string>; bill?: { reference: string; amount: number } }

/**
 * Sign a stage: fill in what it needs, sign, then do what the tracker says comes next.
 * A sign-off that is saved stays saved: when a later step cannot be done, the reason comes back as `note`.
 */
export async function signStage(input: SignInput, viewer: Viewer): Promise<{ note: string | null; completed: boolean }> {
  const o = await open(input.taskId, ['its stages'], viewer);
  const { task, tracker, names } = o;
  const stage = stagesOf(tracker.items).find((s) => s.id === input.stageId);
  const step = tracker.steps.find((s) => s.tracker_stage_id === input.stageId);
  if (!stage || !step) throw new ServiceError('This stage is not on the task', 'NOT_FOUND');
  // Judge first on what is there, so nothing is saved for somebody who may not sign at all.
  const check = () => stageState(stage, tracker.items, tracker.job, viewer, names);
  let st = check();
  if (st.state === 'done') throw new ServiceError(`${stage.name} is already signed`, 'CONFLICT');
  if (st.state === 'not_needed') throw new ServiceError(`${stage.name} does not apply to this client`, 'NOT_ALLOWED');
  if (st.state !== 'ready') throw new ServiceError(st.why, 'NOT_ALLOWED');
  for (const id of st.missing) if (input.values?.[id]) await writeValue(o, id, input.values[id], viewer);
  st = check();
  if (st.state !== 'ready' || st.missing.length > 0) {
    const need = st.state === 'ready' ? st.missing.map((id) => names.columns.get(id)?.name ?? 'a column').join(', ') : '';
    throw new ServiceError(need ? `Fill in ${need} first` : `${stage.name} cannot be signed now`, 'VALUES_MISSING');
  }

  if (task.status === 'pending') await transitionTaskStatus({ taskId: task.id, toStatus: 'in_progress' as TaskStatus, performedBy: viewer.id });
  let saved = false;
  try { saved = await repo.setStageSigned(step.id, viewer.id); } catch (e: unknown) { refused(e); }
  if (!saved) throw new ServiceError('This stage was not saved. Somebody may have signed it already, or you do not have access', 'NOT_SAVED');
  await taskRepo.addTaskActivity({ task_id: task.id, action: 'step_completed', field_name: 'step', new_value: stage.name, changed_by: viewer.id });

  if (input.bill && stage.then.askFee) {
    await taskRepo.updateTaskRecord(task.id, { bill_reference: input.bill.reference || null, bill_amount: input.bill.amount, updated_at: new Date().toISOString() });
  }
  const client = (task as { clients?: { business_name?: string } | null }).clients?.business_name ?? 'A client';
  const tell = new Set([...stage.then.notify, ...(stage.then.notifyAssignee ? (task.assignees ?? []).map((a) => a.id) : [])].filter((id) => id !== viewer.id && names.people[id]));
  await Promise.allSettled([...tell].map((user_id) => notify({
    user_id, type: 'team_alert', title: `${stage.name}: ${client}`, message: `Signed by ${names.people[viewer.id] ?? 'a colleague'}. ${task.title}`, related_entity_type: 'task', related_entity_id: task.id,
  })));

  if (!stage.then.complete) return { note: null, completed: false };
  try {
    await transitionTaskStatus({ taskId: task.id, toStatus: 'completed' as TaskStatus, performedBy: viewer.id });
    return { note: null, completed: true };
  } catch (e: unknown) {
    return { note: `Signed. The task stays open: ${e instanceof ServiceError ? e.message : 'it could not be completed'}`, completed: false };
  }
}

const DAY = 24 * 60 * 60 * 1000;

/** Undo a sign-off: the person who signed, within a day, or an admin. Never under a later stage that relies on it. */
export async function undoStage(taskId: string, stageId: string, viewer: Viewer): Promise<void> {
  const { task, tracker } = await open(taskId, ['its stages'], viewer);
  const signed = tracker.job.signed[stageId];
  const step = tracker.steps.find((s) => s.tracker_stage_id === stageId);
  if (!signed || !step) throw new ServiceError('This stage is not signed', 'NOT_FOUND');
  if (!viewer.isAdmin && !(signed.by === viewer.id && Date.now() - Date.parse(signed.at) <= DAY)) {
    throw new ServiceError('Only the person who signed can undo it, within a day. After that, ask an admin', 'STEP_LOCKED');
  }
  const later = dependentSigned(stageId, tracker.items, tracker.job);
  if (later) throw new ServiceError(`Undo ${later.name} first`, 'STEP_LOCKED');
  let saved = false;
  try { saved = await repo.setStageSigned(step.id, null); } catch (e: unknown) { refused(e); }
  if (!saved) throw new ServiceError('Nothing was changed. You may not have access to this task', 'NOT_SAVED');
  const name = stagesOf(tracker.items).find((s) => s.id === stageId)?.name ?? 'Stage';
  await taskRepo.addTaskActivity({ task_id: task.id, action: 'step_reopened', field_name: 'step', new_value: name, changed_by: viewer.id });
}

/** The target date and note every tracker has. */
export async function setDetail(taskId: string, field: 'target_date' | 'tracker_note', value: string | null, viewer: Viewer): Promise<void> {
  const task = await taskRepo.getTask(taskId);
  if (!task) throw new ServiceError('Task not found', 'NOT_FOUND');
  const label = field === 'target_date' ? 'the target date' : 'the note';
  const may = canEditTaskFields(task, [label], viewer);
  if (!may.ok) throw new ServiceError(may.reason, may.code);
  await taskRepo.updateTaskRecord(taskId, { [field]: value, updated_at: new Date().toISOString() });
  await taskRepo.addTaskActivity({ task_id: taskId, action: 'updated', field_name: field, new_value: value, changed_by: viewer.id });
}

const FILE_TYPES: Record<string, string> = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', csv: 'text/csv', json: 'application/json', zip: 'application/zip',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xls: 'application/vnd.ms-excel', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

export async function attachFile(taskId: string, columnId: string, file: File, viewer: Viewer): Promise<void> {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (!FILE_TYPES[ext]) throw new ServiceError(`Attach one of: ${Object.keys(FILE_TYPES).join(', ')}`, 'VALIDATION');
  if (file.size === 0 || file.size > MAX_TRACKER_FILE) throw new ServiceError('The file must be 4 MB or less', 'VALIDATION');
  const o = await open(taskId, ['tracker_values'], viewer);
  if (o.names.columns.get(columnId)?.kind !== 'file') throw new ServiceError('This column does not take files', 'VALIDATION');
  const name = file.name.replace(/[^\w.\- ]+/g, '_').slice(-100);
  const path = `${taskId}/${crypto.randomUUID()}/${name}`;
  try { await repo.uploadTrackerFile(path, file, FILE_TYPES[ext]); } catch { throw new ServiceError('The file could not be uploaded. You may not have access to this task', 'NOT_SAVED'); }
  await writeValue(o, columnId, path, viewer);
}
