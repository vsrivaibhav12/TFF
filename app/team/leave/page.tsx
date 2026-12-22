import { requireRole } from '@/lib/auth/require-role';
import { hasCapability } from '@/lib/auth/require-capability';
import { listLeaveRequests } from '@/lib/repositories/leave';
import LeaveForm from './leave-form';
import ReviewLeave from './review-leave';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatDateIST } from '@/lib/utils';

import EmptyState from '@/components/sophistication/empty-state';
import ExportButton from '@/components/sophistication/export-button';

export const dynamic = 'force-dynamic';

export default async function LeavePage() {
  const me = await requireRole(['admin', 'team']);
  const canApproveLeave = await hasCapability(me, 'leave.approve');
  const [mine, pendingAll] = await Promise.all([
    listLeaveRequests({ userId: me.id }),
    canApproveLeave ? listLeaveRequests({ status: 'pending' }) : Promise.resolve([]),
  ]);

  const exportData = mine.map((r: any) => ({
    leave_type: r.leave_type,
    from_date: r.from_date,
    to_date: r.to_date,
    number_of_days: r.half_day ? 0.5 : r.number_of_days,
    status: r.status,
  }));
  return (
    <div className="space-y-10">
      <div className="flex items-start justify-between">
        <div><h1 className="tff-page-title">Leave</h1><p className="tff-page-subtitle">Request and track time-off.</p></div>
        <div className="flex items-center gap-2">
          <ExportButton data={exportData} filename="my-leave" format="excel" />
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
            <div className="tff-card overflow-hidden">
              <Table>
                <TableHeader><TableRow><TableHead>Member</TableHead><TableHead>Type</TableHead><TableHead>Range</TableHead><TableHead>Days</TableHead><TableHead>Reason</TableHead><TableHead></TableHead></TableRow></TableHeader>
                <TableBody>{pendingAll.map((r: any) => (
                  <TableRow key={r.id}>
                    <TableCell>{r.users_profile?.full_name}</TableCell>
                    <TableCell><Badge variant="outline" className="capitalize">{r.leave_type}</Badge></TableCell>
                    <TableCell className="text-xs">{formatDateIST(r.from_date)} → {formatDateIST(r.to_date)}</TableCell>
                    <TableCell>{r.half_day ? '0.5' : r.number_of_days}</TableCell>
                    <TableCell className="max-w-xs truncate">{r.reason ?? '—'}</TableCell>
                    <TableCell><ReviewLeave id={r.id} /></TableCell>
                  </TableRow>
                ))}</TableBody>
              </Table>
            </div>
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
          <div className="tff-card overflow-hidden">
            <Table>
              <TableHeader><TableRow><TableHead>Type</TableHead><TableHead>Range</TableHead><TableHead>Days</TableHead><TableHead>Status</TableHead><TableHead>Remarks</TableHead></TableRow></TableHeader>
              <TableBody>{mine.map((r: any) => (
                <TableRow key={r.id}>
                  <TableCell><Badge variant="outline" className="capitalize">{r.leave_type}</Badge></TableCell>
                  <TableCell className="text-xs">{formatDateIST(r.from_date)} → {formatDateIST(r.to_date)}</TableCell>
                  <TableCell>{r.half_day ? '0.5' : r.number_of_days}</TableCell>
                  <TableCell><Badge variant={r.status === 'approved' ? 'success' : r.status === 'rejected' ? 'destructive' : 'warning'} className="capitalize">{r.status}</Badge></TableCell>
                  <TableCell className="text-xs text-slate-500">{r.review_remarks ?? '—'}</TableCell>
                </TableRow>
              ))}</TableBody>
            </Table>
          </div>
        )}
      </section>
    </div>
  );
}
