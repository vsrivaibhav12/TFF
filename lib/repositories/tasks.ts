import { classifyTaskInsertError, formatTaskNumber, friendlyTaskWriteMessage, parseTaskSequence } from '@/lib/services/task-number';
import 'server-only';
import { createClient } from '@/lib/supabase/server';
import type { TaskStatus } from '@/lib/validation/schemas';
import { todayIST } from '@/lib/utils';
import { mergeById, wrapLike } from '@/lib/supabase/safe-search';
import { fetchAll, chunkArray } from '@/lib/supabase/fetch-all';

export interface TaskRow {
  id: string;
  task_number: string | null;
  title: string;
  status: TaskStatus;
  priority: string;
  due_date: string | null;
  period_year: number | null;
  period_month: number | null;
  period_quarter: number | null;
  period_key?: string | null;
  assigned_to: string | null;
  reviewer_id: string | null;
  sub_service_id: string | null;
  client_id: string | null;
  is_blocked_on_client: boolean;
  is_stuck: boolean;
  stuck_reason_code: string | null;
  verification_status: string | null;
  is_billable: boolean;
  bill_reference: string | null;
  is_verified: boolean;
  created_at: string;
  updated_at: string;
  is_deleted?: boolean;
  deleted_at?: string | null;
  deleted_by?: string | null;
  clients: { id: string; business_name: string } | null;
  users_profile: { id: string; full_name: string; email: string } | null;
  sub_services: { id: string; code: string; name: string } | null;
}

export interface TaskDetail extends TaskRow {
  assignee: { id: string; full_name: string; email: string } | null;
  reviewer: { id: string; full_name: string; email: string } | null;
  sub_services: { id: string; code: string; name: string; services: { name: string } | null } | null;
  description: string | null;
  bill_amount: number | null;
  arn_reference: string | null;
  is_arn_client_visible: boolean;
  started_date: string | null;
  task_template_id: string | null;
}

function normalizeFkArray(row: Record<string, unknown>, key: string) {
  const value = row[key];
  if (row && Array.isArray(value) && value.length > 0) {
    row[key] = value[0];
  } else if (row && Array.isArray(value)) {
    row[key] = null;
  }
}

export type TaskFilterOpts = {
  clientId?: string;
  assignedTo?: string;
  status?: Array<TaskStatus | 'blocked' | 'stuck'>;
  priority?: string[];
  subServiceIds?: string[];
  dueFrom?: string;
  dueTo?: string;
  periodYear?: number;
  periodMonth?: number;
  isBillable?: boolean;
  isStuck?: boolean;
  isVerified?: boolean;
  /** Verification state of the task, for example 'pending' for completed work awaiting a reviewer. */
  verificationStatus?: string;
  labels?: string[];
  q?: string;
  /** Only tasks that are stuck or high priority (used by the list stat cards). */
  stuckOrHigh?: boolean;
  /** Only tasks due on this exact date (YYYY-MM-DD). */
  dueOn?: string;
};

// Keep `.in('id', [...])` lists short: each uuid adds ~40 characters to the
// request URL, and very long URLs are rejected by the API gateway.
const ID_CHUNK = 200;

/**
 * Resolve label and free-text search into a list of matching task ids.
 * Returns undefined when neither filter is used, [] when nothing matches.
 * Every lookup is paged so results stay complete beyond 1,000 rows.
 */
async function resolveTaskIdFilter(
  sb: ReturnType<typeof createClient>,
  opts: Pick<TaskFilterOpts, 'labels' | 'q'>,
): Promise<string[] | undefined> {
  const hasQ = !!opts.q?.trim();
  if (!hasQ && !opts.labels?.length) return undefined;

  // Fast path: one database call (see db/migrations/2026-11-12-search-task-ids.sql).
  // If the function has not been applied yet, fall through to the multi-query path below.
  try {
    const rows = await fetchAll<{ id: string }>(() =>
      sb.rpc('search_task_ids', {
        p_pattern: hasQ ? wrapLike(opts.q!.trim()) : null,
        p_labels: opts.labels?.length ? opts.labels : null,
      }),
    );
    return rows.map((r) => r.id);
  } catch {
    // fall back
  }

  let ids: Set<string> | undefined;

  if (opts.labels?.length) {
    const rows = await fetchAll<{ task_id: string }>(() =>
      sb.from('task_label_assignments').select('task_id').in('label_code', opts.labels!).order('task_id').order('label_code'),
      50000, 1000, null,
    );
    ids = new Set(rows.map((r) => r.task_id));
    if (ids.size === 0) return [];
  }

  if (opts.q?.trim()) {
    const term = wrapLike(opts.q.trim());
    // Separate queries (not .or()) so user text can never alter the filter syntax.
    const [titleM, numberM, clientM, subM] = await Promise.all([
      fetchAll<{ id: string }>(() => sb.from('tasks').select('id').ilike('title', term).eq('is_deleted', false).order('id')),
      fetchAll<{ id: string }>(() => sb.from('tasks').select('id').ilike('task_number', term).eq('is_deleted', false).order('id')),
      fetchAll<{ id: string }>(() => sb.from('clients').select('id').ilike('business_name', term).eq('is_deleted', false).order('id')),
      fetchAll<{ id: string }>(() => sb.from('sub_services').select('id').ilike('name', term).eq('is_deleted', false).order('id')),
    ]);
    const matched = new Set<string>(mergeById([titleM, numberM]).map((r) => r.id));

    // Tasks that belong to matching clients / sub-services.
    const clientIds = clientM.map((r) => r.id);
    const subIds = subM.map((r) => r.id);
    for (let i = 0; i < clientIds.length; i += ID_CHUNK) {
      const chunk = clientIds.slice(i, i + ID_CHUNK);
      const rows = await fetchAll<{ id: string }>(() => sb.from('tasks').select('id').in('client_id', chunk).eq('is_deleted', false).order('id'));
      rows.forEach((r) => matched.add(r.id));
    }
    for (let i = 0; i < subIds.length; i += ID_CHUNK) {
      const chunk = subIds.slice(i, i + ID_CHUNK);
      const rows = await fetchAll<{ id: string }>(() => sb.from('tasks').select('id').in('sub_service_id', chunk).eq('is_deleted', false).order('id'));
      rows.forEach((r) => matched.add(r.id));
    }

    ids = ids ? new Set([...ids].filter((id) => matched.has(id))) : matched;
    if (ids.size === 0) return [];
  }

  return ids ? [...ids] : undefined;
}

function applyStatusFilter(query: any, status: TaskFilterOpts['status']) {
  let q = query;
  if (!status?.length) return q;
  const hasBlocked = status.includes('blocked');
  const hasStuck = status.includes('stuck');
  const realStatuses = status.filter((s): s is TaskStatus =>
    s === 'pending' || s === 'in_progress' || s === 'completed' || s === 'cancelled',
  );

  if (hasBlocked && hasStuck && realStatuses.length === 0) {
    q = q.or('is_blocked_on_client.eq.true,is_stuck.eq.true');
  } else if (hasBlocked && hasStuck && realStatuses.length > 0) {
    q = q.or(`is_blocked_on_client.eq.true,is_stuck.eq.true,status.in.(${realStatuses.join(',')})`);
  } else if (hasBlocked && realStatuses.length > 0) {
    q = q.or(`is_blocked_on_client.eq.true,status.in.(${realStatuses.join(',')})`);
  } else if (hasStuck && realStatuses.length > 0) {
    q = q.or(`is_stuck.eq.true,status.in.(${realStatuses.join(',')})`);
  } else if (hasBlocked) {
    // Waiting on a client is about work still open, which is also what the dashboards count.
    q = q.eq('is_blocked_on_client', true).in('status', ['pending', 'in_progress']);
  } else if (hasStuck) {
    q = q.eq('is_stuck', true);
  } else if (realStatuses.length > 0) {
    q = q.in('status', realStatuses);
  }
  return q;
}

function applyTaskFilters(query: any, opts: TaskFilterOpts, ids: string[] | undefined) {
  let q = query;
  if (ids) q = q.in('id', ids);
  if (opts.clientId) q = q.eq('client_id', opts.clientId);
  if (opts.subServiceIds?.length) q = q.in('sub_service_id', opts.subServiceIds);
  if (opts.dueFrom) q = q.gte('due_date', opts.dueFrom);
  if (opts.dueTo) q = q.lte('due_date', opts.dueTo);
  if (opts.periodYear) q = q.eq('period_year', opts.periodYear);
  if (opts.periodMonth) q = q.eq('period_month', opts.periodMonth);
  if (opts.isBillable !== undefined) q = q.eq('is_billable', opts.isBillable);
  if (opts.isStuck !== undefined) q = q.eq('is_stuck', opts.isStuck);
  if (opts.isVerified !== undefined) q = q.eq('is_verified', opts.isVerified);
  if (opts.verificationStatus) q = q.eq('verification_status', opts.verificationStatus);
  if (opts.priority?.length) q = q.in('priority', opts.priority);
  if (opts.stuckOrHigh) q = q.or('is_stuck.eq.true,priority.eq.high');
  if (opts.dueOn) q = q.eq('due_date', opts.dueOn);
  if (opts.assignedTo === 'unassigned') q = q.is('assigned_to', null);
  else if (opts.assignedTo) q = q.eq('assigned_to', opts.assignedTo);
  return applyStatusFilter(q, opts.status);
}

const TASK_LIST_SELECT = 'id, task_number, title, status, priority, due_date, period_year, period_month, period_quarter, period_key, assigned_to, reviewer_id, sub_service_id, client_id, is_blocked_on_client, is_stuck, stuck_reason_code, verification_status, is_billable, bill_reference, is_verified, created_at, updated_at, clients!tasks_client_id_fkey(id, business_name), users_profile!tasks_assigned_to_fkey(id, full_name, email), sub_services!tasks_sub_service_id_fkey(id, code, name)';

async function fetchTaskRows(
  sb: ReturnType<typeof createClient>,
  opts: TaskFilterOpts,
  ids: string[] | undefined,
  offset: number,
  limit: number,
): Promise<TaskRow[]> {
  const q = applyTaskFilters(
    sb.from('tasks').select(TASK_LIST_SELECT).eq('is_deleted', false)
      .order('due_date', { ascending: true, nullsFirst: false })
      .order('id', { ascending: true }),
    opts,
    ids,
  ).range(offset, offset + limit - 1);
  const { data, error } = await q;
  if (error) throw error;
  for (const row of (data ?? []) as Record<string, unknown>[]) {
    normalizeFkArray(row, 'users_profile');
    normalizeFkArray(row, 'clients');
    normalizeFkArray(row, 'sub_services');
  }
  return (data ?? []) as unknown as TaskRow[];
}

export async function listTasks(opts: TaskFilterOpts & { limit?: number; offset?: number } = {}): Promise<TaskRow[]> {
  const sb = createClient();
  const limit = opts.limit ?? 100;
  const offset = opts.offset ?? 0;

  const ids = await resolveTaskIdFilter(sb, opts);
  if (ids && ids.length === 0) return [];

  if (!ids || ids.length <= ID_CHUNK) {
    return fetchTaskRows(sb, opts, ids, offset, limit);
  }

  // Large id lists: query in chunks, then merge, sort and page in memory.
  const all: TaskRow[] = [];
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    all.push(...(await fetchTaskRows(sb, opts, ids.slice(i, i + ID_CHUNK), 0, ID_CHUNK)));
  }
  all.sort((x, y) => {
    if (x.due_date === y.due_date) return x.id.localeCompare(y.id);
    if (x.due_date === null) return 1;
    if (y.due_date === null) return -1;
    return x.due_date < y.due_date ? -1 : 1;
  });
  return all.slice(offset, offset + limit);
}

export async function countTasks(opts: TaskFilterOpts = {}) {
  const sb = createClient();
  const ids = await resolveTaskIdFilter(sb, opts);
  if (ids && ids.length === 0) return 0;

  const countFor = async (subset: string[] | undefined) => {
    const q = applyTaskFilters(
      sb.from('tasks').select('id', { count: 'exact', head: true }).eq('is_deleted', false),
      opts,
      subset,
    );
    const { count, error } = await q;
    if (error) throw error;
    return count ?? 0;
  };

  if (!ids || ids.length <= ID_CHUNK) return countFor(ids);
  let total = 0;
  for (let i = 0; i < ids.length; i += ID_CHUNK) total += await countFor(ids.slice(i, i + ID_CHUNK));
  return total;
}

export type TaskTabCounts = { open: number; overdue: number; today: number; week: number; waiting: number; unassigned: number };

/**
 * The counts for the task list's six view tabs in one database call (see db/migrations/2026-11-15-task-tab-counts.sql).
 * Returns null when the single query cannot answer: a text or label search is on, or the function is missing.
 * The caller then falls back to counting each tab separately.
 */
export async function countTaskTabs(
  base: TaskFilterOpts,
  dates: { todayIso: string; weekEndIso: string },
): Promise<TaskTabCounts | null> {
  if (base.q?.trim() || base.labels?.length) return null;
  const sb = createClient();
  const { data, error } = await sb.rpc('task_tab_counts', {
    p_today: dates.todayIso,
    p_week_end: dates.weekEndIso,
    p_client: base.clientId ?? null,
    p_sub_services: base.subServiceIds?.length ? base.subServiceIds : null,
    p_period_year: base.periodYear ?? null,
    p_period_month: base.periodMonth ?? null,
    p_is_billable: base.isBillable ?? null,
    p_is_stuck: base.isStuck ?? null,
    p_is_verified: base.isVerified ?? null,
    p_priority: base.priority?.length ? base.priority : null,
    p_assigned: base.assignedTo ?? null,
  });
  if (error || !data) return null;
  const row = (Array.isArray(data) ? data[0] : data) as Record<string, number | string> | undefined;
  if (!row) return null;
  return {
    open: Number(row.open_count),
    overdue: Number(row.overdue_count),
    today: Number(row.today_count),
    week: Number(row.week_count),
    waiting: Number(row.waiting_count),
    unassigned: Number(row.unassigned_count),
  };
}

export async function getTask(id: string): Promise<TaskDetail | null> {
  const sb = createClient();
  const { data, error } = await sb
    .from('tasks')
    .select(`
      id, task_number, title, description, status, priority,
      client_id, sub_service_id, task_template_id,
      assigned_to, reviewer_id,
      created_date, due_date, started_date, completed_date,
      period_month, period_year, period_quarter, period_key, period_type,
      is_billable, bill_reference, bill_amount, billed, billed_date,
      is_recurring, arn_reference, is_arn_client_visible,
      is_verified, is_blocked_on_client, is_stuck, stuck_reason_code, verification_status,
      created_at, updated_at,
      clients!tasks_client_id_fkey(id, business_name),
      sub_services!tasks_sub_service_id_fkey(code, name, services!sub_services_service_id_fkey(name)),
      assignee:users_profile!tasks_assigned_to_fkey(id, full_name, email),
      reviewer:users_profile!tasks_reviewer_id_fkey(id, full_name, email)
    `)
    .eq('id', id)
    .eq('is_deleted', false)
    .maybeSingle();
  if (error) throw error;
  if (data) {
    normalizeFkArray(data, 'assignee');
    normalizeFkArray(data, 'reviewer');
    normalizeFkArray(data, 'clients');
    normalizeFkArray(data, 'sub_services');
    if (data.sub_services) {
      normalizeFkArray(data.sub_services as unknown as Record<string, unknown>, 'services');
    }
    const { data: assignees } = await sb
      .from('task_assignees')
      .select('role, users_profile!task_assignees_user_id_fkey(id, full_name, email)')
      .eq('task_id', id);
    const rows = (assignees ?? []) as Array<{ role: string; users_profile: unknown }>;
    const extractUser = (r: { role: string; users_profile: unknown }) => {
      const u = Array.isArray(r.users_profile) ? r.users_profile[0] : r.users_profile;
      return u && (u as { id?: string }).id ? u : null;
    };
    (data as Record<string, unknown>).assignees = rows.filter((r) => r.role === 'assignee').map(extractUser).filter(Boolean);
    (data as Record<string, unknown>).reviewers = rows.filter((r) => r.role === 'reviewer').map(extractUser).filter(Boolean);
  }
  return data as TaskDetail | null;
}

export async function listTaskActivity(taskId: string, limit = 100) {
  const sb = createClient();
  const { data, error } = await sb
    .from('task_activity')
    .select('id, action, field_name, old_value, new_value, created_at, users_profile!task_activity_changed_by_fkey(full_name, email)')
    .eq('task_id', taskId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data ?? [];
}

export async function listTaskNotes(taskId: string, limit = 100) {
  const sb = createClient();
  const { data, error } = await sb
    .from('task_notes')
    .select('id, note_text, created_at, users_profile!task_notes_created_by_fkey(full_name, email, role)')
    .eq('task_id', taskId)
    .eq('is_deleted', false)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data ?? [];
}

export async function countTasksByStatus(opts: { assignedTo?: string; clientId?: string } = {}) {
  const sb = createClient();
  const counts: Record<string, number> = {
    pending: 0,
    in_progress: 0,
    completed: 0,
    cancelled: 0,
  };

  const { data, error } = await sb.rpc('count_tasks_by_status', {
    p_assigned_to: opts.assignedTo || null,
    p_client_id: opts.clientId || null,
  });

  if (error) throw error;
  for (const row of (data ?? []) as Array<{ status: string; count: number | string }>) {
    counts[row.status] = Number(row.count);
  }
  return counts;
}

export async function countOverdueTasks(opts: { assignedTo?: string } = {}) {
  const sb = createClient();
  const today = todayIST();
  let q = sb.from('tasks').select('id', { count: 'exact', head: true })
    .eq('is_deleted', false)
    .lt('due_date', today)
    .not('status', 'in', '(completed,cancelled)');
  if (opts.assignedTo) q = q.eq('assigned_to', opts.assignedTo);
  const { count, error } = await q;
  if (error) throw error;
  return count ?? 0;
}

export async function createTaskRecord(payload: Record<string, unknown>) {
  const sb = createClient();
  const { data, error } = await sb.from('tasks').insert(payload).select('id').single();
  if (error) throw error;
  return data;
}

export async function setTaskAssignees(taskId: string, assigneeIds: string[], reviewerIds: string[], assignedBy: string) {
  const sb = createClient();
  const { error: delError } = await sb.from('task_assignees').delete().eq('task_id', taskId);
  if (delError) throw delError;
  const rows = [
    ...assigneeIds.map((userId) => ({ task_id: taskId, user_id: userId, role: 'assignee' as const, assigned_by: assignedBy })),
    ...reviewerIds.map((userId) => ({ task_id: taskId, user_id: userId, role: 'reviewer' as const, assigned_by: assignedBy })),
  ];
  if (rows.length > 0) {
    const { error } = await sb.from('task_assignees').insert(rows);
    if (error) throw error;
  }
}

/**
 * Replace the people holding one role (assignee or reviewer) on a task with a single user,
 * or with nobody. The other role is left untouched.
 */
export async function setTaskRoleUser(taskId: string, role: 'assignee' | 'reviewer', userId: string | null, assignedBy: string) {
  const sb = createClient();
  const { error: delError } = await sb.from('task_assignees').delete().eq('task_id', taskId).eq('role', role);
  if (delError) throw delError;
  if (userId) {
    const { error } = await sb.from('task_assignees').insert({ task_id: taskId, user_id: userId, role, assigned_by: assignedBy });
    if (error) throw error;
  }
}

export async function updateTaskRecord(id: string, payload: Record<string, unknown>) {
  const sb = createClient();
  const { data, error } = await sb.from('tasks').update(payload).eq('id', id).select('id');
  if (error) throw Object.assign(new Error(friendlyTaskWriteMessage(error.message)), { code: error.code });
  // Row level security turns a forbidden update into zero rows changed with no error.
  if (!data || data.length === 0) throw Object.assign(new Error('Task not found or you do not have permission to change it.'), { code: 'NOT_FOUND' });
}

export async function softDeleteTaskRecord(id: string, userId: string) {
  const sb = createClient();
  const { data, error } = await sb.from('tasks').update({
    is_deleted: true,
    deleted_at: new Date().toISOString(),
    deleted_by: userId,
  }).eq('id', id).select('id');
  if (error) throw error;
  if (!data || data.length === 0) throw Object.assign(new Error('Task not found or you do not have permission to delete it.'), { code: 'NOT_FOUND' });
}

/**
 * Generate the next sequential task number.
 * Format: T-YY-NNNN (e.g. T-26-0001).
 */
export async function generateNextTaskNumber(): Promise<string> {
  const sb = createClient();
  const yy = new Date().getFullYear().toString().slice(-2);
  const prefix = `T-${yy}-`;
  const { data } = await sb
    .from('tasks')
    .select('task_number')
    .eq('is_deleted', false)
    .ilike('task_number', `${prefix}%`)
    .order('task_number', { ascending: false })
    .limit(1)
    .maybeSingle();
  const lastNum = data?.task_number ? parseInt(data.task_number.slice(-4), 10) : 0;
  const next = (lastNum + 1).toString().padStart(4, '0');
  return `${prefix}${next}`;
}

/**
 * Create a task with an auto-generated task number, retrying on unique constraint violations.
 * This combines number generation and insertion to prevent race conditions.
 */
export async function createTaskWithAutoNumber(payload: Record<string, unknown>, maxRetries = 5): Promise<{ id: string; task_number: string }> {
  const sb = createClient();
  const yy = new Date().getFullYear().toString().slice(-2);
  const prefix = `T-${yy}-`;

  for (let attempt = 0; attempt < maxRetries; attempt++) {
    // Text order puts T-26-9999 after T-26-10000, so look for five-digit numbers first.
    const { data: longRow } = await sb
      .from('tasks')
      .select('task_number')
      .eq('is_deleted', false)
      .ilike('task_number', `${prefix}_____%`)
      .order('task_number', { ascending: false })
      .limit(1)
      .maybeSingle();
    const { data: maxRow } = longRow
      ? { data: longRow }
      : await sb
          .from('tasks')
          .select('task_number')
          .eq('is_deleted', false)
          .ilike('task_number', `${prefix}%`)
          .order('task_number', { ascending: false })
          .limit(1)
          .maybeSingle();

    const candidate = formatTaskNumber(prefix, parseTaskSequence(maxRow?.task_number) + 1 + attempt);

    const { data: inserted, error } = await sb
      .from('tasks')
      .insert({ ...payload, task_number: candidate } as Record<string, unknown>)
      .select('id, task_number')
      .single();

    if (!error) return inserted as { id: string; task_number: string };

    // Retry only when the task number was taken. Any other failure is reported as it is, in plain words.
    const kind = classifyTaskInsertError(error);
    if (kind === 'retry_number') continue;
    throw Object.assign(new Error(friendlyTaskWriteMessage(error.message ?? 'Could not create the task')), { code: kind === 'duplicate_period' ? 'DUPLICATE_PERIOD' : error.code });
  }

  throw new Error('Failed to generate unique task number after maximum retries');
}

export async function addTaskActivity(payload: Record<string, unknown>) {
  const sb = createClient();
  const { error } = await sb.from('task_activity').insert(payload);
  if (error) throw error;
}

export async function addTaskNoteRecord(payload: Record<string, unknown>) {
  const sb = createClient();
  const { error } = await sb.from('task_notes').insert(payload);
  if (error) throw error;
}

export async function getTaskSteps(taskId: string): Promise<Array<{ id: string; is_required: boolean; completed_at: string | null }>> {
  const sb = createClient();
  const { data, error } = await sb
    .from('task_steps')
    .select('id, is_required, completed_at')
    .eq('task_id', taskId);
  if (error) throw error;
  return (data ?? []) as Array<{ id: string; is_required: boolean; completed_at: string | null }>;
}

export async function getSubServiceRequiresVerification(subServiceId: string) {
  const sb = createClient();
  const { data, error } = await sb
    .from('sub_services')
    .select('requires_client_input')
    .eq('id', subServiceId)
    .eq('is_deleted', false)
    .maybeSingle();
  if (error) throw error;
  return data;
}

/**
 * Enrich a list of tasks with progress_pct from task_steps.
 * Efficiently batches progress lookups (single query for all tasks).
 */
export async function enrichTasksWithProgress<T extends { id: string }>(tasks: T[]): Promise<T[]> {
  if (tasks.length === 0) return tasks;
  const { getTaskStepCompletionBatch } = await import('./task-steps');
  const taskIds = tasks.map((t) => t.id);
  const completions = await getTaskStepCompletionBatch(taskIds);
  return tasks.map((t) => {
    const { total, completed } = completions.get(t.id) ?? { total: 0, completed: 0 };
    const progress_pct = total === 0 ? 0 : Math.round((completed / total) * 100);
    return { ...t, progress_pct, step_total: total, step_completed: completed };
  });
}

/** Adds minutes_logged: the total of every work-done entry on each task. */
export async function enrichTasksWithTimeSpent<T extends { id: string }>(tasks: T[]): Promise<(T & { minutes_logged: number })[]> {
  if (tasks.length === 0) return [];
  const sb = createClient();
  const totals = new Map<string, number>();
  for (const ids of chunkArray(tasks.map((t) => t.id), 150)) {
    const rows = await fetchAll<{ task_id: string; duration_minutes: number }>(() =>
      sb.from('task_workdone').select('task_id, duration_minutes').in('task_id', ids),
    );
    for (const r of rows) totals.set(r.task_id, (totals.get(r.task_id) ?? 0) + r.duration_minutes);
  }
  return tasks.map((t) => ({ ...t, minutes_logged: totals.get(t.id) ?? 0 }));
}

export async function enrichTasksWithLabels<T extends { id: string }>(tasks: T[]): Promise<T[]> {
  if (tasks.length === 0) return tasks;
  const { listLabelsForTasks } = await import('./task-custom-fields');
  const taskIds = tasks.map((t) => t.id);
  const labelMap = await listLabelsForTasks(taskIds);
  return tasks.map((t) => ({ ...t, labels: labelMap.get(t.id) ?? [] }));
}

export async function getTaskClosureVelocity(days = 30): Promise<{ date: string; count: number }[]> {
  const sb = createClient();
  const { todayIST } = await import('@/lib/utils');
  const today = todayIST();

  const { data } = await sb.rpc('get_task_closure_velocity', { p_days: days });

  const counts: Record<string, number> = {};
  for (const row of (data ?? []) as Array<{ date: string; count: number | string }>) {
    counts[row.date] = Number(row.count);
  }

  // Fill in missing dates with 0
  const result: { date: string; count: number }[] = [];
  for (let i = days; i >= 0; i--) {
    const d = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date(Date.now() - i * 86_400_000));
    result.push({ date: d, count: counts[d] ?? 0 });
  }
  return result;
}

/**
 * Open (pending or in progress) tasks with just the fields needed to measure workload.
 * Paged so it stays correct beyond 1,000 rows.
 */
export async function listOpenTaskLoad(): Promise<Array<{ assigned_to: string | null; due_date: string | null; is_stuck: boolean }>> {
  const sb = createClient();
  return fetchAll<{ assigned_to: string | null; due_date: string | null; is_stuck: boolean }>(() =>
    sb.from('tasks').select('id, assigned_to, due_date, is_stuck').eq('is_deleted', false).in('status', ['pending', 'in_progress']),
  );
}

/**
 * Ids of every task matching a filter, up to `cap`. Returns `truncated: true` when more
 * than `cap` tasks match so callers can refuse instead of acting on a partial set.
 */
export async function listTaskIdsForFilter(
  opts: TaskFilterOpts,
  cap = 500,
): Promise<{ ids: string[]; truncated: boolean }> {
  const sb = createClient();
  const searchIds = await resolveTaskIdFilter(sb, opts);
  if (searchIds && searchIds.length === 0) return { ids: [], truncated: false };

  const subsets: Array<string[] | undefined> = [];
  if (!searchIds) subsets.push(undefined);
  else for (let i = 0; i < searchIds.length; i += ID_CHUNK) subsets.push(searchIds.slice(i, i + ID_CHUNK));

  const out: string[] = [];
  for (const subset of subsets) {
    const rows = await fetchAll<{ id: string }>(
      () => applyTaskFilters(sb.from('tasks').select('id').eq('is_deleted', false), opts, subset),
      cap + 1,
    );
    out.push(...rows.map((r) => r.id));
    if (out.length > cap) break;
  }
  return { ids: out.slice(0, cap), truncated: out.length > cap };
}

/**
 * Set the assignee on many tasks at once. Closed (completed or cancelled) and deleted tasks
 * are left alone. Returns the ids that were actually changed. Mirrors the single-task
 * assign: the `assigned_to` column and the assignee rows in `task_assignees` both change,
 * reviewers are kept, and one activity entry is written per task.
 */
export async function reassignTasks(ids: string[], assigneeId: string | null, changedBy: string): Promise<string[]> {
  const sb = createClient();
  const updated: string[] = [];

  for (const chunk of chunkArray(ids, 100)) {
    const { data, error } = await sb
      .from('tasks')
      .update({ assigned_to: assigneeId, updated_at: new Date().toISOString() })
      .in('id', chunk)
      .eq('is_deleted', false)
      .not('status', 'in', '(completed,cancelled)')
      .select('id');
    if (error) throw error;
    updated.push(...((data ?? []) as Array<{ id: string }>).map((r) => r.id));
  }

  for (const chunk of chunkArray(updated, 100)) {
    const { error: delErr } = await sb.from('task_assignees').delete().in('task_id', chunk).eq('role', 'assignee');
    if (delErr) throw delErr;
    if (assigneeId) {
      const { error } = await sb.from('task_assignees').insert(
        chunk.map((taskId) => ({ task_id: taskId, user_id: assigneeId, role: 'assignee' as const, assigned_by: changedBy })),
      );
      if (error) throw error;
    }
    const { error: actErr } = await sb.from('task_activity').insert(
      chunk.map((taskId) => ({
        task_id: taskId,
        action: 'assignment_changed',
        field_name: 'assignment',
        new_value: `assignees=${assigneeId ?? '-'} (bulk reassign)`,
        changed_by: changedBy,
      })),
    );
    if (actErr) throw actErr;
  }
  return updated;
}

/**
 * Every task matching a filter, with names resolved, for exports. Reads in pages of 500 so
 * the 1,000-row API cap never cuts it short, and stops at `cap` rows (reporting `truncated`).
 */
export async function listTasksForExport(
  opts: TaskFilterOpts,
  cap = 10000,
): Promise<{ rows: TaskRow[]; truncated: boolean }> {
  const sb = createClient();
  const searchIds = await resolveTaskIdFilter(sb, opts);
  if (searchIds && searchIds.length === 0) return { rows: [], truncated: false };

  const subsets: Array<string[] | undefined> = [];
  if (!searchIds) subsets.push(undefined);
  else for (let i = 0; i < searchIds.length; i += ID_CHUNK) subsets.push(searchIds.slice(i, i + ID_CHUNK));

  const PAGE = 500;
  const all: TaskRow[] = [];
  for (const subset of subsets) {
    for (let offset = 0; all.length <= cap; offset += PAGE) {
      const rows = await fetchTaskRows(sb, opts, subset, offset, PAGE);
      all.push(...rows);
      if (rows.length < PAGE) break;
    }
    if (all.length > cap) break;
  }
  if (subsets.length > 1) {
    all.sort((x, y) => {
      if (x.due_date === y.due_date) return x.id.localeCompare(y.id);
      if (x.due_date === null) return 1;
      if (y.due_date === null) return -1;
      return x.due_date < y.due_date ? -1 : 1;
    });
  }
  return { rows: all.slice(0, cap), truncated: all.length > cap };
}
