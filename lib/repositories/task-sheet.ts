import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { fetchAll } from '@/lib/supabase/fetch-all';
import { forPerson, MINE } from '@/lib/repositories/task-people';
import { registrationName } from '@/lib/services/gst-registrations';
import type { SheetTask } from '@/lib/services/task-sheet';

export const MOST_TASKS = 5000;
const FIELDS = 'id, task_number, title, status, priority, due_date, completed_date, period_key, period_year, period_month, period_quarter, assigned_to, is_blocked_on_client, arn_reference, bill_reference, bill_amount, people:task_assignees(user_id, role), clients!tasks_client_id_fkey(business_name), sub_services!tasks_sub_service_id_fkey(name), client_gst_registrations(gstin, label)';
const first = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] : v) ?? null;

/** The tasks a sheet shows, by due date. `person` limits them to the tasks that person is on. */
export async function listSheetTasks(opts: { statuses: string[]; finishedSince?: string; person?: string }): Promise<{ tasks: SheetTask[]; more: boolean }> {
  const sb = createClient();
  const rows = await fetchAll<any>(() => {
    let q: any = sb.from('tasks').select(opts.person ? `${FIELDS}, ${MINE}` : FIELDS).eq('is_deleted', false).in('status', opts.statuses);
    if (opts.finishedSince) q = q.gte('completed_date', opts.finishedSince);
    if (opts.person) q = forPerson(q, opts.person);
    return q.order('due_date', { ascending: !opts.finishedSince, nullsFirst: false });
  }, MOST_TASKS + 1);
  const tasks = rows.slice(0, MOST_TASKS).map(({ people, clients, sub_services, client_gst_registrations, mine: _mine, ...t }): SheetTask => {
    const gst = first<{ gstin: string; label: string | null }>(client_gst_registrations);
    return {
      ...t, client: first<{ business_name: string }>(clients)?.business_name ?? '', service: first<{ name: string }>(sub_services)?.name ?? '', gst: gst ? registrationName(gst.gstin, gst.label) : '',
      also: ((people ?? []) as Array<{ user_id: string; role: string }>).filter((p) => p.role === 'assignee' && p.user_id !== t.assigned_to).map((p) => p.user_id),
    };
  });
  return { tasks, more: rows.length > MOST_TASKS };
}
