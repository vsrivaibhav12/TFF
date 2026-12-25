import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { fetchAll, readInChunks } from '@/lib/supabase/fetch-all';
import { nameWithRegistration, rowKey } from '@/lib/services/gst-registrations';
import type { TrackerColumn, TrackerItem } from '@/lib/services/tracker-rules';

const CHUNK = 150;

/** The tracker database update has not been applied yet. Everything else must keep working until it is. */
export function isNotApplied(e: unknown): boolean {
  const code = (e as { code?: string } | null)?.code ?? '';
  return ['42P01', '42703', 'PGRST205', 'PGRST202', 'PGRST204'].includes(code);
}

const COLUMN_FIELDS = 'id, name, kind, scope, options, task_field, is_archived';

/** The shared column library without the columns that belong to one sheet, or null while the database update waits. */
export async function listTrackerColumns(): Promise<TrackerColumn[] | null> {
  const { data, error } = await createClient().from('tracker_columns').select(COLUMN_FIELDS).in('scope', ['job', 'client', 'client_year']).order('name').limit(1000);
  if (error) { if (isNotApplied(error)) return null; throw error; }
  return (data ?? []) as TrackerColumn[];
}

export interface SavedTracker { sub_service_id: string; name: string; items: TrackerItem[] }

/** Every published tracker, by service name. Null while the database update waits. */
export async function listTrackers(): Promise<SavedTracker[] | null> {
  const { data, error } = await createClient().from('service_trackers').select('sub_service_id, items, sub_services!inner(name, is_deleted)').eq('sub_services.is_deleted', false).limit(1000);
  if (error) { if (isNotApplied(error)) return null; throw error; }
  return ((data ?? []) as unknown as Array<{ sub_service_id: string; items: TrackerItem[]; sub_services: { name: string } | { name: string }[] }>)
    .map((r) => ({ sub_service_id: r.sub_service_id, items: r.items, name: (Array.isArray(r.sub_services) ? r.sub_services[0]?.name : r.sub_services?.name) ?? '' }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function getTrackerItems(subServiceId: string): Promise<TrackerItem[] | null> {
  const { data, error } = await createClient().from('service_trackers').select('items').eq('sub_service_id', subServiceId).maybeSingle();
  if (error) { if (isNotApplied(error)) return null; throw error; }
  return (data?.items as TrackerItem[] | undefined) ?? null;
}

export interface TrackerTask {
  id: string; title: string; status: string; client_id: string; sub_service_id: string | null; assigned_to: string | null;
  /** Everyone else on the task. */
  also: string[];
  due_date: string | null; target_date: string | null; tracker_note: string | null; completed_date: string | null; is_billable: boolean | null;
  period_key: string | null; period_year: number | null; period_month: number | null; period_quarter: number | null;
  is_blocked_on_client: boolean | null; arn_reference: string | null; bill_reference: string | null; bill_amount: number | null;
  gst_registration_id: string | null; client_gst_registrations: { gstin: string; label: string | null } | null;
  clients: { business_name: string; pan: string | null; gstin: string | null } | null;
}
const TASK_FIELDS = 'id, title, status, client_id, sub_service_id, assigned_to, task_assignees(user_id, role), due_date, target_date, tracker_note, completed_date, is_billable, period_key, period_year, period_month, period_quarter, is_blocked_on_client, arn_reference, bill_reference, bill_amount, gst_registration_id, client_gst_registrations(gstin, label), clients!tasks_client_id_fkey(business_name, pan, gstin)';
const flat = (rows: unknown[]): TrackerTask[] =>
  (rows as Array<TrackerTask & { task_assignees?: Array<{ user_id: string; role: string }> | null; clients: unknown; client_gst_registrations: unknown }>).map(({ task_assignees, ...r }) => ({ ...r, also: (task_assignees ?? []).filter((p) => p.role === 'assignee' && p.user_id !== r.assigned_to).map((p) => p.user_id), clients: (Array.isArray(r.clients) ? r.clients[0] : r.clients) ?? null, client_gst_registrations: (Array.isArray(r.client_gst_registrations) ? r.client_gst_registrations[0] : r.client_gst_registrations) ?? null }) as TrackerTask);

/** Which tasks a service has, light, to decide which belong to a period. */
export async function listTaskPeriods(subServiceId: string): Promise<Array<{ id: string; period_key: string | null; due_date: string | null; status: string; completed_date: string | null }>> {
  const sb = createClient();
  return fetchAll(() => sb.from('tasks').select('id, period_key, due_date, status, completed_date').eq('sub_service_id', subServiceId).eq('is_deleted', false).neq('status', 'cancelled'));
}

export async function listTrackerTasks(ids: string[]): Promise<TrackerTask[]> {
  const sb = createClient();
  return flat(await readInChunks(ids, CHUNK, (part) => fetchAll(() => sb.from('tasks').select(TASK_FIELDS).in('id', part))));
}

/** Open tasks of several services, for "waiting for you". */
export async function listOpenTrackerTasks(subServiceIds: string[]): Promise<TrackerTask[]> {
  const sb = createClient();
  return flat(await readInChunks(subServiceIds, CHUNK, (part) => fetchAll(() =>
    sb.from('tasks').select(TASK_FIELDS).in('sub_service_id', part).eq('is_deleted', false).in('status', ['pending', 'in_progress']))));
}

export interface StageStep { id: string; task_id: string; tracker_stage_id: string; completed_at: string | null; completed_by: string | null }
export async function listStageSteps(taskIds: string[]): Promise<StageStep[]> {
  const sb = createClient();
  return readInChunks(taskIds, CHUNK, (part) => fetchAll<StageStep>(() =>
    sb.from('task_steps').select('id, task_id, tracker_stage_id, completed_at, completed_by').in('task_id', part).not('tracker_stage_id', 'is', null)));
}

export async function listTaskValues(taskIds: string[]): Promise<Array<{ task_id: string; column_id: string; value: string }>> {
  const sb = createClient();
  return readInChunks(taskIds, CHUNK, (part) => fetchAll(() =>
    sb.from('tracker_task_values').select('task_id, column_id, value').in('task_id', part).order('task_id').order('column_id'), undefined, undefined, null));
}

export async function listClientValues(clientIds: string[]): Promise<Array<{ client_id: string; column_id: string; fy: string; value: string }>> {
  const sb = createClient();
  return readInChunks(clientIds, CHUNK, (part) => fetchAll(() =>
    sb.from('tracker_client_values').select('client_id, column_id, fy, value').in('client_id', part).order('client_id').order('column_id').order('fy'), undefined, undefined, null));
}

/** The database says nothing when a person may not clear a value. If it is still there afterwards, it was refused. */
async function checkCleared(gone: unknown[] | null, stillThere: PromiseLike<{ data: unknown[] | null; error: unknown }>): Promise<void> {
  if (gone && gone.length > 0) return;
  const { data, error } = await stillThere;
  if (error) throw error;
  if (data && data.length > 0) throw Object.assign(new Error('row-level security: the value was not cleared'), { code: '42501' });
}

/** Save a value, or clear it when blank. A refused write is always an error, never a silent miss. */
export async function saveTaskValue(taskId: string, columnId: string, value: string, by: string): Promise<void> {
  const t = createClient().from('tracker_task_values');
  const { data, error } = value
    ? await t.upsert({ task_id: taskId, column_id: columnId, value, updated_by: by, updated_at: new Date().toISOString() }, { onConflict: 'task_id,column_id' }).select('task_id')
    : await t.delete().eq('task_id', taskId).eq('column_id', columnId).select('task_id');
  if (error) throw error;
  if (!value) await checkCleared(data, createClient().from('tracker_task_values').select('task_id').eq('task_id', taskId).eq('column_id', columnId));
}

export async function saveClientValue(clientId: string, columnId: string, fy: string, value: string, by: string): Promise<void> {
  const t = createClient().from('tracker_client_values');
  const { data, error } = value
    ? await t.upsert({ client_id: clientId, column_id: columnId, fy, value, updated_by: by, updated_at: new Date().toISOString() }, { onConflict: 'client_id,column_id,fy' }).select('client_id')
    : await t.delete().eq('client_id', clientId).eq('column_id', columnId).eq('fy', fy).select('client_id');
  if (error) throw error;
  if (!value) await checkCleared(data, createClient().from('tracker_client_values').select('client_id').eq('client_id', clientId).eq('column_id', columnId).eq('fy', fy));
}

/** Sign or reopen a stage. False when nothing changed: somebody else was quicker, or the task is out of reach. */
export async function setStageSigned(stepId: string, by: string | null): Promise<boolean> {
  const sb = createClient();
  const q = sb.from('task_steps').update(by ? { completed_at: new Date().toISOString(), completed_by: by } : { completed_at: null, completed_by: null, completion_note: null }).eq('id', stepId);
  const { data, error } = await (by ? q.is('completed_at', null) : q.not('completed_at', 'is', null)).select('id');
  if (error) throw error;
  return !!data && data.length > 0;
}

// ---------- Clients who do not need a service ----------

export interface NotNeeded { client_id: string; registration_id: string | null; client: string; reason: string; since: string }
export async function listNotNeeded(subServiceId: string): Promise<NotNeeded[]> {
  const sb = createClient();
  const rows = await fetchAll<{ client_id: string; gst_registration_id: string | null; client_gst_registrations: { gstin: string; label: string | null } | { gstin: string; label: string | null }[] | null; reason: string; created_at: string; clients: { business_name: string } | { business_name: string }[] | null }>(() =>
    sb.from('tracker_not_needed').select('client_id, gst_registration_id, reason, created_at, clients(business_name), client_gst_registrations(gstin, label)').eq('sub_service_id', subServiceId).order('client_id').order('gst_registration_id'), undefined, undefined, null);
  return rows.map((r) => {
    const g = Array.isArray(r.client_gst_registrations) ? r.client_gst_registrations[0] : r.client_gst_registrations;
    const name = (Array.isArray(r.clients) ? r.clients[0] : r.clients)?.business_name ?? 'Client';
    return { client_id: r.client_id, registration_id: r.gst_registration_id, reason: r.reason, since: r.created_at, client: nameWithRegistration(name, g?.gstin, g?.label) };
  })
    .sort((a, b) => a.client.localeCompare(b.client));
}

/** Every "not needed" of every service, as `service|filing row`. */
export async function listNotNeededKeys(sb: SupabaseClient): Promise<Set<string>> {
  try {
    const rows = await fetchAll<{ sub_service_id: string; client_id: string; gst_registration_id: string | null }>(() => sb.from('tracker_not_needed').select('sub_service_id, client_id, gst_registration_id').order('sub_service_id').order('client_id').order('gst_registration_id'), undefined, undefined, null);
    return new Set(rows.map((r) => `${r.sub_service_id}|${rowKey(r.client_id, r.gst_registration_id)}`));
  } catch (e: unknown) {
    if (isNotApplied(e)) return new Set();
    throw e;
  }
}

/** What one client is marked as not needing, as `service|filing row`. */
export async function listNotNeededForClient(sb: SupabaseClient, clientId: string): Promise<string[]> {
  const { data, error } = await sb.from('tracker_not_needed').select('sub_service_id, client_id, gst_registration_id').eq('client_id', clientId).limit(1000);
  if (error) throw error;
  return (data ?? []).map((r) => `${r.sub_service_id}|${rowKey(r.client_id, r.gst_registration_id)}`);
}

/** Reasons by filing row (see rowKey), for the deadline screens and the nightly job. Empty while the database update waits. */
export async function notNeededReasons(sb: SupabaseClient, subServiceId: string): Promise<Map<string, string>> {
  try {
    const rows = await fetchAll<{ client_id: string; gst_registration_id: string | null; reason: string }>(() => sb.from('tracker_not_needed').select('client_id, gst_registration_id, reason').eq('sub_service_id', subServiceId).order('client_id').order('gst_registration_id'), undefined, undefined, null);
    return new Map(rows.map((r) => [rowKey(r.client_id, r.gst_registration_id), r.reason]));
  } catch (e: unknown) {
    if (isNotApplied(e)) return new Map();
    throw e;
  }
}

export async function setNotNeeded(subServiceId: string, clientId: string, registrationId: string | null, reason: string | null, by: string): Promise<void> {
  const t = createClient().from('tracker_not_needed');
  const gone = t.delete().eq('sub_service_id', subServiceId).eq('client_id', clientId);
  const { error } = reason
    ? await t.upsert({ sub_service_id: subServiceId, client_id: clientId, gst_registration_id: registrationId, reason, created_by: by, created_at: new Date().toISOString() }, { onConflict: 'sub_service_id,client_id,gst_registration_id' })
    : await (registrationId ? gone.eq('gst_registration_id', registrationId) : gone.is('gst_registration_id', null));
  if (error) throw error;
}

// ---------- Setting up ----------

export async function publishTracker(subServiceId: string, items: TrackerItem[]): Promise<{ open_tasks: number; stages_added: number }> {
  const { data, error } = await createClient().rpc('publish_tracker', { p_sub_service_id: subServiceId, p_items: items });
  if (error) throw error;
  return data as { open_tasks: number; stages_added: number };
}

export async function insertTrackerColumn(c: { name: string; kind: string; scope: string; options: string[]; created_by: string }): Promise<TrackerColumn> {
  const { data, error } = await createClient().from('tracker_columns').insert(c).select(COLUMN_FIELDS).single();
  if (error) throw error;
  return data as TrackerColumn;
}

export async function updateTrackerColumn(id: string, fields: Partial<{ name: string; options: string[]; is_archived: boolean }>): Promise<TrackerColumn | null> {
  const { data, error } = await createClient().from('tracker_columns').update({ ...fields, updated_at: new Date().toISOString() }).eq('id', id).select(COLUMN_FIELDS).maybeSingle();
  if (error) throw error;
  return (data as TrackerColumn | null) ?? null;
}

/** Names of the checklist steps a service already uses, to start its tracker from. */
export async function listTemplateStages(subServiceId: string): Promise<Array<{ id: string; title: string }>> {
  const { data, error } = await createClient().from('task_template_steps')
    .select('id, title, step_order, task_templates!inner(sub_service_id, is_deleted, is_active)')
    .eq('is_deleted', false).eq('task_templates.sub_service_id', subServiceId).eq('task_templates.is_deleted', false).eq('task_templates.is_active', true).order('step_order').limit(200);
  if (error) throw error;
  return (data ?? []).map((r) => ({ id: r.id as string, title: r.title as string }));
}

/** Whether a checklist template belongs to a service that has a tracker, whose stages are then changed in the tracker. */
export async function templateHasTracker(templateId: string): Promise<boolean> {
  const { data } = await createClient().from('task_templates').select('sub_service_id').eq('id', templateId).maybeSingle();
  return !!data?.sub_service_id && (await getTrackerItems(data.sub_service_id as string)) !== null;
}

export async function countOpenTasks(subServiceId: string): Promise<number> {
  const { count, error } = await createClient().from('tasks').select('id', { count: 'exact', head: true }).eq('sub_service_id', subServiceId).eq('is_deleted', false).in('status', ['pending', 'in_progress']);
  if (error) throw error;
  return count ?? 0;
}

// ---------- Files ----------

const BUCKET = 'tracker-files';
/** Row level security on storage lets in only people who can see the task. */
export async function uploadTrackerFile(path: string, file: File, contentType: string): Promise<void> {
  const { error } = await createClient().storage.from(BUCKET).upload(path, file, { contentType, upsert: false });
  if (error) throw error;
}
export async function trackerFileUrl(path: string): Promise<string> {
  const { data, error } = await createClient().storage.from(BUCKET).createSignedUrl(path, 60, { download: true });
  if (error || !data) throw error ?? new Error('File not found');
  return data.signedUrl;
}

/** Active services with how much open work each has, busiest first, to choose one to set up. */
export async function listServicesForTracker(): Promise<Array<{ id: string; name: string; open: number }>> {
  const sb = createClient();
  const [services, tasks] = await Promise.all([
    fetchAll<{ id: string; name: string }>(() => sb.from('sub_services').select('id, name').eq('is_deleted', false).eq('is_active', true)),
    fetchAll<{ id: string; sub_service_id: string | null }>(() => sb.from('tasks').select('id, sub_service_id').eq('is_deleted', false).in('status', ['pending', 'in_progress'])),
  ]);
  const open = new Map<string, number>();
  for (const t of tasks) if (t.sub_service_id) open.set(t.sub_service_id, (open.get(t.sub_service_id) ?? 0) + 1);
  return services.map((s) => ({ ...s, open: open.get(s.id) ?? 0 })).sort((a, b) => b.open - a.open || a.name.localeCompare(b.name));
}

export async function getTrackerService(id: string): Promise<{ id: string; name: string; requires_verification: boolean } | null> {
  const { data, error } = await createClient().from('sub_services').select('id, name, requires_verification').eq('id', id).eq('is_deleted', false).maybeSingle();
  if (error) throw error;
  return data ? { id: data.id as string, name: data.name as string, requires_verification: !!data.requires_verification } : null;
}
