import { DataList } from '@/components/list/DataList';
import { TASK_STATUSES } from '@/lib/services/task-list';
import { fetchAll } from '@/lib/supabase/fetch-all';
import { requireCapabilityOrRedirect } from '@/lib/auth/require-capability';
import { createClient } from '@/lib/supabase/server';
import { requireRole } from '@/lib/auth/require-role';
import { Badge } from '@/components/ui/badge';
import EmptyState from '@/components/sophistication/empty-state';

import BackButton from '@/components/sophistication/back-button';

interface BillingTask {
  id: string;
  task_number?: string | null;
  title: string;
  status: string;
  bill_amount?: number | null;
  bill_reference?: string | null;
  completed_date?: string | null;
  client_id?: string | null;
  clients?: { business_name?: string | null } | null;
  sub_services?: { name?: string | null; services?: { name?: string | null } | null } | null;
}


export default async function PendingBillingReportPage(_props: unknown, rolePrefix: string) {
  const me = await requireRole(['admin', 'team']);
  await requireCapabilityOrRedirect(me, 'view_workdone_reports');
  const sb = createClient();

  const typedTasks = await fetchAll<BillingTask>(() => sb
    .from('tasks')
    .select('id, task_number, title, status, bill_amount, bill_reference, completed_date, client_id, clients!tasks_client_id_fkey(business_name), sub_services!tasks_sub_service_id_fkey(name, services!sub_services_service_id_fkey(name))')
    .eq('is_billable', true)
    .eq('billed', false)
    .eq('is_deleted', false)
    .order('completed_date', { ascending: false, nullsFirst: false }));
  const totalPending = typedTasks.reduce((sum: number, t) => sum + (t.bill_amount || 0), 0);

  // Group by client for summary
  const byClient: Record<string, { name: string; count: number; amount: number }> = {};
  for (const t of typedTasks) {
    const clientName = t.clients?.business_name ?? '—';
    if (!byClient[clientName]) byClient[clientName] = { name: clientName, count: 0, amount: 0 };
    byClient[clientName].count++;
    byClient[clientName].amount += t.bill_amount || 0;
  }

  return (
    <div className="tff-stack-lg">
      <BackButton href={`${rolePrefix}/reports`} />
      <div className="tff-page-header">
        <div>
          <h1 className="tff-page-title">Pending billing report</h1>
          <p className="tff-page-subtitle">Billable tasks where invoice has not yet been raised externally.</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="tff-card p-5">
          <div className="tff-kpi-value text-amber-600">{typedTasks.length}</div>
          <div className="tff-kpi-label mt-1">Tasks pending billing</div>
        </div>
        <div className="tff-card p-5">
          <div className="tff-kpi-value">₹{totalPending.toLocaleString('en-IN')}</div>
          <div className="tff-kpi-label mt-1">Total pending amount</div>
        </div>
        <div className="tff-card p-5">
          <div className="tff-kpi-value">{Object.keys(byClient).length}</div>
          <div className="tff-kpi-label mt-1">Clients with pending bills</div>
        </div>
      </div>

      {typedTasks.length === 0 ? (
        <EmptyState
          title="Nothing pending"
          body="All billable tasks have been marked as billed. Great work."
          variant="all-clear"
        />
      ) : (
        <DataList id="report-pending-billing" label="Pending billing" noun={{ one: 'task', many: 'tasks' }} fileName="pending-billing" start={{ sort: { columnId: 'completed', dir: 'desc' } }}
          columns={[
            { id: 'task', label: 'Task', kind: 'text', width: 180, fixed: true, grow: true },
            { id: 'number', label: 'Number', kind: 'reference', width: 85 },
            { id: 'client', label: 'Client', kind: 'text', width: 140, grow: true },
            { id: 'service', label: 'Service', kind: 'text', width: 105 },
            { id: 'sub', label: 'Sub-service', kind: 'text', width: 110 },
            { id: 'amount', label: 'Amount', kind: 'amount', width: 95, money: true, total: true },
            { id: 'completed', label: 'Completed', kind: 'date', width: 100 },
            { id: 'status', label: 'Status', kind: 'choice', width: 125, options: TASK_STATUSES },
          ]}
          rows={typedTasks.map((t) => ({
            id: t.id, href: `${rolePrefix}/tasks/${t.id}`,
            values: { task: t.title, number: t.task_number ?? null, client: t.clients?.business_name ?? null, service: t.sub_services?.services?.name ?? null, sub: t.sub_services?.name ?? null, amount: t.bill_amount || null, completed: t.completed_date?.slice(0, 10) ?? null, status: t.status },
            cells: { status: <Badge variant={t.status === 'completed' ? 'success' : 'warning'}>{TASK_STATUSES.find((s) => s.value === t.status)?.label ?? t.status}</Badge> },
          }))} />
      )}
    </div>
  );
}
