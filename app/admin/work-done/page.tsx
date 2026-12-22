import { todayIST } from '@/lib/utils';
import { redirect } from 'next/navigation';
import { getTodayAttendance } from '@/lib/repositories/attendance';
import { nextStart } from '@/lib/services/work-done-days';
import { requireRole } from '@/lib/auth/require-role';
import { hasCapability } from '@/lib/auth/require-capability';
import { listWorkDone, listWorkDoneForUser } from '@/lib/repositories/work-done';
import { listAccessibleClients, listTeamUsers } from '@/lib/repositories/clients';
import { listTasks } from '@/lib/repositories/tasks';
import { PageHeader } from '@/components/ui/page-header';
import { FullExport } from '@/components/reports/full-export';
import WorkDoneForm from '@/app/team/work-done/work-done-form';
import WorkDoneFilters from '@/components/operations/work-done-filters';
import WorkDoneRanges from '@/components/operations/work-done-ranges';
import WorkDoneTable from '@/components/operations/work-done-table';

export const dynamic = 'force-dynamic';

export default async function AdminWorkDonePage({ searchParams: searchParamsPromise }: { searchParams?: Promise<{ from?: string; to?: string; q?: string; client?: string; task?: string; user?: string; log?: string }> }) {
  const searchParams = await searchParamsPromise;
  const me = await requireRole('admin');
  const canManageWorkDone = await hasCapability(me, 'workdone.manage');

  const today = todayIST();
  // Opens on today; every other view is a filter in the address.
  if (!(searchParams?.from || searchParams?.to || searchParams?.q || searchParams?.client || searchParams?.task || searchParams?.user)) redirect(`/admin/work-done?from=${today}&to=${today}${searchParams?.log === '1' ? '&log=1' : ''}`);

  const listOpts: Parameters<typeof listWorkDone>[0] = {};
  if (searchParams?.from) listOpts.startDate = searchParams.from;
  if (searchParams?.to) listOpts.endDate = searchParams.to;
  if (searchParams?.q) listOpts.search = searchParams.q;
  if (searchParams?.client) listOpts.clientId = searchParams.client;
  if (searchParams?.task) listOpts.taskId = searchParams.task;
  if (searchParams?.user) listOpts.userId = searchParams.user;

  const [logs, clients, tasks, staff, mine, attendance] = await Promise.all([
    listWorkDone(listOpts),
    listAccessibleClients(),
    listTasks({ status: ['pending', 'in_progress'] }),
    listTeamUsers(),
    listWorkDoneForUser(me.id, today, today),
    getTodayAttendance(me.id),
  ]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Work done"
        subtitle="Track daily output and time spent on client tasks across the firm."
        actions={<FullExport source={{ kind: 'work-done', filters: { from: searchParams?.from, to: searchParams?.to, q: searchParams?.q, client: searchParams?.client, task: searchParams?.task, user: searchParams?.user } }} label="work done entries" filename="work-done" />}
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[280px_minmax(0,1fr)]">
        <div className="space-y-6">
          <WorkDoneForm clients={clients} tasks={tasks} start={nextStart(mine, attendance?.check_in_time ?? null)} />
        </div>

        <div className="min-w-0 space-y-4">
          <WorkDoneRanges basePath="/admin/work-done" params={searchParams ?? {}} />
          <WorkDoneFilters clients={clients} tasks={tasks} showStaffFilter staff={staff} />
          <WorkDoneTable
            logs={logs}
            clients={clients}
            tasks={tasks}
            canViewAll
            canManage={canManageWorkDone}
            currentUserId={me.id}
            userRole="admin"
          />
        </div>
      </div>
    </div>
  );
}
