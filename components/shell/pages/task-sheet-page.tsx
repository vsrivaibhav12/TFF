import { requireRole } from '@/lib/auth/require-role';
import { hasCapabilities } from '@/lib/auth/capabilities-cache';
import { requireCapabilityOrRedirect } from '@/lib/auth/require-capability';
import { listTeamUsers } from '@/lib/repositories/clients';
import { listSheetViews, readClock } from '@/lib/repositories/sheet-views';
import { listSheetTasks, MOST_TASKS } from '@/lib/repositories/task-sheet';
import { listTaskValues, listTrackerColumns } from '@/lib/repositories/trackers';
import { normalizeLayout } from '@/lib/services/sheet/layout';
import { buildTaskRows, TASK_LAYOUT } from '@/lib/services/task-sheet';
import { dayIST, todayIST } from '@/lib/utils';
import { ListOrSheet } from '@/components/list/ListOrSheet';
import { PageHeader } from '@/components/ui/page-header';
import { OnComputer } from '@/components/sheet/OnComputer';
import { TaskSheetLoader } from '@/components/tasks/sheet/TaskSheetLoader';

const YEAR = 365 * 86_400_000;

/** The tasks sheet: the tasks a person may see, worked on as in a spreadsheet. The same people see the same tasks as in the list. */
export default async function TaskSheetPage({ rolePrefix, searchParams }: { rolePrefix: string; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { show } = await searchParams;
  const me = rolePrefix === '/admin' ? await requireRole('admin') : await requireRole(['admin', 'team']);
  if (rolePrefix === '/admin') await requireCapabilityOrRedirect(me, 'tasks.view');
  const caps = await hasCapabilities(me, ['tasks.view', 'tasks.edit', 'tasks.complete', 'tasks.assign']);
  const isAdmin = me.role === 'admin';
  const may = (c: 'tasks.view' | 'tasks.edit' | 'tasks.complete' | 'tasks.assign') => isAdmin || caps.has(c);
  const canSeeAll = may('tasks.view');
  const showing = show === 'finished' ? 'finished' : show === 'mine' || !canSeeAll ? 'mine' : 'open';
  const readAt = readClock();
  const [{ tasks, values, more }, team, columns, views] = await Promise.all([
    listSheetTasks({
      statuses: showing === 'finished' ? ['completed'] : ['pending', 'in_progress'], finishedSince: showing === 'finished' ? dayIST(new Date(readAt - YEAR)) : undefined,
      person: showing === 'mine' || !canSeeAll ? me.id : undefined,
    }).then(async (r) => ({ ...r, values: await listTaskValues(r.tasks.map((t) => t.id)) })),
    listTeamUsers(), listTrackerColumns(), listSheetViews('task_sheet'),
  ]);
  const names = new Map(team.map((u) => [u.id as string, (u.full_name || u.email) as string]));
  const custom = (columns ?? []).filter((c) => c.scope === 'job');
  const base = `${rolePrefix}/tasks/sheet`;
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <PageHeader title="Tasks" subtitle={more ? `Showing the first ${MOST_TASKS.toLocaleString('en-IN')} tasks. Use the tasks list to find the others.` : 'Every task on one line, to type and paste in.'} />
        <ListOrSheet base={`${rolePrefix}/tasks`} now="sheet" />
      </div>
      <OnComputer href={`${rolePrefix}/tasks`} label="Open the tasks list instead">
        <TaskSheetLoader key={showing} rows={buildTaskRows(tasks, values, custom, names, isAdmin)} readAt={readAt} custom={custom} people={[...names].map(([value, label]) => ({ value, label }))}
          views={views.map((v) => ({ ...v, owner_name: names.get(v.owner_id) ?? null, layout: normalizeLayout(v.layout, TASK_LAYOUT) }))}
          can={{ edit: may('tasks.edit'), assign: may('tasks.assign'), complete: may('tasks.complete') }} meId={me.id} isAdmin={isAdmin} today={todayIST()} base={base} showing={showing} canSeeAll={canSeeAll} />
      </OnComputer>
    </div>
  );
}
