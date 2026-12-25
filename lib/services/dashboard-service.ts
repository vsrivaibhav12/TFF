import { listNextDueTasks, listAttentionTasks, getPendingApprovals } from '@/lib/repositories/dashboard';
import { enrichTasksWithProgress } from '@/lib/repositories/tasks';
import { listAttendanceForDate } from '@/lib/repositories/attendance';
import { listTeamUsers } from '@/lib/repositories/clients';
import { todayIST } from '@/lib/utils';

/** The lists and counts on the admin home. Load only what the page shows: every query here delays it. */
export async function getAdminDashboardData() {
  const todayIso = todayIST();

  const [recentTasks, attentionTasks, pendingApprovals, attendanceToday, teamMembers] = await Promise.all([
    listNextDueTasks(todayIso, 6).then(enrichTasksWithProgress),
    listAttentionTasks(todayIso, 6),
    getPendingApprovals(),
    listAttendanceForDate(todayIso),
    listTeamUsers(),
  ]);

  const logs = new Map(attendanceToday.map((a: any) => [a.user_id, a]));
  return {
    recentTasks,
    attentionTasks,
    pendingApprovals,
    attendanceToday: {
      presentCount: attendanceToday.filter((a) => a.status === 'present').length,
      onLeaveCount: attendanceToday.filter((a) => a.status === 'leave').length,
      people: teamMembers.filter((m) => m.is_active).map((m) => { const a = logs.get(m.id); return { id: m.id as string, name: (m.full_name ?? m.email) as string, status: (a?.status ?? null) as string | null, in: (a?.check_in_time ?? null) as string | null, out: (a?.check_out_time ?? null) as string | null }; }),
      teamTotal: teamMembers.filter((m) => m.is_active).length,
    },
  };
}
