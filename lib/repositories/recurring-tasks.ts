import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAll } from '@/lib/supabase/fetch-all';
import type { PastTask } from '@/lib/services/recurring-tasks';

/** Service ids that create their own tasks. Null until the database has the setting. */
export async function listAutoCreateIds(sb: SupabaseClient): Promise<Set<string> | null> {
  const { data, error } = await sb.from('sub_services').select('id').eq('auto_create', true).eq('is_deleted', false);
  if (error?.code === '42703') return null;
  if (error) throw error;
  return new Set((data ?? []).map((r) => r.id as string));
}

export async function setAutoCreate(sb: SupabaseClient, subServiceId: string, on: boolean): Promise<boolean> {
  const { data, error } = await sb.from('sub_services').update({ auto_create: on }).eq('id', subServiceId).eq('is_deleted', false).select('id');
  if (error) throw error;
  return (data ?? []).length > 0;
}

export async function countLinkedClients(sb: SupabaseClient): Promise<Map<string, number>> {
  const rows = await fetchAll<{ sub_service_id: string }>(() => sb.from('client_sub_services').select('sub_service_id, clients!inner(is_deleted)').neq('is_active', false).eq('clients.is_deleted', false));
  const out = new Map<string, number>();
  for (const r of rows) out.set(r.sub_service_id, (out.get(r.sub_service_id) ?? 0) + 1);
  return out;
}

/** Every task the service ever had. Deleted ones count: someone decided that client did not need it. */
export async function listPastTasks(sb: SupabaseClient, subServiceId: string): Promise<PastTask[]> {
  return fetchAll<PastTask>(() => sb.from('tasks').select('client_id, gst_registration_id, period_key, due_date, assigned_to, is_deleted, created_at').eq('sub_service_id', subServiceId).not('client_id', 'is', null));
}

export async function listActiveStaffIds(sb: SupabaseClient): Promise<{ all: Set<string>; admins: string[] }> {
  const { data, error } = await sb.from('users_profile').select('id, role').in('role', ['admin', 'team']).eq('is_active', true);
  if (error) throw error;
  return { all: new Set((data ?? []).map((r) => r.id as string)), admins: (data ?? []).filter((r) => r.role === 'admin').map((r) => r.id as string) };
}

export async function autoCreateRows(sb: SupabaseClient, args: Record<string, unknown>): Promise<{ created: Array<{ client_id: string; assigned_to: string }>; failed: Array<{ client_id: string; reason: string }> }> {
  const { data, error } = await sb.rpc('auto_create_deadline_tasks', args);
  if (error) throw error;
  return { created: data?.created ?? [], failed: data?.failed ?? [] };
}
