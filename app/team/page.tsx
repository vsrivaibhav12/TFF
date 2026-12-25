import { Pill } from '@/components/ui/pill';
import { Suspense } from 'react';
import { requireRole } from '@/lib/auth/require-role';
import { hasCapabilities } from '@/lib/auth/capabilities-cache';
import { getFirmSettings } from '@/lib/repositories/firm-settings';
import { getBillingHeadline } from '@/lib/services/billing-headline';
import { listTasks, countTasksByStatus, countOverdueTasks } from '@/lib/repositories/tasks';
import { listAccessibleClients } from '@/lib/repositories/clients';
import { listLeaveRequests } from '@/lib/repositories/leave';
import { listPermissionRequests } from '@/lib/repositories/permission';
import { getDirectReports } from '@/lib/repositories/staff';
import { getTodayAttendance } from '@/lib/repositories/attendance';
import Link from 'next/link';
import { DockLink } from '@/components/shell/dock-link';
import {
  ArrowRight,
  Briefcase,
  Minus,
  Clock,
  AlertTriangle,
  CalendarDays,
} from 'lucide-react';
import { StaggerContainer, StaggerItem } from '@/components/motion/stagger-container';
import EmptyState from '@/components/sophistication/empty-state';
import { ClientsEmptyIllustration } from '@/components/ui/empty-illustrations';
import { HomeBoard } from '@/components/dashboard/home-board';
import { WorkBeam } from '@/components/dashboard/work-beam';
import { MyDay } from '@/components/dashboard/my-day';
import { buildMyDay } from '@/lib/services/my-day';
import { stagesWaitingFor } from '@/lib/services/tracker-jobs';
import { addDaysIso } from '@/lib/services/home-metrics';
import { todayIST } from '@/lib/utils';
import { InitialsAvatar } from '@/components/ui/initials-avatar';
import { HomeHero } from '@/components/dashboard/home-hero';
import { StatCard } from '@/components/ui/stat-card';
import { TeamAttendancePrompt } from '@/components/dashboard/smart-prompts';
import { TeamQuickActions } from '@/components/dashboard/team-quick-actions';
import { WeekStrip, WaitingList, WorkloadBars } from '@/components/dashboard/home-widgets';
import { CAPABILITY_DETAILS, denialMessage } from '@/lib/auth/capabilities';
import { getManagerHome, getMemberHome, countTasksToCheck } from '@/lib/services/home-service';

export default async function TeamWorkspace({ searchParams: searchParamsPromise }: { searchParams?: Promise<{ access?: string }> }) {
  const searchParams = await searchParamsPromise;
  const me = await requireRole(['team', 'admin']);
  // A page that needs access the person lacks sends them here with the name of the access, so they are told why.
  const missing = searchParams?.access ? denialMessage(searchParams.access.split(',').filter((c) => c in CAPABILITY_DETAILS)) : null;

  return (
    <div className="space-y-3">
      {missing && searchParams?.access?.split(',').some((c) => c in CAPABILITY_DETAILS) && (
        <p role="alert" className="tff-note tff-pill-warn">{missing}</p>
      )}
      <Suspense fallback={<WorkspaceSkeleton />}>
        <WorkspaceBody me={me} />
      </Suspense>
    </div>
  );
}

async function WorkspaceBody({ me }: { me: Awaited<ReturnType<typeof requireRole>> }) {
  const isAdmin = me.role === 'admin';

  const [directReports, approvalCaps] = await Promise.all([
    isAdmin ? Promise.resolve([]) : getDirectReports(me.id),
    hasCapabilities(me, ['leave.approve', 'permission.approve', 'attendance.approve', 'verify_tasks']),
  ]);
  const isManager = directReports.length > 0;
  const canApproveLeave = me.role === 'admin' || approvalCaps.has('leave.approve');
  const canApprovePermission = me.role === 'admin' || approvalCaps.has('permission.approve');
  const canApproveAttendance = me.role === 'admin' || approvalCaps.has('attendance.approve');
  const canVerify = me.role === 'admin' || approvalCaps.has('verify_tasks');
  const billingCaps = await hasCapabilities(me, ['collections.view', 'collections.manage']);
  const canSeeApprovals = canApproveLeave || canApprovePermission || canApproveAttendance || isManager;

  const reportIdsForHome = directReports.map((r) => r.id);
  const [counts, overdueCount, dueSoonRaw, clients, pendingLeaveAll, pendingPermissionAll, todayAttendance, memberHome, managerHome, toCheck, billing, stages] = await Promise.all([
    countTasksByStatus({ assignedTo: me.id }),
    countOverdueTasks({ assignedTo: me.id }),
    getFirmSettings().then((s) => listTasks({ assignedTo: me.id, status: ['pending', 'in_progress'], dueTo: addDaysIso(todayIST(), s.soon_days), limit: 100 })),
    listAccessibleClients({ limit: 8 }),
    canSeeApprovals ? listLeaveRequests({ status: 'pending' }) : Promise.resolve([]),
    canSeeApprovals ? listPermissionRequests({ status: 'pending' }) : Promise.resolve([]),
    getTodayAttendance(me.id),
    getMemberHome(me.id),
    isManager ? getManagerHome(reportIdsForHome) : Promise.resolve(null),
    canVerify ? countTasksToCheck() : Promise.resolve(0),
    billingCaps.size > 0 ? getBillingHeadline() : Promise.resolve(null),
    stagesWaitingFor(me.id),
  ]);

  const reportIds = directReports.map((r) => r.id);
  let pendingApprovalsCount = 0;
  if (canSeeApprovals) {
    if (isAdmin) {
      pendingApprovalsCount = pendingLeaveAll.length + pendingPermissionAll.length;
    } else {
      pendingApprovalsCount =
        pendingLeaveAll.filter((r) => reportIds.includes(r.user_id)).length +
        pendingPermissionAll.filter((r) => reportIds.includes(r.user_id)).length;
    }
  }

  const day = buildMyDay({ userId: me.id, todayIso: todayIST(), tasks: dueSoonRaw ?? [], bills: billing?.items ?? [], approvals: pendingApprovalsCount, toCheck, stages, soonDays: (await getFirmSettings()).soon_days });

  const hourIst = new Date(Date.now() + 5.5 * 3600_000).getUTCHours();
  const greeting = hourIst < 12 ? 'Good morning' : hourIst < 17 ? 'Good afternoon' : 'Good evening';
  const dateLabel = new Date(Date.now() + 5.5 * 3600_000).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const firstName = me.full_name?.split(' ')[0] ?? '';
  const totalAssigned = (counts.pending ?? 0) + (counts.in_progress ?? 0) + (counts.completed ?? 0);

  return (
    <StaggerContainer className="space-y-4">
      <TeamAttendancePrompt hasAttendance={!!todayAttendance} />

      <StaggerItem>
        <HomeHero
          greeting={`${greeting}${firstName ? `, ${firstName}` : ''}`}
          dateLabel={dateLabel}
          actions={<TeamQuickActions />}
          counts={
            <>
              {overdueCount > 0 ? <Link href="/team/tasks"><Pill tone="bad">{overdueCount} overdue</Pill></Link> : <Pill tone="good">All on track</Pill>}
              <Link href="/team/tasks"><Pill tone="accent" icon={Minus}>{counts.pending ?? 0} pending</Pill></Link>
              {billing && billing.followUpsDue > 0 && (
                <Link href="/team/billing?tab=followups"><Pill tone="warn">{billing.followUpsDue} bill follow-up{billing.followUpsDue === 1 ? '' : 's'} due</Pill></Link>
              )}
            </>
          }
        />
      </StaggerItem>

      <StaggerItem>
        <HomeBoard id="team" panels={[
          { id: 'beam', title: 'My work by due date', zone: 'top', node: <WorkBeam title="My work by due date" due={memberHome.due} todayIso={memberHome.todayIso} href={`/team/tasks?assigned=${me.id}`} /> },
          { id: 'numbers', title: 'Key numbers', zone: 'top', node: (<div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3">
          <StatCard label="Assigned" value={totalAssigned} icon={<Briefcase className="h-5 w-5" />} href="/team/tasks" />
          <StatCard label="Pending" value={counts.pending ?? 0} icon={<Clock className="h-5 w-5" />} href="/team/tasks" />
          <StatCard label="In progress" value={counts.in_progress ?? 0} icon={<CalendarDays className="h-5 w-5" />} href="/team/tasks" />
          <StatCard label="Overdue" value={overdueCount} icon={<AlertTriangle className="h-5 w-5" />} href="/team/tasks" tone="red" />
        </div>) },
          { id: 'my-day', title: 'My day', zone: 'main', node: <MyDay day={day} base="/team" canManageBills={billingCaps.has('collections.manage')} /> },
          { id: 'week', title: 'My week', zone: 'side', node: <WeekStrip days={memberHome.strip} href={`/team/tasks?assigned=${me.id}`} /> },
          { id: 'hours', title: 'Hours logged today', zone: 'side', node: (<div className="tff-card p-4 flex items-center justify-between text-sm">
            <span className="text-slate-500">Hours logged today</span>
            <span className="font-medium text-slate-900 tabular-nums">{Math.floor(memberHome.minutesToday / 60)}h {memberHome.minutesToday % 60}m</span>
          </div>) },
          { id: 'waiting', title: 'Waiting on client', zone: 'side', node: <WaitingList tasks={memberHome.waiting} todayIso={memberHome.todayIso} href={`/team/tasks?status=blocked&assigned=${me.id}`} /> },
          ...(managerHome ? [{ id: 'my-team', title: 'Your team', zone: 'bottom' as const, node: (<div className="space-y-3" data-testid="manager-home">
            <div>
              <h2 className="tff-section-title">Your team</h2>
              <p className="text-sm text-slate-500 mt-1">
                <span className="tabular-nums">{managerHome.overdue}</span> overdue · <span className="tabular-nums">{managerHome.dueThisWeek}</span> due this week
              </p>
            </div>
            <WorkloadBars rows={managerHome.workload} title="Workload of your reports" tasksHref="/team/tasks" />
          </div>) }] : []),
          { id: 'clients', title: 'My clients', zone: 'bottom', node: (<div className="tff-card tff-card-pad">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="tff-section-title">My clients</h2>
              <p className="text-sm text-slate-500 mt-1">Quick access</p>
            </div>
            <Link
              href="/team/clients"
              className="text-sm text-teal-700 hover:underline font-medium inline-flex items-center gap-1"
            >
              All <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-3">
            {clients.slice(0, 8).map((c) => (
              <DockLink
                key={c.id}
                item={{ type: 'client', id: c.id }}
                href={`/team/clients/${c.id}`}
                className="flex items-center gap-3 rounded-xl border border-slate-100 px-4 py-3 hover:border-teal-200 hover:bg-teal-50/20 transition-colors"
              >
                <InitialsAvatar name={c.business_name} size="md" />
                <div className="min-w-0">
                  <div className="text-sm font-medium truncate">{c.business_name}</div>
                  <div className="text-xs text-slate-500">{c.pan ?? '—'}</div>
                </div>
              </DockLink>
            ))}
            {clients.length === 0 && (
              <div className="col-span-full">
                <EmptyState
                  title="No clients assigned"
                  body="You don't have any clients assigned yet."
                  illustration={<ClientsEmptyIllustration />}
                />
              </div>
            )}
          </div>
        </div>) },
        ]} />
      </StaggerItem>
    </StaggerContainer>
  );
}

function WorkspaceSkeleton() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="tff-card p-3 h-24 bg-slate-50" />
        ))}
      </div>
      <div className="tff-card h-64 bg-slate-50" />
      <div className="tff-card h-48 bg-slate-50" />
    </div>
  );
}
