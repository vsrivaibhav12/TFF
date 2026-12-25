import { DataList } from '@/components/list/DataList';
import { reportYear } from '@/lib/services/report-year';
import { todayIST } from '@/lib/utils';
import { fetchAll } from '@/lib/supabase/fetch-all';
import { requireCapabilityOrRedirect } from '@/lib/auth/require-capability';
import { createClient } from '@/lib/supabase/server';
import { requireRole } from '@/lib/auth/require-role';
import EmptyState from '@/components/sophistication/empty-state';

import BackButton from '@/components/sophistication/back-button';


export default async function GroupWiseReportPage({ searchParams: searchParamsPromise }: { searchParams: Promise<{ fy?: string }> }, rolePrefix: string) {
  const searchParams = await searchParamsPromise;
  const me = await requireRole(['admin', 'team']);
  await requireCapabilityOrRedirect(me, 'view_workdone_reports');
  const sb = createClient();

  const fy = reportYear(searchParams.fy, todayIST());
  const fyStart = `${fy}-04-01`;
  const fyEnd = `${fy + 1}-03-31`;

  const clients = await fetchAll<any>(() =>
    sb
      .from('clients')
      .select('id, business_name, group_id, client_groups!clients_group_id_fkey(name)')
      .eq('is_deleted', false),
  );

  const cssRows = await fetchAll<any>(() =>
    sb.from('client_sub_services').select('client_id, fee_amount, is_active').eq('is_active', true),
  );

  const taskRows = await fetchAll<any>(() =>
    sb
      .from('tasks')
      .select('client_id, status, bill_amount, billed, completed_date')
      .eq('is_deleted', false)
      .gte('completed_date', fyStart)
      .lte('completed_date', fyEnd),
  );

  // Aggregate by group
  const byGroup: Record<string, {
    name: string;
    clientCount: number;
    serviceCount: number;
    totalFee: number;
    tasksCompleted: number;
    totalBilled: number;
    totalPending: number;
  }> = {};

  for (const c of clients ?? []) {
    const gId = c.group_id ?? '_ungrouped';
    const gName = (c.client_groups as any)?.name ?? 'Ungrouped';
    if (!byGroup[gId]) {
      byGroup[gId] = { name: gName, clientCount: 0, serviceCount: 0, totalFee: 0, tasksCompleted: 0, totalBilled: 0, totalPending: 0 };
    }
    byGroup[gId].clientCount++;
  }

  for (const row of cssRows ?? []) {
    const client = (clients ?? []).find((c: any) => c.id === row.client_id);
    if (!client) continue;
    const gId = client.group_id ?? '_ungrouped';
    if (!byGroup[gId]) continue;
    byGroup[gId].serviceCount++;
    byGroup[gId].totalFee += row.fee_amount || 0;
  }

  for (const t of taskRows ?? []) {
    const client = (clients ?? []).find((c: any) => c.id === t.client_id);
    if (!client) continue;
    const gId = client.group_id ?? '_ungrouped';
    if (!byGroup[gId]) continue;
    if (t.status === 'completed') byGroup[gId].tasksCompleted++;
    if (t.billed && t.bill_amount) byGroup[gId].totalBilled += t.bill_amount;
    if (!t.billed && t.bill_amount) byGroup[gId].totalPending += t.bill_amount;
  }

  const grandTotalFee = Object.values(byGroup).reduce((s, g) => s + g.totalFee, 0);
  const grandTotalBilled = Object.values(byGroup).reduce((s, g) => s + g.totalBilled, 0);
  const grandTotalPending = Object.values(byGroup).reduce((s, g) => s + g.totalPending, 0);

  return (
    <div className="tff-stack-lg">
      <BackButton href={`${rolePrefix}/reports`} />
      <div className="tff-page-header">
        <div>
          <h1 className="tff-page-title">Group-wise report</h1>
          <p className="tff-page-subtitle">Aggregated view by client group for FY {fy}-{fy + 1}.</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="tff-card p-5"><div className="tff-kpi-value">₹{grandTotalFee.toLocaleString('en-IN')}</div><div className="tff-kpi-label mt-1">Total fees</div></div>
        <div className="tff-card p-5"><div className="tff-kpi-value text-teal-600">₹{grandTotalBilled.toLocaleString('en-IN')}</div><div className="tff-kpi-label mt-1">Billed</div></div>
        <div className="tff-card p-5"><div className="tff-kpi-value text-amber-600">₹{grandTotalPending.toLocaleString('en-IN')}</div><div className="tff-kpi-label mt-1">Pending</div></div>
      </div>

      {Object.keys(byGroup).length === 0 ? (
        <EmptyState title="No data" body="No client groups found." variant="chart" />
      ) : (
        <DataList id="report-group-wise" label="Groups" noun={{ one: 'group', many: 'groups' }} fileName={`group-wise-${fy}`}
          columns={[
            { id: 'group', label: 'Group', kind: 'text', width: 240, fixed: true, grow: true },
            { id: 'clients', label: 'Clients', kind: 'amount', width: 95, total: true },
            { id: 'services', label: 'Services', kind: 'amount', width: 95, total: true },
            { id: 'done', label: 'Tasks done', kind: 'amount', width: 105, total: true },
            { id: 'fee', label: 'Fee', kind: 'amount', width: 120, money: true, total: true },
            { id: 'billed', label: 'Billed', kind: 'amount', width: 120, money: true, total: true },
            { id: 'pending', label: 'Pending', kind: 'amount', width: 120, money: true, total: true },
          ]}
          rows={Object.entries(byGroup).map(([id, g]) => ({
            id, values: { group: g.name, clients: g.clientCount, services: g.serviceCount, done: g.tasksCompleted, fee: g.totalFee || null, billed: g.totalBilled || null, pending: g.totalPending || null },
          }))} />
      )}
    </div>
  );
}
