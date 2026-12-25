import { DataList } from '@/components/list/DataList';
import { FullText } from '@/components/list/FullText';
import ReviewTableClient from '@/app/team/approvals/review-table-client';
import { requireRole } from '@/lib/auth/require-role';
import { hasCapability } from '@/lib/auth/require-capability';
import { listLeaveRequests } from '@/lib/repositories/leave';
import LeaveForm from './leave-form';
import { Badge } from '@/components/ui/badge';

import EmptyState from '@/components/sophistication/empty-state';

export const dynamic = 'force-dynamic';

const WORD = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ');

export default async function LeavePage() {
  const me = await requireRole(['admin', 'team']);
  const canApproveLeave = await hasCapability(me, 'leave.approve');
  const [mine, pendingAll] = await Promise.all([
    listLeaveRequests({ userId: me.id }),
    canApproveLeave ? listLeaveRequests({ status: 'pending' }) : Promise.resolve([]),
  ]);

  return (
    <div className="space-y-10">
      <div className="flex items-start justify-between">
        <div><h1 className="tff-page-title">Leave</h1><p className="tff-page-subtitle">Request and track time-off.</p></div>
        <div className="flex items-center gap-2">
          <LeaveForm />
        </div>
      </div>

      {canApproveLeave && (
        <section className="space-y-3">
          <h2 className="text-base font-semibold">Pending approvals</h2>
          {pendingAll.length === 0 ? (
            <EmptyState
              title="No pending requests"
              body="All leave requests have been reviewed."
              variant="document"
            />
          ) : (
            <ReviewTableClient items={pendingAll} type="leave" />
          )}
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-base font-semibold">My requests</h2>
        {mine.length === 0 ? (
          <EmptyState
            title="No requests yet"
            body="Submit your first leave request using the button above."
            variant="document"
          />
        ) : (
          <DataList id="my-leave" label="My requests" noun={{ one: 'request', many: 'requests' }} fileName="my-leave" start={{ sort: { columnId: 'from', dir: 'desc' } }}
          columns={[
            { id: 'type', label: 'Type', kind: 'text', width: 110 },
            { id: 'from', label: 'From', kind: 'date', width: 110, fixed: true },
            { id: 'to', label: 'To', kind: 'date', width: 110 },
            { id: 'days', label: 'Days', kind: 'amount', width: 80, total: true },
            { id: 'status', label: 'Status', kind: 'text', width: 110 },
            { id: 'reason', label: 'Reason', kind: 'text', width: 240, grow: true },
            { id: 'remarks', label: 'Remarks', kind: 'text', width: 200, grow: true },
          ]}
          rows={mine.map((r: any) => ({
            id: r.id as string,
            values: { type: WORD(r.leave_type), from: r.from_date, to: r.to_date, days: r.half_day ? 0.5 : r.number_of_days, status: WORD(r.status), reason: r.reason ?? null, remarks: r.review_remarks ?? null },
            cells: { status: <Badge variant={r.status === 'approved' ? 'success' : r.status === 'rejected' ? 'destructive' : 'warning'}>{WORD(r.status)}</Badge>, reason: <FullText text={r.reason} />, remarks: <FullText text={r.review_remarks} /> },
          }))} />
        )}
      </section>
    </div>
  );
}
