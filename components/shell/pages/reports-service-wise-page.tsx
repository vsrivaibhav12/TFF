import { DataList } from '@/components/list/DataList';
import { reportYear } from '@/lib/services/report-year';
import { todayIST } from '@/lib/utils';
import { fetchAll } from '@/lib/supabase/fetch-all';
import { requireCapabilityOrRedirect } from '@/lib/auth/require-capability';
import { createClient } from '@/lib/supabase/server';
import { requireRole } from '@/lib/auth/require-role';
import EmptyState from '@/components/sophistication/empty-state';

import BackButton from '@/components/sophistication/back-button';


export default async function ServiceWiseReportPage({ searchParams: searchParamsPromise }: { searchParams: Promise<{ fy?: string }> }, rolePrefix: string) {
  const searchParams = await searchParamsPromise;
  const me = await requireRole(['admin', 'team']);
  await requireCapabilityOrRedirect(me, 'view_workdone_reports');
  const sb = createClient();

  const fy = reportYear(searchParams.fy, todayIST());
  const fyStart = `${fy}-04-01`;
  const fyEnd = `${fy + 1}-03-31`;

  const cssRows = await fetchAll<any>(() =>
    sb
      .from('client_sub_services')
      .select('sub_service_id, fee_amount, is_active, sub_services!client_sub_services_sub_service_id_fkey(name, code, services!sub_services_service_id_fkey(name))')
      .eq('is_active', true),
  );

  const taskRows = await fetchAll<any>(() =>
    sb
      .from('tasks')
      .select('sub_service_id, status, bill_amount, billed, completed_date')
      .eq('is_deleted', false)
      .gte('completed_date', fyStart)
      .lte('completed_date', fyEnd),
  );

  // Aggregate by service -> sub-service
  const byService: Record<string, {
    serviceName: string;
    subServices: Record<string, {
      name: string;
      code: string;
      clientCount: number;
      totalTasks: number;
      completedTasks: number;
      totalFee: number;
      totalBilled: number;
      totalPending: number;
    }>;
  }> = {};

  for (const row of cssRows ?? []) {
    const svcName = (row.sub_services as any)?.services?.name ?? 'Uncategorized';
    const ssName = (row.sub_services as any)?.name ?? '—';
    const ssCode = (row.sub_services as any)?.code ?? '—';
    const ssId = row.sub_service_id;

    if (!byService[svcName]) byService[svcName] = { serviceName: svcName, subServices: {} };
    if (!byService[svcName].subServices[ssId]) {
      byService[svcName].subServices[ssId] = {
        name: ssName, code: ssCode, clientCount: 0, totalTasks: 0, completedTasks: 0,
        totalFee: 0, totalBilled: 0, totalPending: 0,
      };
    }
    byService[svcName].subServices[ssId].clientCount++;
    byService[svcName].subServices[ssId].totalFee += row.fee_amount || 0;
  }

  for (const t of taskRows ?? []) {
    const ssId = t.sub_service_id;
    for (const svc of Object.values(byService)) {
      if (svc.subServices[ssId]) {
        svc.subServices[ssId].totalTasks++;
        if (t.status === 'completed') svc.subServices[ssId].completedTasks++;
        if (t.billed && t.bill_amount) svc.subServices[ssId].totalBilled += t.bill_amount;
        if (!t.billed && t.bill_amount) svc.subServices[ssId].totalPending += t.bill_amount;
      }
    }
  }

  const grandTotalFee = Object.values(byService).reduce((s, svc) => s + Object.values(svc.subServices).reduce((ss, ssRow) => ss + ssRow.totalFee, 0), 0);
  const grandTotalBilled = Object.values(byService).reduce((s, svc) => s + Object.values(svc.subServices).reduce((ss, ssRow) => ss + ssRow.totalBilled, 0), 0);
  const grandTotalPending = Object.values(byService).reduce((s, svc) => s + Object.values(svc.subServices).reduce((ss, ssRow) => ss + ssRow.totalPending, 0), 0);

  return (
    <div className="tff-stack-lg">
      <BackButton href={`${rolePrefix}/reports`} />
      <div className="tff-page-header">
        <div>
          <h1 className="tff-page-title">Service-wise report</h1>
          <p className="tff-page-subtitle">Aggregated view by service and sub-service for FY {fy}-{fy + 1}.</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="tff-card p-5"><div className="tff-kpi-value">₹{grandTotalFee.toLocaleString('en-IN')}</div><div className="tff-kpi-label mt-1">Total fees</div></div>
        <div className="tff-card p-5"><div className="tff-kpi-value text-teal-600">₹{grandTotalBilled.toLocaleString('en-IN')}</div><div className="tff-kpi-label mt-1">Billed</div></div>
        <div className="tff-card p-5"><div className="tff-kpi-value text-amber-600">₹{grandTotalPending.toLocaleString('en-IN')}</div><div className="tff-kpi-label mt-1">Pending</div></div>
      </div>

      {Object.keys(byService).length === 0 ? (
        <EmptyState title="No data" body="No active client services found." variant="chart" />
      ) : (
        <DataList id="report-service-wise" label="Services" noun={{ one: 'sub-service', many: 'sub-services' }} fileName={`service-wise-${fy}`} start={{ groupBy: 'service' }}
          columns={[
            { id: 'sub', label: 'Sub-service', kind: 'text', width: 240, fixed: true, grow: true },
            { id: 'service', label: 'Service', kind: 'text', width: 160, off: true },
            { id: 'code', label: 'Code', kind: 'text', width: 110 },
            { id: 'clients', label: 'Clients', kind: 'amount', width: 95, total: true },
            { id: 'done', label: 'Tasks done', kind: 'amount', width: 105, total: true },
            { id: 'fee', label: 'Fee', kind: 'amount', width: 120, money: true, total: true },
            { id: 'billed', label: 'Billed', kind: 'amount', width: 120, money: true, total: true },
            { id: 'pending', label: 'Pending', kind: 'amount', width: 120, money: true, total: true },
          ]}
          rows={Object.values(byService).flatMap((svc) => Object.entries(svc.subServices).map(([id, ss]) => ({
            id: `${svc.serviceName}:${id}`,
            values: { sub: ss.name, service: svc.serviceName, code: ss.code, clients: ss.clientCount, done: ss.completedTasks, fee: ss.totalFee || null, billed: ss.totalBilled || null, pending: ss.totalPending || null },
          })))} />
      )}
    </div>
  );
}
