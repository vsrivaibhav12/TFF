import { DataList } from '@/components/list/DataList';
import { reportYear } from '@/lib/services/report-year';
import { todayIST } from '@/lib/utils';
import { fetchAll } from '@/lib/supabase/fetch-all';
import { requireCapabilityOrRedirect } from '@/lib/auth/require-capability';
import { createClient } from '@/lib/supabase/server';
import { requireRole } from '@/lib/auth/require-role';
import EmptyState from '@/components/sophistication/empty-state';

import ClientServicesReportClient from '@/app/admin/reports/client-services/client-services-report-client';
import BackButton from '@/components/sophistication/back-button';


export default async function ClientServicesReportPage({ searchParams: searchParamsPromise }: { searchParams: Promise<{ client_id?: string; group_id?: string; fy?: string }> }, rolePrefix: string) {
  const searchParams = await searchParamsPromise;
  const me = await requireRole(['admin', 'team']);
  await requireCapabilityOrRedirect(me, 'view_workdone_reports');
  const sb = createClient();

  const fy = reportYear(searchParams.fy, todayIST());
  const fyStart = `${fy}-04-01`;
  const fyEnd = `${fy + 1}-03-31`;

  // Base query for client-sub-services with joins
  let q = sb
    .from('client_sub_services')
    .select(`
      id,
      client_id,
      sub_service_id,
      fee_amount,
      is_active,
      clients!client_sub_services_client_id_fkey(id, business_name, group_id, client_groups!clients_group_id_fkey(name)),
      sub_services!client_sub_services_sub_service_id_fkey(name, code, services!sub_services_service_id_fkey(name))
    `)
    .eq('is_active', true);

  if (searchParams.client_id) {
    q = q.eq('client_id', searchParams.client_id);
  }

  const cssRows = await fetchAll<any>(() => q.order('client_id'));

  // Fetch tasks for the FY to compute billed/pending amounts and completed counts
  const taskRows = await fetchAll<any>(() =>
    sb
      .from('tasks')
      .select('sub_service_id, client_id, status, bill_amount, billed, completed_date')
      .eq('is_deleted', false)
      .gte('completed_date', fyStart)
      .lte('completed_date', fyEnd),
  );

  // Fetch all clients and groups for filter dropdown
  const [allClients, { data: allGroups }] = await Promise.all([
    fetchAll<{ id: string; business_name: string }>(() =>
      sb.from('clients').select('id, business_name').eq('is_deleted', false).order('business_name').order('id'),
    ),
    sb.from('client_groups').select('id, name').order('name'),
  ]);

  // Build report rows
  const rows = (cssRows ?? []).map((row: any) => {
    const clientTasks = (taskRows ?? []).filter(
      (t: any) => t.client_id === row.client_id && t.sub_service_id === row.sub_service_id
    );
    const completed = clientTasks.filter((t: any) => t.status === 'completed').length;
    const billedAmt = clientTasks
      .filter((t: any) => t.billed && t.bill_amount)
      .reduce((sum: number, t: any) => sum + (t.bill_amount || 0), 0);
    const pendingAmt = clientTasks
      .filter((t: any) => !t.billed && t.bill_amount)
      .reduce((sum: number, t: any) => sum + (t.bill_amount || 0), 0);

    return {
      id: row.id as string,
      client_id: row.client_id,
      client_name: row.clients?.business_name ?? '—',
      group_name: row.clients?.client_groups?.name ?? '—',
      group_id: row.clients?.group_id,
      service_name: row.sub_services?.services?.name ?? '—',
      sub_service_name: row.sub_services?.name ?? '—',
      sub_service_code: row.sub_services?.code ?? '—',
      fee_amount: row.fee_amount,
      tasks_completed: completed,
      amount_billed: billedAmt,
      amount_pending: pendingAmt,
    };
  });

  // Apply group filter in memory since group is on clients table
  const filteredRows = searchParams.group_id
    ? rows.filter((r) => r.group_id === searchParams.group_id)
    : rows;

  const totalFee = filteredRows.reduce((s, r) => s + (r.fee_amount || 0), 0);
  const totalBilled = filteredRows.reduce((s, r) => s + r.amount_billed, 0);
  const totalPending = filteredRows.reduce((s, r) => s + r.amount_pending, 0);

  return (
    <div className="tff-stack-lg">
      <BackButton href={`${rolePrefix}/reports`} />
      <div className="tff-page-header">
        <div>
          <h1 className="tff-page-title">Client services report</h1>
          <p className="tff-page-subtitle">Services provided, fees, and billing status by client for FY {fy}-{fy + 1}.</p>
        </div>
      </div>

      <ClientServicesReportClient
        fy={fy}
        clients={allClients ?? []}
        groups={allGroups ?? []}
        selectedClient={searchParams.client_id}
        selectedGroup={searchParams.group_id}
      />

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="tff-card p-5">
          <div className="tff-kpi-value">₹{totalFee.toLocaleString('en-IN')}</div>
          <div className="tff-kpi-label mt-1">Total fees</div>
        </div>
        <div className="tff-card p-5">
          <div className="tff-kpi-value text-teal-600">₹{totalBilled.toLocaleString('en-IN')}</div>
          <div className="tff-kpi-label mt-1">Billed</div>
        </div>
        <div className="tff-card p-5">
          <div className="tff-kpi-value text-amber-600">₹{totalPending.toLocaleString('en-IN')}</div>
          <div className="tff-kpi-label mt-1">Pending billing</div>
        </div>
      </div>

      {filteredRows.length === 0 ? (
        <EmptyState
          title="No data"
          body="No active client services match the selected filters."
          variant="chart"
        />
      ) : (
        <DataList id="report-client-services" label="Client services" noun={{ one: 'service', many: 'services' }} fileName={`client-services-${fy}`}
          columns={[
            { id: 'client', label: 'Client', kind: 'text', width: 210, fixed: true, grow: true },
            { id: 'group', label: 'Group', kind: 'text', width: 150 },
            { id: 'service', label: 'Service', kind: 'text', width: 140 },
            { id: 'sub', label: 'Sub-service', kind: 'text', width: 170, grow: true },
            { id: 'done', label: 'Tasks done', kind: 'amount', width: 105, total: true },
            { id: 'fee', label: 'Fee', kind: 'amount', width: 120, money: true, total: true },
            { id: 'billed', label: 'Billed', kind: 'amount', width: 120, money: true, total: true },
            { id: 'pending', label: 'Pending', kind: 'amount', width: 120, money: true, total: true },
          ]}
          rows={filteredRows.map((r) => ({
            id: r.id,
            values: { client: r.client_name, group: r.group_name === '—' ? null : r.group_name, service: r.service_name, sub: r.sub_service_name, done: r.tasks_completed, fee: r.fee_amount || null, billed: r.amount_billed || null, pending: r.amount_pending || null },
          }))} />
      )}
    </div>
  );
}
