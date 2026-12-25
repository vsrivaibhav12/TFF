import ReviewTableClient from '@/app/team/approvals/review-table-client';
import { requireRole } from '@/lib/auth/require-role';
import { listLeaveRequests } from '@/lib/repositories/leave';
import { listPermissionRequests } from '@/lib/repositories/permission';

import { ShieldCheck } from 'lucide-react';
import EmptyState from '@/components/sophistication/empty-state';


export const dynamic = 'force-dynamic';

export default async function AdminApprovalsPage() {
  await requireRole('admin');

  const [pendingLeaveAll, pendingPermissionAll] = await Promise.all([
    listLeaveRequests({ status: 'pending' }),
    listPermissionRequests({ status: 'pending' }),
  ]);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="tff-page-title">Pending approvals</h1>
        <p className="tff-page-subtitle">
          Review and approve leave requests and permission / OD requests from your team.
        </p>
      </div>

      {/* Leave approvals */}
      <div className="space-y-3">
        <h2 className="tff-section-title flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-teal-600" /> Leave requests ({pendingLeaveAll.length})
        </h2>
        {pendingLeaveAll.length === 0 ? (
          <EmptyState
            title="No pending leave"
            body="All leave requests have been reviewed."
            variant="document"
          />
        ) : (
          <ReviewTableClient items={pendingLeaveAll} type="leave" />
        )}
      </div>

      {/* Permission approvals */}
      <div className="space-y-3">
        <h2 className="tff-section-title flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-teal-600" /> Permission / OD requests ({pendingPermissionAll.length})
        </h2>
        {pendingPermissionAll.length === 0 ? (
          <EmptyState
            title="No pending permissions"
            body="All permission requests have been reviewed."
            variant="document"
          />
        ) : (
          <ReviewTableClient items={pendingPermissionAll} type="permission" />
        )}
      </div>
    </div>
  );
}
