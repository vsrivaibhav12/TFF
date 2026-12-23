import type { SupabaseClient } from '@supabase/supabase-js';
import { rowKey } from '@/lib/services/gst-registrations';
import type { PreviousAssignee } from '@/lib/services/previous-assignee';

/**
 * Who had each client's task for the latest earlier period of this service, by filing row (see rowKey). A registration
 * with no earlier task has no entry; `previousFor` then falls back to the client's.
 */
export async function listPreviousAssignees(
  sb: SupabaseClient,
  args: { subServiceId: string; periodType: string; periodKey: string; clientIds: string[] },
): Promise<Map<string, PreviousAssignee>> {
  if (args.clientIds.length === 0) return new Map();
  const { data, error } = await sb.rpc('previous_task_assignees', {
    p_sub_service_id: args.subServiceId, p_period_type: args.periodType, p_period_key: args.periodKey, p_client_ids: [...new Set(args.clientIds)],
  });
  // Until the migration is applied the function does not exist: suggest nobody rather than block the form.
  if (error?.code === 'PGRST202') return new Map();
  if (error) throw error;
  return new Map(((data ?? []) as Array<{ client_id: string; registration_id?: string | null; user_id: string; period_key: string }>).map((r) => [rowKey(r.client_id, r.registration_id), { userId: r.user_id, periodKey: r.period_key }]));
}

