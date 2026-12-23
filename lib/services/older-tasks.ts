import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAll } from '@/lib/supabase/fetch-all';
import { parsePeriodKey } from '@/lib/periods';
import { taskPeriodKey } from '@/lib/services/period-grid';
import type { PlanClientInput } from '@/lib/services/deadline-plan';
import { rowKey, taskKeyer } from '@/lib/services/gst-registrations';

export interface OlderTask { id: string; client_id: string; gst_registration_id?: string | null; period_key: string | null; due_date: string | null }

/** Many older tasks carry no period. A client with one that falls in this period already has the task. Pure. */
export function markOlderTasks(clients: PlanClientInput[], tasks: OlderTask[], periodKey: string): PlanClientInput[] {
  const type = parsePeriodKey(periodKey)?.type;
  if (!type || type === 'none') return clients;
  const have = new Map<string, string>();
  const keyOf = taskKeyer(clients);
  for (const t of tasks) if (taskPeriodKey(type, t.period_key, t.due_date)?.key === periodKey) have.set(keyOf(t), t.id);
  return clients.map((c) => {
    const found = have.get(rowKey(c.client_id, c.registration_id));
    return c.existing_task_id || !found ? c : { ...c, existing_task_id: found };
  });
}

/** The clients for a deadline with older tasks counted. The person sees only tasks they may read, so a delegate may miss some. */
export async function withOlderTasks(sb: SupabaseClient, subServiceId: string, periodKey: string, clients: PlanClientInput[]): Promise<PlanClientInput[]> {
  if (clients.every((c) => c.existing_task_id)) return clients;
  const tasks = await fetchAll<OlderTask>(() => sb.from('tasks').select('id, client_id, gst_registration_id, period_key, due_date').eq('sub_service_id', subServiceId).eq('is_deleted', false).not('client_id', 'is', null));
  return markOlderTasks(clients, tasks, periodKey);
}
