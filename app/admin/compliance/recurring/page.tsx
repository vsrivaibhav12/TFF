import Link from 'next/link';
import { CalendarClock, Info } from 'lucide-react';
import { requireRole } from '@/lib/auth/require-role';
import { createClient } from '@/lib/supabase/server';
import { listSchedulableSubServices } from '@/lib/repositories/deadlines';
import { countLinkedClients, listActiveStaffIds, listAutoCreateIds } from '@/lib/repositories/recurring-tasks';
import { planFiling } from '@/lib/services/recurring-tasks-service';
import type { RecurringPlan } from '@/lib/services/recurring-tasks';
import { AutoCreateSwitch } from '@/components/compliance/auto-create-switch';
import { DataList } from '@/components/list/DataList';
import { ComplianceTabs } from '@/components/compliance/compliance-tabs';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { Pill } from '@/components/ui/pill';
import { ServiceTile } from '@/components/ui/service-tile';
import EmptyState from '@/components/sophistication/empty-state';
import { formatDateIST, todayIST } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const tasksText = (n: number) => `${n.toLocaleString('en-IN')} ${n === 1 ? 'task' : 'tasks'}`;

function PlanLine({ plan, now }: { plan: RecurringPlan; now?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="font-medium text-slate-900">{now ? 'Next morning' : formatDateIST(plan.opensOn)}</span>
      <span className="text-slate-600">{tasksText(plan.create.length)} for {plan.periodLabel}</span>
      {plan.dueDate ? <span className="text-xs text-slate-500">due {formatDateIST(plan.dueDate)}</span> : <Pill tone="bad">No due date set</Pill>}
      {plan.noPerson.length > 0 && <span title={plan.noPerson.slice(0, 20).join(', ')}><Pill tone="warn" icon={false}>{plan.noPerson.length} with nobody to assign</Pill></span>}
    </div>
  );
}

export default async function RecurringTasksPage() {
  await requireRole('admin');
  const sb = createClient();
  const today = todayIST();
  const [subs, linked, on, staff] = await Promise.all([listSchedulableSubServices(sb), countLinkedClients(sb), listAutoCreateIds(sb), listActiveStaffIds(sb)]);
  const filings = subs.filter((s) => (linked.get(s.id) ?? 0) > 0).sort((a, b) => (linked.get(b.id) ?? 0) - (linked.get(a.id) ?? 0) || a.name.localeCompare(b.name));
  const plans = await Promise.all(filings.map(async (s) => ({
    now: (await planFiling(sb, s, today, staff.all, 'now')).filter((p) => !p.blocked && p.create.length > 0),
    next: (await planFiling(sb, s, today, staff.all, 'next')).filter((p) => p.create.length > 0 || p.noPerson.length > 0),
  })));

  const toCreate = (i: number) => [...plans[i].now, ...plans[i].next].reduce((n, p) => n + p.create.length, 0);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Compliance"
        subtitle="Switch a service on and its tasks are created the morning after each period ends, for the person who did them last time."
        showBreadcrumbs={false}
        actions={<Button size="sm" asChild><Link href="/admin/compliance/create-tasks"><CalendarClock className="h-4 w-4" /> Create tasks for a deadline</Link></Button>}
      />
      <ComplianceTabs active="recurring" />
      {on === null && <p className="tff-note tff-pill-warn"><Info className="h-4 w-4 shrink-0" /> The switches start working once the recurring tasks database update is applied. The figures below show what they would do.</p>}
      {filings.length === 0 ? (
        <EmptyState variant="chart" title="No services with a period yet" body="Give a service a period, such as monthly, and link clients to it. It then appears here." actionHref="/admin/services" actionLabel="Open services" />
      ) : (
        <DataList id="recurring" label="Recurring tasks" noun={{ one: 'service', many: 'services' }} tall start={{ density: 'comfortable' }} search="Search services"
          columns={[
            { id: 'service', label: 'Service', kind: 'text', width: 240, fixed: true, grow: true },
            { id: 'group', label: 'Part of', kind: 'text', width: 150, off: true },
            { id: 'clients', label: 'Clients', kind: 'amount', width: 90 },
            { id: 'creates', label: 'What it would create', kind: 'text', group: false, width: 470, grow: true },
            { id: 'auto', label: 'Automatic', kind: 'text', width: 120, group: true },
          ]}
          rows={filings.map((s, i) => ({
            id: s.id,
            values: { service: s.name, group: s.service_name, clients: linked.get(s.id) ?? 0, creates: tasksText(toCreate(i)), auto: on?.has(s.id) ? 'On' : 'Off' },
            sorts: { creates: toCreate(i) },
            cells: {
              service: <span className="flex min-w-0 items-center gap-2.5"><ServiceTile name={s.name} /><span className="min-w-0"><span className="block truncate text-[13px] font-medium text-slate-900">{s.name}</span>{s.service_name && <span className="block truncate text-xs text-slate-500">{s.service_name}</span>}</span></span>,
              creates: (
                <div className="space-y-1.5">
                  {plans[i].now.map((p) => <PlanLine key={p.periodKey} plan={p} now />)}
                  {plans[i].next.map((p) => <PlanLine key={p.periodKey} plan={p} />)}
                  {plans[i].now.length + plans[i].next.length === 0 && <span className="text-slate-500">Nothing: no client files this, or every task already exists</span>}
                </div>
              ),
              auto: <AutoCreateSwitch id={s.id} name={s.name} on={on?.has(s.id) ?? false} disabled={on === null} />,
            },
          }))} />
      )}
      <p className="text-xs text-slate-500">A client that already has, or had, a task for the period is left alone, so a task you delete does not come back. Clients with nobody to assign are reported to admins instead.</p>
    </div>
  );
}
