import { DataList } from '@/components/list/DataList';
import { FullText } from '@/components/list/FullText';
import { fetchAll } from '@/lib/supabase/fetch-all';
import { createClient } from '@/lib/supabase/server';
import { requireRole } from '@/lib/auth/require-role';
import { PageHeader } from '@/components/ui/page-header';
import { Badge } from '@/components/ui/badge';
import EmptyState from '@/components/sophistication/empty-state';
import ReviewLeave from '@/app/team/leave/review-leave';

export const dynamic = 'force-dynamic';

interface LeaveRow {
  id: string;
  leave_type: string;
  from_date: string;
  to_date: string;
  number_of_days: number;
  half_day?: boolean;
  reason: string;
  status: string;
  users_profile: { full_name: string } | null;
}

const WORD = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ');
const leaveRow = (r: LeaveRow) => ({
  id: r.id,
  values: { member: r.users_profile?.full_name ?? null, type: WORD(r.leave_type), from: r.from_date, to: r.to_date, days: r.half_day ? 0.5 : r.number_of_days, status: WORD(r.status), reason: r.reason },
  cells: { type: <Badge variant="outline" className="capitalize">{WORD(r.leave_type)}</Badge>, status: <Badge variant={r.status === 'approved' ? 'success' : 'destructive'}>{WORD(r.status)}</Badge>, reason: <FullText text={r.reason} /> },
});

export default async function AdminLeavePage() {
  await requireRole('admin');
  const sb = createClient();
  const all = await fetchAll<LeaveRow>(() => sb
    .from('leave_requests')
    .select('id, leave_type, from_date, to_date, number_of_days, half_day, reason, status, users_profile:user_id(full_name)')
    .order('from_date', { ascending: false }));
  const pendingRows = all.filter((r) => r.status === 'pending').reverse();
  const historyRows = all.filter((r) => r.status !== 'pending');

  return (
    <div className="space-y-4">
      <PageHeader
        title="Leave management"
        subtitle="Approve or monitor team time-off requests."
      />

      {/* Pending approvals section */}
      {pendingRows.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-base font-semibold text-slate-900">Pending approvals ({pendingRows.length})</h2>
          <DataList id="leave-pending" label="Pending leave" noun={{ one: 'request', many: 'requests' }} actionsWidth={210} start={{ density: 'comfortable' }}
          columns={[
            { id: 'member', label: 'Team member', kind: 'text', width: 170, fixed: true, grow: true },
            { id: 'type', label: 'Type', kind: 'text', width: 110 },
            { id: 'from', label: 'From', kind: 'date', width: 110 },
            { id: 'to', label: 'To', kind: 'date', width: 110 },
            { id: 'days', label: 'Days', kind: 'amount', width: 80, total: true },
            { id: 'reason', label: 'Reason', kind: 'text', width: 240, grow: true },
          ]}
          rows={pendingRows.map((r) => ({ ...leaveRow(r), actions: <ReviewLeave id={r.id} /> }))} />
        </section>
      )}

      {/* All requests history */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900">
          {pendingRows.length > 0 ? 'Request history' : 'All leave requests'}
        </h2>
        {historyRows.length === 0 ? (
          <EmptyState
            title="No request history"
            body="Approved and rejected leave requests will appear here."
            variant="document"
          />
        ) : (
          <DataList id="leave-history" label="Leave requests" noun={{ one: 'request', many: 'requests' }} fileName="leave-export" start={{ sort: { columnId: 'from', dir: 'desc' } }}
          columns={[
            { id: 'member', label: 'Team member', kind: 'text', width: 170, fixed: true, grow: true },
            { id: 'type', label: 'Type', kind: 'text', width: 110 },
            { id: 'from', label: 'From', kind: 'date', width: 110 },
            { id: 'to', label: 'To', kind: 'date', width: 110 },
            { id: 'days', label: 'Days', kind: 'amount', width: 80, total: true },
            { id: 'status', label: 'Status', kind: 'text', width: 110 },
            { id: 'reason', label: 'Reason', kind: 'text', width: 240, grow: true },
          ]}
          rows={historyRows.map(leaveRow)} />
        )}
      </section>
    </div>
  );
}
