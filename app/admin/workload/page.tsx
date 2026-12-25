import { DataList } from '@/components/list/DataList';
import Link from 'next/link';
import { requireRole } from '@/lib/auth/require-role';
import { listOpenTaskLoad } from '@/lib/repositories/tasks';
import { listTeamUsers } from '@/lib/repositories/clients';
import { PageHeader } from '@/components/ui/page-header';
import EmptyState from '@/components/sophistication/empty-state';
import { todayIST } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const DAY = 86_400_000;

type Bucket = 'overdue' | 'thisWeek' | 'nextWeek' | 'later' | 'noDate';

export default async function WorkloadPage() {
  await requireRole('admin');

  const [rows, team] = await Promise.all([listOpenTaskLoad(), listTeamUsers()]);

  const todayMs = Date.parse(`${todayIST()}T00:00:00Z`);
  const bucketOf = (due: string | null): Bucket => {
    if (!due) return 'noDate';
    const days = Math.round((Date.parse(`${due.slice(0, 10)}T00:00:00Z`) - todayMs) / DAY);
    if (days < 0) return 'overdue';
    if (days < 7) return 'thisWeek';
    if (days < 14) return 'nextWeek';
    return 'later';
  };

  type Row = { id: string | null; name: string; total: number; stuck: number } & Record<Bucket, number>;
  const blank = (id: string | null, name: string): Row => ({ id, name, total: 0, stuck: 0, overdue: 0, thisWeek: 0, nextWeek: 0, later: 0, noDate: 0 });

  const byUser = new Map<string, Row>();
  for (const m of team) byUser.set(m.id, blank(m.id, m.full_name || m.email));
  const unassigned = blank(null, 'Unassigned');

  for (const r of rows) {
    const target = r.assigned_to ? byUser.get(r.assigned_to) ?? unassigned : unassigned;
    target.total += 1;
    target[bucketOf(r.due_date)] += 1;
    if (r.is_stuck) target.stuck += 1;
  }

  const list = [...byUser.values(), unassigned].filter((r) => r.total > 0 || r.id).sort((a, b) => b.total - a.total);
  const max = Math.max(1, ...list.map((r) => r.total));
  const totalOpen = rows.length;

  return (
    <div className="space-y-4">
      <PageHeader title="Workload" subtitle={`${totalOpen} open task${totalOpen === 1 ? '' : 's'} across ${team.length} team member${team.length === 1 ? '' : 's'}, grouped by due date.`} />

      {list.length === 0 ? (
        <EmptyState title="No open tasks" body="There is no pending or in-progress work to balance." variant="tasks" />
      ) : (
        <DataList id="workload" label="Workload" noun={{ one: 'person', many: 'people' }} fileName="workload" start={{ sort: { columnId: 'open', dir: 'desc' }, density: 'comfortable' }}
          columns={[
            { id: 'name', label: 'Team member', kind: 'text', width: 180, fixed: true, grow: true, group: false },
            { id: 'open', label: 'Open tasks', kind: 'amount', width: 240, total: true },
            { id: 'overdue', label: 'Overdue', kind: 'amount', width: 95, total: true },
            { id: 'thisWeek', label: 'This week', kind: 'amount', width: 95, total: true },
            { id: 'nextWeek', label: 'Next week', kind: 'amount', width: 95, total: true },
            { id: 'later', label: 'Later', kind: 'amount', width: 90, total: true },
            { id: 'noDate', label: 'No date', kind: 'amount', width: 90, total: true },
            { id: 'stuck', label: 'Stuck', kind: 'amount', width: 90, total: true },
          ]}
          rows={list.map((r) => {
            const href = `/admin/tasks?assigned=${r.id ?? 'unassigned'}&status=pending,in_progress`;
            return {
              id: r.id ?? 'unassigned', href,
              values: { name: r.name, open: r.total, overdue: r.overdue, thisWeek: r.thisWeek, nextWeek: r.nextWeek, later: r.later, noDate: r.noDate, stuck: r.stuck },
              cells: {
                name: <Link href={href} className="block truncate font-medium text-slate-900 hover:text-teal-700">{r.name}</Link>,
                open: <span className="flex w-52 items-center gap-3"><span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full bg-teal-500" style={{ width: `${Math.round((r.total / max) * 100)}%` }} /></span><span className="w-8 text-right font-semibold text-slate-900">{r.total}</span></span>,
                ...(r.overdue > 0 ? { overdue: <span className="font-semibold text-red-600">{r.overdue}</span> } : {}),
                ...(r.stuck > 0 ? { stuck: <span className="font-semibold text-amber-600">{r.stuck}</span> } : {}),
              },
            };
          })} />
      )}
    </div>
  );
}
