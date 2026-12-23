import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { fetchAll } from '@/lib/supabase/fetch-all';

// Database access only, for the client page. Row level security decides what each person can see.

const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);

export interface ClientOpenTask { id: string; title: string; status: string; due_date: string | null; is_stuck: boolean; period_key: string | null; sub_services: { name: string } | null; client_gst_registrations: { gstin: string; label: string | null } | null; owner: string | null }
export interface ClientTaskEvent { id: string; taskId: string; taskName: string; action: string; field_name: string | null; old_value: string | null; new_value: string | null; at: string; who: string | null }
export interface ClientBill { reference: string; status: string; billDate: string | null; dueDate: string | null; originalAmount: number; openAmount: number }
export interface ClientWork { id: string; date: string; createdAt: string; minutes: number; note: string | null; who: string | null; taskName: string | null }

export async function listClientOpenTasks(clientId: string): Promise<ClientOpenTask[]> {
  const sb = createClient();
  const rows = await fetchAll<any>(() => sb.from('tasks')
    .select('id, title, status, due_date, is_stuck, period_key, sub_services!tasks_sub_service_id_fkey(name), client_gst_registrations(gstin, label), users_profile!tasks_assigned_to_fkey(full_name)')
    .eq('client_id', clientId).eq('is_deleted', false).not('status', 'in', '(completed,cancelled)').order('due_date', { ascending: true, nullsFirst: false }));
  return rows.map((r) => ({ id: r.id, title: r.title, status: r.status, due_date: r.due_date, is_stuck: !!r.is_stuck, period_key: r.period_key, sub_services: one(r.sub_services), client_gst_registrations: one(r.client_gst_registrations), owner: one<any>(r.users_profile)?.full_name ?? null }));
}

export async function listClientTaskEvents(clientId: string, limit: number): Promise<ClientTaskEvent[]> {
  const sb = createClient();
  const { data, error } = await sb.from('task_activity')
    .select('id, task_id, action, field_name, old_value, new_value, created_at, users_profile!task_activity_changed_by_fkey(full_name), tasks!inner(client_id, is_deleted, title, sub_services!tasks_sub_service_id_fkey(name))')
    .eq('tasks.client_id', clientId).eq('tasks.is_deleted', false).order('created_at', { ascending: false }).limit(limit);
  if (error) throw error;
  return ((data ?? []) as any[]).map((r) => {
    const t = one<any>(r.tasks);
    return { id: r.id, taskId: r.task_id, taskName: one<any>(t?.sub_services)?.name ?? t?.title ?? 'Task', action: r.action, field_name: r.field_name, old_value: r.old_value, new_value: r.new_value, at: r.created_at, who: one<any>(r.users_profile)?.full_name ?? null };
  });
}

export async function listClientBills(clientId: string): Promise<ClientBill[]> {
  const sb = createClient();
  const rows = await fetchAll<any>(() => sb.from('tally_bills')
    .select('id, reference, status, bill_date, due_date, original_amount, amount, tally_ledgers!inner(client_id, is_present, ignored)')
    .eq('tally_ledgers.client_id', clientId).eq('tally_ledgers.is_present', true).eq('tally_ledgers.ignored', false));
  return rows.map((r) => ({ reference: r.reference, status: r.status, billDate: r.bill_date, dueDate: r.due_date, originalAmount: Number(r.original_amount ?? 0), openAmount: r.status === 'open' ? Math.max(0, Number(r.amount ?? 0)) : 0 }));
}

/** Work logged for the client, directly or on one of its tasks. Paged; the page shows the newest and adds up the month. */
export async function listClientWork(clientId: string, fromIso: string): Promise<ClientWork[]> {
  const sb = createClient();
  const rows = await fetchAll<any>(() => sb.from('task_workdone')
    .select('id, work_date, created_at, duration_minutes, note, tasks(title, sub_services!tasks_sub_service_id_fkey(name)), users_profile!task_workdone_user_id_fkey(full_name)')
    .eq('client_id', clientId).gte('work_date', fromIso).order('work_date', { ascending: false }), 5000);
  return rows.map((r) => {
    const t = one<any>(r.tasks);
    return { id: r.id, date: r.work_date, createdAt: r.created_at, minutes: r.duration_minutes, note: r.note, who: one<any>(r.users_profile)?.full_name ?? null, taskName: t ? one<any>(t.sub_services)?.name ?? t.title : null };
  });
}
