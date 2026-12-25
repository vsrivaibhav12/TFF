import { DataList } from '@/components/list/DataList';
import { FullText } from '@/components/list/FullText';
import ReviewTableClient from '@/app/team/approvals/review-table-client';
import { requireRole } from '@/lib/auth/require-role';
import { hasCapability } from '@/lib/auth/require-capability';
import { listAttendanceForUser, getTodayAttendance, listAttendanceForAllUsers } from '@/lib/repositories/attendance';
import { listTeamUsers } from '@/lib/repositories/clients';
import AdminAttendanceRoster from '@/app/admin/attendance/admin-attendance-roster';
import { listLeaveRequests } from '@/lib/repositories/leave';
import { listPermissionRequests } from '@/lib/repositories/permission';
import { getDirectReports, hasDirectReports, getUserProfile } from '@/lib/repositories/staff';
import CheckInOut from './check-in-out';
import ManualAttendanceForm from './manual-entry-form';
import LeaveForm from '../leave/leave-form';
import PermissionForm from './permission-form';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { formatTimeIST } from '@/lib/utils';
import { MapPin, CalendarDays, Clock, ShieldCheck } from 'lucide-react';
import EmptyState from '@/components/sophistication/empty-state';
import Link from 'next/link';
import ExportButton from '@/components/sophistication/export-button';

export const dynamic = 'force-dynamic';

const WORD = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ');

interface AttendanceLog {
  id: string;
  user_id: string;
  attendance_date: string;
  check_in_time: string | null;
  check_out_time: string | null;
  status: string;
  leave_type?: string | null;
  check_in_lat?: number | null;
  check_in_lng?: number | null;
  check_in_accuracy_m?: number | null;
  override_reason: string | null;
  is_manually_created?: boolean;
}

interface LeaveRequest {
  id: string;
  user_id: string;
  leave_type: string;
  from_date: string;
  to_date: string;
  number_of_days: number;
  half_day?: boolean | null;
  reason: string | null;
  status: string;
  review_remarks?: string | null;
  users_profile?: { full_name: string | null; email?: string | null } | null;
}

interface PermissionRequest {
  id: string;
  user_id: string;
  request_date: string;
  from_time?: string | null;
  to_time?: string | null;
  reason: string | null;
  status: string;
  review_remarks?: string | null;
  users_profile?: { full_name: string | null; email?: string | null } | null;
}

interface TeamUser {
  id: string;
  full_name: string | null;
  email: string | null;
}

interface UserProfile {
  geo_check_in_required?: boolean | null;
  paid_leaves_per_month?: number | null;
  reports_to?: string | null;
  full_name?: string | null;
}

export default async function AttendancePage({ searchParams: searchParamsPromise }: { searchParams?: Promise<{ date?: string }> }) {
  const searchParams = await searchParamsPromise;
  const me = await requireRole(['admin', 'team']);
  const now = new Date();
  const yearStart = `${now.getFullYear()}-01-01`;

  const isManager = await hasDirectReports(me.id);
  const isAdmin = me.role === 'admin';
  const canApproveLeave = await hasCapability(me, 'leave.approve');
  const canApprovePermission = await hasCapability(me, 'permission.approve');
  const canViewAllAttendance = await hasCapability(me, 'attendance.view_all');

  // Fetch direct report IDs if manager
  const directReports = isManager ? await getDirectReports(me.id) : [];
  const reportIds = directReports.map((r) => r.id);

  // All-staff roster data for senior staff with attendance.view_all
  const todayIST = (await import('@/lib/utils')).todayIST();
  const selectedDate = searchParams?.date ?? todayIST;
  const [teamUsers, allLogs] = canViewAllAttendance
    ? await Promise.all([listTeamUsers(), listAttendanceForAllUsers(selectedDate)])
    : [[], []];
  const logByUser = new Map<string, AttendanceLog>();
  for (const l of allLogs) {
    logByUser.set(l.user_id, l);
  }

  const [
    today,
    monthLogs,
    profile,
    myLeave,
    pendingLeaveAll,
    myPermissions,
    pendingPermissionAll,
  ] = await Promise.all([
    getTodayAttendance(me.id),
    listAttendanceForUser(me.id, now.getFullYear(), now.getMonth() + 1),
    getUserProfile(me.id),
    listLeaveRequests({ userId: me.id }),
    canApproveLeave ? listLeaveRequests({ status: 'pending' }) : Promise.resolve([]),
    listPermissionRequests({ userId: me.id }),
    canApprovePermission ? listPermissionRequests({ status: 'pending' }) : Promise.resolve([]),
  ]);

  // Filter pending items to manager's direct reports (if not admin)
  const pendingLeave = isAdmin
    ? (pendingLeaveAll as unknown as LeaveRequest[])
    : (pendingLeaveAll as unknown as LeaveRequest[]).filter((r) => reportIds.includes(r.user_id));
  const pendingPermissions = isAdmin
    ? (pendingPermissionAll as unknown as PermissionRequest[])
    : (pendingPermissionAll as unknown as PermissionRequest[]).filter((r) => reportIds.includes(r.user_id));

  const typedProfile = profile as UserProfile | null;
  const geoRequired = !!typedProfile?.geo_check_in_required;
  const paidLeavesPerMonth = typedProfile?.paid_leaves_per_month ?? 0;
  const present = (monthLogs as AttendanceLog[]).filter((l) => l.status === 'present').length;
  const onLeave = (monthLogs as AttendanceLog[]).filter((l) => l.status === 'leave').length;

  // Compute leave balance
  const approvedLeaveDays = (myLeave as unknown as LeaveRequest[])
    .filter((r) => r.status === 'approved' && r.from_date >= yearStart)
    .reduce((sum, r) => sum + (r.number_of_days || 0), 0);
  const leaveBalance = Math.max(0, paidLeavesPerMonth * 12 - approvedLeaveDays);

  const exportData = (monthLogs as AttendanceLog[]).map((l) => ({
    attendance_date: l.attendance_date,
    status: l.status,
    check_in_time: l.check_in_time ? formatTimeIST(l.check_in_time) : '',
    check_out_time: l.check_out_time ? formatTimeIST(l.check_out_time) : '',
  }));

  return (
    <div className="space-y-8">
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div>
          <h1 className="tff-page-title">My attendance</h1>
          <p className="tff-page-subtitle">Punch in/out, leave, and permissions — all in one place.</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <ExportButton data={exportData} filename="my-attendance" format="excel" />
          {isAdmin && <ManualAttendanceForm />}
          <CheckInOut today={today as AttendanceLog | null} geoRequired={geoRequired} />
          <div className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
            Attendance is tracked automatically. Your manager reviews it at the end of each week.
          </div>
        </div>
      </div>

      {/* Mini metrics */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Metric label="Present this month" value={`${present}d`} icon={<ShieldCheck className="h-4 w-4" />} />
        <Metric label="On leave this month" value={`${onLeave}d`} icon={<CalendarDays className="h-4 w-4" />} />
        <Metric label="Today" value={today ? ((today as AttendanceLog | null)?.status ?? 'present') : 'Not marked'} icon={<Clock className="h-4 w-4" />} />
        <Metric label="Leave balance" value={`${leaveBalance}d`} icon={<CalendarDays className="h-4 w-4" />} color="text-teal-600" bg="bg-teal-50" border="border-teal-100" />
      </div>

      {/* Manager approval banner */}
      {(canApproveLeave || canApprovePermission || isManager) && (pendingLeave.length > 0 || pendingPermissions.length > 0) && (
        <Link
          href="/team/approvals"
          className="tff-card tff-row block p-4"
        >
          <div className="flex items-center gap-3">
            <div className="tff-icon tff-pill-warn">
              <ShieldCheck />
            </div>
            <div>
              <div className="text-sm font-semibold text-slate-900">
                Approvals pending ({pendingLeave.length + pendingPermissions.length})
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                {pendingLeave.length} leave · {pendingPermissions.length} permission / OD
              </div>
            </div>
          </div>
        </Link>
      )}

      <Tabs defaultValue="attendance">
        <TabsList>
          <TabsTrigger value="attendance">Attendance log</TabsTrigger>
          {canViewAllAttendance && <TabsTrigger value="all-staff">All staff</TabsTrigger>}
          <TabsTrigger value="leave">Leave</TabsTrigger>
          <TabsTrigger value="permission">Permission / OD</TabsTrigger>
        </TabsList>

        {/* Attendance tab */}
        <TabsContent value="attendance" className="space-y-4">
          <DataList id="my-attendance" label="Attendance log" noun={{ one: 'day', many: 'days' }} empty="No attendance yet. Check in today to start recording it."
            columns={[
              { id: 'date', label: 'Date', kind: 'date', width: 120, fixed: true, grow: true },
              { id: 'status', label: 'Status', kind: 'text', width: 150 },
              { id: 'in', label: 'In', kind: 'text', width: 100 },
              { id: 'out', label: 'Out', kind: 'text', width: 100 },
              { id: 'location', label: 'Location', kind: 'reference', width: 160 },
            ]}
            rows={(monthLogs as unknown as AttendanceLog[]).map((l) => {
              const place = l.check_in_lat != null && l.check_in_lng != null ? `${Number(l.check_in_lat).toFixed(3)}, ${Number(l.check_in_lng).toFixed(3)}` : null;
              return {
                id: l.id,
                values: { date: l.attendance_date, status: l.status.charAt(0).toUpperCase() + l.status.slice(1).replace(/_/g, ' '), in: l.check_in_time ? formatTimeIST(l.check_in_time) : null, out: l.check_out_time ? formatTimeIST(l.check_out_time) : null, location: place },
                cells: {
                  status: <Badge variant={l.status === 'leave' ? 'warning' : l.status === 'present' ? 'success' : 'outline'} className="capitalize">{l.status.replace(/_/g, ' ')}</Badge>,
                  ...(place ? { location: <a href={`https://www.openstreetmap.org/?mlat=${l.check_in_lat}&mlon=${l.check_in_lng}&zoom=16`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-teal-700" title={l.check_in_accuracy_m ? `±${l.check_in_accuracy_m}m accuracy` : undefined}><MapPin className="h-3 w-3" /> {place}</a> } : {}),
                },
              };
            })} />
        </TabsContent>

        {/* All staff tab */}
        {canViewAllAttendance && (
          <TabsContent value="all-staff" className="space-y-6">
            <AdminAttendanceRoster
              date={selectedDate}
              teamUsers={teamUsers as TeamUser[]}
              logs={logByUser}
              currentUserId={me.id}
              readOnly
              basePath="/team/attendance"
            />
          </TabsContent>
        )}

        {/* Leave tab */}
        <TabsContent value="leave" className="space-y-8">
          <div className="flex items-center justify-between">
            <div className="text-sm text-slate-500">
              Leave balance: <span className="font-semibold text-slate-900">{leaveBalance} days</span> remaining this year
            </div>
            <LeaveForm />
          </div>

          {(canApproveLeave || isManager) && pendingLeave.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-base font-semibold">Pending leave approvals</h2>
              <ReviewTableClient items={pendingLeave} type="leave" />
            </section>
          )}

          <section className="space-y-3">
            <h2 className="text-base font-semibold">My leave requests</h2>
            {myLeave.length === 0 ? (
              <EmptyState
                title="No requests yet"
                body="Submit your first leave request using the button above."
                variant="document"
              />
            ) : (
              <DataList id="my-leave" label="My leave requests" noun={{ one: 'request', many: 'requests' }} fileName="my-leave" start={{ sort: { columnId: 'from', dir: 'desc' } }}
                columns={[
                  { id: 'type', label: 'Type', kind: 'text', width: 110 },
                  { id: 'from', label: 'From', kind: 'date', width: 110, fixed: true },
                  { id: 'to', label: 'To', kind: 'date', width: 110 },
                  { id: 'days', label: 'Days', kind: 'amount', width: 80 },
                  { id: 'status', label: 'Status', kind: 'text', width: 110 },
                  { id: 'reason', label: 'Reason', kind: 'text', width: 240, grow: true },
                  { id: 'remarks', label: 'Remarks', kind: 'text', width: 200, grow: true },
                ]}
                rows={(myLeave as unknown as LeaveRequest[]).map((r) => ({
                  id: r.id,
                  values: { type: WORD(r.leave_type), from: r.from_date, to: r.to_date, days: r.half_day ? 0.5 : r.number_of_days, status: WORD(r.status), reason: r.reason, remarks: r.review_remarks ?? null },
                  cells: { status: <Badge variant={r.status === 'approved' ? 'success' : r.status === 'rejected' ? 'danger' : 'warning'}>{WORD(r.status)}</Badge>, reason: <FullText text={r.reason} />, remarks: <FullText text={r.review_remarks} /> },
                }))} />
            )}
          </section>
        </TabsContent>

        {/* Permission tab */}
        <TabsContent value="permission" className="space-y-8">
          <div className="flex items-center justify-between">
            <div className="text-sm text-slate-500">
              Request permission or on-duty (OD) for partial days.
            </div>
            <PermissionForm />
          </div>

          {(canApprovePermission || isManager) && pendingPermissions.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-base font-semibold">Pending permission approvals</h2>
              <ReviewTableClient items={pendingPermissions} type="permission" />
            </section>
          )}

          <section className="space-y-3">
            <h2 className="text-base font-semibold">My permission requests</h2>
            {myPermissions.length === 0 ? (
              <EmptyState
                title="No requests yet"
                body="Submit your first permission request using the button above."
                variant="document"
              />
            ) : (
              <DataList id="my-permission" label="My permission requests" noun={{ one: 'request', many: 'requests' }} fileName="my-permission" start={{ sort: { columnId: 'date', dir: 'desc' } }}
                columns={[
                  { id: 'date', label: 'Date', kind: 'date', width: 120, fixed: true },
                  { id: 'time', label: 'Time', kind: 'text', width: 160, group: false },
                  { id: 'status', label: 'Status', kind: 'text', width: 110 },
                  { id: 'reason', label: 'Reason', kind: 'text', width: 260, grow: true },
                  { id: 'remarks', label: 'Remarks', kind: 'text', width: 220, grow: true },
                ]}
                rows={(myPermissions as PermissionRequest[]).map((r) => ({
                  id: r.id,
                  values: { date: r.request_date, time: r.from_time || r.to_time ? `${r.from_time ?? '—'} to ${r.to_time ?? '—'}` : null, status: WORD(r.status), reason: r.reason, remarks: r.review_remarks ?? null },
                  cells: { status: <Badge variant={r.status === 'approved' ? 'success' : r.status === 'rejected' ? 'danger' : 'warning'}>{WORD(r.status)}</Badge>, reason: <FullText text={r.reason} />, remarks: <FullText text={r.review_remarks} /> },
                }))} />
            )}
          </section>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Metric({
  label,
  value,
  icon,
  color = 'text-slate-600',
  bg = 'bg-slate-100',
  border = 'border-slate-200',
}: {
  label: string;
  value: string | number;
  icon: React.ReactNode;
  color?: string;
  bg?: string;
  border?: string;
}) {
  return (
    <div className="tff-card tff-card-pad">
      <div className="flex items-center gap-3">
        <div className={`h-9 w-9 rounded-lg ${bg} ${color} flex items-center justify-center border ${border}`}>
          {icon}
        </div>
        <div>
          <div className="tff-eyebrow">{label}</div>
          <div className="mt-1 text-xl font-semibold tabular-nums capitalize">{value}</div>
        </div>
      </div>
    </div>
  );
}
