import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { requireRole } from '@/lib/auth/require-role';
import { requireCapabilityOrRedirect } from '@/lib/auth/require-capability';
import { PageHeader } from '@/components/ui/page-header';
import EmptyState from '@/components/sophistication/empty-state';
import ExportButton from '@/components/sophistication/export-button';
import { DataList } from '@/components/list/DataList';
import { DockLink } from '@/components/shell/dock-link';
import { formatPeriodColumns } from '@/lib/periods';
import { reviewTaskPeriod } from '@/lib/services/period-review';
import { listTasksForPeriodReview } from '@/lib/repositories/period-review';

export const dynamic = 'force-dynamic';

const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v);

export default async function PeriodReviewPage() {
  const me = await requireRole('admin');
  await requireCapabilityOrRedirect(me, 'services.manage');

  const rows = await listTasksForPeriodReview();
  const flagged = rows
    .map((r) => {
      const sub = one(r.sub_services);
      const review = sub ? reviewTaskPeriod(r, sub) : { status: 'ok' as const };
      return { r, sub, client: one(r.clients), review };
    })
    .filter((x) => x.review.status !== 'ok');
  const mismatches = flagged.filter((x) => x.review.status === 'mismatch');
  const confirms = flagged.filter((x) => x.review.status === 'confirm');

  const exportRows = flagged.map((x) => ({
    Task: x.r.task_number ?? x.r.id,
    Client: x.client?.business_name ?? '',
    Service: x.sub?.name ?? '',
    Status: x.r.status,
    'Stored period': formatPeriodColumns(x.r) || 'None',
    Issue: x.review.reason ?? '',
    'Suggested period': x.review.suggestedKey ?? '',
  }));

  const table = (key: string, items: typeof flagged, title: string, hint: string) => (
    <section className="space-y-2">
      <div>
        <h2 className="text-base font-semibold text-slate-900">{title} <span className="text-slate-500 font-normal tabular-nums">({items.length})</span></h2>
        <p className="text-sm text-slate-500">{hint}</p>
      </div>
      {items.length === 0 ? (
        <p className="text-sm text-slate-500">None.</p>
      ) : (
        <DataList id={`period-review-${key}`} label={title} noun={{ one: 'task', many: 'tasks' }} tall search="Search tasks" actionsWidth={90}
          columns={[
            { id: 'task', label: 'Task', kind: 'reference', width: 100, fixed: true },
            { id: 'client', label: 'Client', kind: 'text', width: 190, grow: true },
            { id: 'service', label: 'Service', kind: 'text', width: 150 },
            { id: 'stored', label: 'Stored period', kind: 'text', width: 120 },
            { id: 'issue', label: 'Issue', kind: 'text', width: 230, grow: true },
            { id: 'suggested', label: 'Suggested', kind: 'text', width: 110 },
          ]}
          rows={items.map((x) => ({
            id: x.r.id,
            values: { task: x.r.task_number ?? null, client: x.client?.business_name ?? null, service: x.sub?.name ?? null, stored: formatPeriodColumns(x.r) || 'None', issue: x.review.reason ?? null, suggested: x.review.suggestedKey ?? null },
            cells: { issue: <span className="block whitespace-normal text-slate-600">{x.review.reason}</span> },
            actions: <DockLink item={{ type: 'task', id: x.r.id, mode: 'edit' }} href={`/admin/tasks/${x.r.id}`} className="text-xs font-medium text-teal-700 hover:underline">Edit period</DockLink>,
          }))} />
      )}
    </section>
  );

  return (
    <div className="space-y-6 max-w-6xl">
      <Link href="/admin/settings" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900">
        <ChevronLeft className="h-4 w-4" /> Settings
      </Link>
      <PageHeader
        title="Period review"
        subtitle="Tasks whose stored period does not fit what their service expects. Nothing is changed automatically."
        actions={<ExportButton data={exportRows} filename="period-review" sheetName="Period review" format="csv" disabled={exportRows.length === 0} />}
      />
      {flagged.length === 0 ? (
        <EmptyState title="Every period fits its service" body="No task needs a correction." variant="generic" />
      ) : (
        <>
          {table('mismatch', mismatches, 'Does not fit', 'The period is missing, of the wrong kind, or present on a service that has none. Open the task and choose the right period.')}
          {table('confirm', confirms, 'Needs confirmation', 'Quarterly and yearly tasks saved before financial-year periods. The suggested period assumes the stored year is the financial-year start; confirm or correct it.')}
        </>
      )}
    </div>
  );
}
