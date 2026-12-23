import { listRecentTasks, listAttentionTasks, getPendingApprovals } from '@/lib/repositories/dashboard';
import { enrichTasksWithProgress } from '@/lib/repositories/tasks';
import { listAttendanceForDate } from '@/lib/repositories/attendance';
import { listTeamUsers } from '@/lib/repositories/clients';
import { todayIST } from '@/lib/utils';

/** The lists and counts on the admin home. Load only what the page shows: every query here delays it. */
export async function getAdminDashboardData() {
  const todayIso = todayIST();

  const [recentTasks, attentionTasks, pendingApprovals, attendanceToday, teamMembers] = await Promise.all([
    listRecentTasks(5).then(enrichTasksWithProgress),
    listAttentionTasks(todayIso, 4),
    getPendingApprovals(),
    listAttendanceForDate(todayIso),
    listTeamUsers(),
  ]);

  return {
    recentTasks,
    attentionTasks,
    pendingApprovals,
    attendanceToday: {
      presentCount: attendanceToday.filter((a) => a.status === 'present').length,
      onLeaveCount: attendanceToday.filter((a) => a.status === 'leave').length,
      teamTotal: teamMembers.filter((m) => m.is_active).length,
    },
  };
}
