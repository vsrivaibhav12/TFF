import type { SupabaseClient } from '@supabase/supabase-js';
import type { PreviousAssignee } from '@/lib/services/previous-assignee';

/** Who had each client's task for the latest earlier period of this service. Clients with none are left out. */
export async function listPreviousAssignees(
  sb: SupabaseClient,
  args: { subServiceId: string; periodType: string; periodKey: string; clientIds: string[] },
): Promise<Map<string, PreviousAssignee>> {
  if (args.clientIds.length === 0) return new Map();
  const { data, error } = await sb.rpc('previous_task_assignees', {
    p_sub_service_id: args.subServiceId, p_period_type: args.periodType, p_period_key: args.periodKey, p_client_ids: args.clientIds,
  });
  // Until the migration is applied the function does not exist: suggest nobody rather than block the form.
  if (error?.code === 'PGRST202') return new Map();
  if (error) throw error;
  return new Map(((data ?? []) as Array<{ client_id: string; user_id: string; period_key: string }>).map((r) => [r.client_id, { userId: r.user_id, periodKey: r.period_key }]));
}
