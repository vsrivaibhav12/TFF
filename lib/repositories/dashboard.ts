import 'server-only';
import { createClient } from '@/lib/supabase/server';

/** Open tasks due from today on, soonest first. Late ones are in listAttentionTasks. */
export async function listNextDueTasks(todayIso: string, limit = 5) {
  const sb = createClient();
  const { data } = await sb
    .from('tasks')
    .select('id, task_number, title, status, priority, due_date, clients!tasks_client_id_fkey(id, business_name), assigned_to, users_profile!tasks_assigned_to_fkey(full_name)')
    .eq('is_deleted', false)
    .in('status', ['pending', 'in_progress'])
    .gte('due_date', todayIso)
    .order('due_date')
    .order('id')
    .limit(limit);
  return data ?? [];
}


export async function listAttentionTasks(todayIso: string, limit = 3) {
  const sb = createClient();
  const { data } = await sb
    .from('tasks')
    .select('id, title, status, priority, is_stuck, due_date, clients!tasks_client_id_fkey(business_name)')
    .eq('is_deleted', false)
    .in('status', ['pending', 'in_progress'])
    // todayIso is a server-built date string, never user input.
    .or(`is_stuck.eq.true,due_date.lt.${todayIso}`)
    // Stuck tasks first, then the earliest due date, so the "needs attention" list is meaningful.
    .order('is_stuck', { ascending: false })
    .order('due_date', { ascending: true, nullsFirst: false })
    .order('id', { ascending: true })
    .limit(limit);
  return data ?? [];
}

export async function getPendingApprovals() {
  const sb = createClient();
  const [{ count: leaveCount, data: leaveData }, { count: permissionCount }, { count: timesheetCount }] = await Promise.all([
    sb.from('leave_requests').select('id, status, users_profile!leave_requests_user_id_fkey(full_name)', { count: 'exact' }).eq('status', 'pending').limit(2),
    sb.from('permission_requests').select('id', { count: 'exact' }).eq('status', 'pending'),
    sb.from('weekly_timesheet_submissions').select('id', { count: 'exact' }).eq('status', 'submitted'),
  ]);
  return {
    total: (leaveCount ?? 0) + (permissionCount ?? 0) + (timesheetCount ?? 0),
    leaveCount: leaveCount ?? 0,
    leavePreview: leaveData ?? [],
  };
}

