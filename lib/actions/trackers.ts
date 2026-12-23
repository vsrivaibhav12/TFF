'use server';
import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/auth/require-role';
import { requireCapability } from '@/lib/auth/require-capability';
import { ok, fail, ServiceError, type ActionResult } from '@/lib/actions/result';
import * as repo from '@/lib/repositories/trackers';
import { getTask } from '@/lib/repositories/tasks';
import { writeAudit } from '@/lib/services/audit-service';
import { canEditTaskFields } from '@/lib/services/task-modify-guard';
import { loadTrackerRows } from '@/lib/services/tracker-page';
import { attachFile, setDetail, setValue, signStage, undoStage } from '@/lib/services/tracker-service';
import { COLUMN_KINDS, COLUMN_SCOPES, trackerItemsSchema, trackerProblems, type TrackerColumn, type TrackerItem } from '@/lib/services/tracker-rules';
import { exportRows, filterRows, sortRows, type View } from '@/lib/services/tracker-view';

/** Errors written for people are passed on. A raw database message is logged and replaced. */
function failed(e: unknown): ActionResult<never> {
  if (e instanceof ServiceError) return fail(e.message, e.code);
  console.error('[trackers]', e);
  return fail('Could not save. Try again', 'UNKNOWN');
}

function refresh(taskId?: string) {
  for (const base of ['/admin', '/team']) {
    revalidatePath(`${base}/trackers`);
    revalidatePath(`${base}/tasks`);
    if (taskId) revalidatePath(`${base}/tasks/${taskId}`);
  }
}

const signSchema = z.object({
  task_id: z.guid(), stage_id: z.guid(),
  values: z.record(z.string(), z.string().max(500)).optional(),
  bill: z.object({ reference: z.string().trim().max(100), amount: z.number().min(0).max(1e13) }).optional(),
});
export async function signStageAction(input: z.infer<typeof signSchema>): Promise<ActionResult<{ note: string | null; completed: boolean }>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'tasks.complete');
    const p = signSchema.safeParse(input);
    if (!p.success) return fail(p.error.issues[0]?.message ?? 'Invalid input', 'VALIDATION');
    const r = await signStage({ taskId: p.data.task_id, stageId: p.data.stage_id, values: p.data.values, bill: p.data.bill }, { id: me.id, isAdmin: me.role === 'admin' });
    refresh(p.data.task_id);
    return ok(r);
  } catch (e: unknown) { return failed(e); }
}

const undoSchema = z.object({ task_id: z.guid(), stage_id: z.guid() });
export async function undoStageAction(input: z.infer<typeof undoSchema>): Promise<ActionResult<void>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, 'tasks.complete');
    const p = undoSchema.safeParse(input);
    if (!p.success) return fail('Invalid input', 'VALIDATION');
    await undoStage(p.data.task_id, p.data.stage_id, { id: me.id, isAdmin: me.role === 'admin' });
    refresh(p.data.task_id);
    return ok(undefined);
  } catch (e: unknown) { return failed(e); }
}

const valueSchema = z.object({ task_id: z.guid(), column_id: z.guid(), value: z.string().max(500) });
export async function setTrackerValueAction(input: z.infer<typeof valueSchema>): Promise<ActionResult<void>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, ['tasks.edit', 'tasks.complete']);
    const p = valueSchema.safeParse(input);
    if (!p.success) return fail(p.error.issues[0]?.message ?? 'Invalid input', 'VALIDATION');
    await setValue(p.data.task_id, p.data.column_id, p.data.value, { id: me.id, isAdmin: me.role === 'admin' });
    refresh(p.data.task_id);
    return ok(undefined);
  } catch (e: unknown) { return failed(e); }
}

const detailSchema = z.discriminatedUnion('field', [
  z.object({ task_id: z.guid(), field: z.literal('target_date'), value: z.iso.date().nullable() }),
  z.object({ task_id: z.guid(), field: z.literal('tracker_note'), value: z.string().trim().max(1000).nullable() }),
]);
export async function setTrackerDetailAction(input: z.infer<typeof detailSchema>): Promise<ActionResult<void>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, ['tasks.edit', 'tasks.complete']);
    const p = detailSchema.safeParse(input);
    if (!p.success) return fail(p.error.issues[0]?.message ?? 'Invalid input', 'VALIDATION');
    await setDetail(p.data.task_id, p.data.field, p.data.value || null, { id: me.id, isAdmin: me.role === 'admin' });
    refresh(p.data.task_id);
    return ok(undefined);
  } catch (e: unknown) { return failed(e); }
}

export async function attachTrackerFileAction(form: FormData): Promise<ActionResult<void>> {
  try {
    const me = await requireRole(['admin', 'team']);
    await requireCapability(me, ['tasks.edit', 'tasks.complete']);
    const ids = undoSchema.pick({ task_id: true }).extend({ column_id: z.guid() }).safeParse({ task_id: form.get('task_id'), column_id: form.get('column_id') });
    const file = form.get('file');
    if (!ids.success || !(file instanceof File)) return fail('Choose a file', 'VALIDATION');
    await attachFile(ids.data.task_id, ids.data.column_id, file, { id: me.id, isAdmin: me.role === 'admin' });
    refresh(ids.data.task_id);
    return ok(undefined);
  } catch (e: unknown) { return failed(e); }
}

/** A link that works for a minute. Storage checks that the person can see the task. */
export async function openTrackerFileAction(path: string): Promise<ActionResult<{ url: string }>> {
  try {
    await requireRole(['admin', 'team']);
    if (!/^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[\w.\- ]+$/.test(path)) return fail('File not found', 'NOT_FOUND');
    return ok({ url: await repo.trackerFileUrl(path) });
  } catch (e: unknown) {
    console.error('[trackers] file', e);
    return fail('This file could not be opened', 'NOT_FOUND');
  }
}

const exportSchema = z.object({ service: z.guid(), period: z.string().max(20), view: z.enum(['open', 'mine', 'late', 'waiting', 'done', 'all']), q: z.string().max(100).optional(), person: z.string().max(40).optional(), stage: z.string().max(40).optional() });
export async function exportTrackerAction(input: z.infer<typeof exportSchema>): Promise<ActionResult<Record<string, string | number>[]>> {
  try {
    const me = await requireRole(['admin', 'team']);
    const p = exportSchema.safeParse(input);
    if (!p.success) return fail('Invalid input', 'VALIDATION');
    const data = await loadTrackerRows(p.data.service, p.data.period, { id: me.id, isAdmin: me.role === 'admin' });
    if (!data) return fail('This service has no tracker', 'NOT_FOUND');
    return ok(exportRows(sortRows(filterRows(data.rows, { ...p.data, view: p.data.view as View })), data.items, data.columns));
  } catch (e: unknown) { return failed(e); }
}

// ---------- Admins only ----------

const notNeededSchema = z.object({ sub_service_id: z.guid(), client_id: z.guid(), registration_id: z.guid().nullable().default(null), reason: z.string().trim().min(1, 'Give the reason').max(200).nullable(), task_id: z.guid().optional() });
/** Mark a client as not needing a service, so nobody creates or chases it again; `reason: null` takes that back. */
export async function setNotNeededAction(input: z.input<typeof notNeededSchema>): Promise<ActionResult<void>> {
  try {
    const me = await requireRole('admin');
    const p = notNeededSchema.safeParse(input);
    if (!p.success) return fail(p.error.issues[0]?.message ?? 'Invalid input', 'VALIDATION');
    if (p.data.task_id) {
      const task = await getTask(p.data.task_id);
      if (!task || task.client_id !== p.data.client_id || task.sub_service_id !== p.data.sub_service_id || (task.gst_registration_id ?? null) !== p.data.registration_id) return fail('Task not found', 'NOT_FOUND');
      const may = canEditTaskFields(task, ['its status'], { isAdmin: true });
      if (!may.ok) return fail(may.reason, may.code);
    }
    await repo.setNotNeeded(p.data.sub_service_id, p.data.client_id, p.data.registration_id, p.data.reason, me.id);
    if (p.data.task_id && p.data.reason) {
      const { transitionTaskStatus } = await import('@/lib/services/task-service');
      await transitionTaskStatus({ taskId: p.data.task_id, toStatus: 'cancelled', performedBy: me.id, note: `Not needed: ${p.data.reason}` });
    }
    await writeAudit({ action: p.data.reason ? 'tracker.not_needed' : 'tracker.needed_again', entity_type: 'client', entity_id: p.data.client_id, performed_by: me.id, details: { sub_service_id: p.data.sub_service_id, registration_id: p.data.registration_id, reason: p.data.reason } });
    refresh(p.data.task_id);
    revalidatePath('/admin/compliance');
    revalidatePath(`/admin/clients/${p.data.client_id}`);
    return ok(undefined);
  } catch (e: unknown) { return failed(e); }
}

export async function publishTrackerAction(input: { sub_service_id: string; items: TrackerItem[] }): Promise<ActionResult<{ open_tasks: number; stages_added: number }>> {
  try {
    const me = await requireRole('admin');
    const p = z.object({ sub_service_id: z.guid(), items: trackerItemsSchema }).safeParse(input);
    if (!p.success) return fail(p.error.issues[0]?.message ?? 'Invalid input', 'VALIDATION');
    const columns = await repo.listTrackerColumns();
    if (!columns) return fail('The tracker database update has not been applied yet', 'NOT_APPLIED');
    const before = await repo.getTrackerItems(p.data.sub_service_id);
    // Nothing published ever disappears: what is no longer in the list is kept, hidden, with its history.
    const key = (i: TrackerItem) => (i.type === 'stage' ? i.id : i.columnId);
    const sent = new Set(p.data.items.map(key));
    const items = [...p.data.items, ...(before ?? []).filter((i) => !sent.has(key(i))).map((i) => ({ ...i, hidden: true }))];
    const problems = trackerProblems(items, columns);
    if (problems.length > 0) return fail(problems[0], 'VALIDATION');
    const r = await repo.publishTracker(p.data.sub_service_id, items);
    await writeAudit({ action: 'tracker.publish', entity_type: 'sub_service', entity_id: p.data.sub_service_id, performed_by: me.id, details: { items: items.length, ...r } });
    refresh();
    revalidatePath(`/admin/trackers/${p.data.sub_service_id}/edit`);
    return ok(r);
  } catch (e: unknown) { return failed(e); }
}

const options = z.array(z.string().trim().min(1).max(80)).max(40).transform((o) => [...new Set(o)]);
const columnSchema = z.object({ name: z.string().trim().min(1, 'Name the column').max(60), kind: z.enum(COLUMN_KINDS), scope: z.enum(COLUMN_SCOPES), options });
const duplicate = (e: unknown) => (e as { code?: string } | null)?.code === '23505';

export async function createTrackerColumnAction(input: z.infer<typeof columnSchema>): Promise<ActionResult<TrackerColumn>> {
  try {
    const me = await requireRole('admin');
    const p = columnSchema.safeParse(input);
    if (!p.success) return fail(p.error.issues[0]?.message ?? 'Invalid input', 'VALIDATION');
    if (p.data.kind === 'choice' && p.data.options.length < 2) return fail('A choice list needs at least two choices', 'VALIDATION');
    if (p.data.kind === 'file' && p.data.scope !== 'job') return fail('A file belongs to one job', 'VALIDATION');
    const c = await repo.insertTrackerColumn({ ...p.data, options: p.data.kind === 'choice' ? p.data.options : [], created_by: me.id });
    await writeAudit({ action: 'tracker.column_create', entity_type: 'tracker_column', entity_id: c.id, performed_by: me.id, details: { name: c.name, kind: c.kind, scope: c.scope } });
    return ok(c);
  } catch (e: unknown) {
    return duplicate(e) ? fail('The library already has a column with this name. Add that one instead', 'DUPLICATE') : failed(e);
  }
}

const editSchema = z.object({ id: z.guid(), name: z.string().trim().min(1, 'Name the column').max(60), options });
/** Rename a column or change its choices, for every service that uses it. Its type never changes: the values would stop fitting. */
export async function updateTrackerColumnAction(input: z.infer<typeof editSchema>): Promise<ActionResult<TrackerColumn>> {
  try {
    const me = await requireRole('admin');
    const p = editSchema.safeParse(input);
    if (!p.success) return fail(p.error.issues[0]?.message ?? 'Invalid input', 'VALIDATION');
    const [columns, trackers] = await Promise.all([repo.listTrackerColumns(), repo.listTrackers()]);
    const now = columns?.find((c) => c.id === p.data.id);
    if (!now) return fail('Column not found', 'NOT_FOUND');
    if (now.kind === 'choice' && p.data.options.length < 2) return fail('A choice list needs at least two choices', 'VALIDATION');
    // Another service's rule may read the choice being removed.
    const next = { ...now, name: p.data.name, options: now.kind === 'choice' ? p.data.options : [] };
    for (const t of trackers ?? []) {
      const problem = trackerProblems(t.items, columns!.map((c) => (c.id === next.id ? next : c)))[0];
      if (problem) return fail(`The ${t.name} tracker uses this. ${problem}`, 'IN_USE');
    }
    const c = await repo.updateTrackerColumn(next.id, { name: next.name, options: next.options });
    if (!c) return fail('Column not found', 'NOT_FOUND');
    await writeAudit({ action: 'tracker.column_update', entity_type: 'tracker_column', entity_id: c.id, performed_by: me.id, details: { name: c.name, options: c.options } });
    refresh();
    return ok(c);
  } catch (e: unknown) {
    return duplicate(e) ? fail('The library already has a column with this name', 'DUPLICATE') : failed(e);
  }
}
