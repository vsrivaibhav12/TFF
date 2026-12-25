import { Suspense } from 'react';
import { requireRole } from '@/lib/auth/require-role';
import { getAdminDashboardData } from '@/lib/services/dashboard-service';
import { listComplianceTasks } from '@/lib/repositories/compliance-tasks';
import { listExpiringDsc } from '@/lib/repositories/dsc';
import { HomeBoard } from '@/components/dashboard/home-board';
import { summarizeByClient } from '@/lib/services/billing-view';
import { DeadlineProgress, LargestDues, TeamToday, WorkloadBars } from '@/components/dashboard/home-widgets';
import { getAdminHome, getUnbilledSummary, countTasksToCheck } from '@/lib/services/home-service';
import { getFirmSettings } from '@/lib/repositories/firm-settings';
import { getBillingHeadline } from '@/lib/services/billing-headline';
import { addDaysIso, formatInrCompact } from '@/lib/services/home-metrics';
import Link from 'next/link';
import { CalendarClock, Wallet, ShieldCheck, LogIn } from 'lucide-react';
import { todayIST } from '@/lib/utils';
import { Pill } from '@/components/ui/pill';
import { HomeHero } from '@/components/dashboard/home-hero';
import { StatCard } from '@/components/ui/stat-card';
import { WorkBeam } from '@/components/dashboard/work-beam';
import { MyDay } from '@/components/dashboard/my-day';
import { buildMyDay } from '@/lib/services/my-day';
import { stagesWaitingFor } from '@/lib/services/tracker-jobs';
import { listTasks } from '@/lib/repositories/tasks';
import { PriorityList } from '@/components/dashboard/priority-list';
import { AdminQuickActions } from '@/components/dashboard/admin-quick-actions';
import { NeedsAttentionHub, type AttentionItem } from '@/components/dashboard/needs-attention-hub';
import { ComplianceProgress } from '@/components/dashboard/compliance-progress';
import { isMonthKey, monthKeyOf, periodBounds, summariseProgress, tasksToProgressEvents, upcomingFilings, type ProgressView } from '@/lib/services/compliance-progress';

export default async function AdminDashboard({ searchParams: searchParamsPromise }: { searchParams?: Promise<{ cview?: string; cmonth?: string }> }) {
  const searchParams = await searchParamsPromise;
  const me = await requireRole('admin');

  return (
    <div className="space-y-4">
      <Suspense fallback={<DashboardSkeleton />}>
        <DashboardBody meId={me.id} cview={searchParams?.cview} cmonth={searchParams?.cmonth} />
      </Suspense>
    </div>
  );
}

async function DashboardBody({ meId, cview, cmonth }: { meId: string; cview?: string; cmonth?: string }) {
  const currentMonthKey = monthKeyOf(todayIST());
  const view: ProgressView = cview === 'quarter' ? 'quarter' : 'month';
  const monthKey = isMonthKey(cmonth) ? cmonth : currentMonthKey;
  const bounds = periodBounds(view, monthKey);

  const [
    {
      recentTasks,
      attentionTasks,
      pendingApprovals,
      attendanceToday,
    },
    dscExpiring,
    complianceTasks,
    home,
    { billing, unbilled },
    myTasks,
    toCheck,
    stages,
  ] = await Promise.all([
    getAdminDashboardData(),
    listExpiringDsc(90),
    listComplianceTasks(bounds.from < todayIST() ? bounds.from : todayIST(), bounds.to > addDaysIso(todayIST(), 14) ? bounds.to : addDaysIso(todayIST(), 14)),
    getAdminHome(),
    getBillingHeadline().then(async (b) => ({ billing: b, unbilled: b ? null : await getUnbilledSummary() })),
    getFirmSettings().then((s) => listTasks({ assignedTo: meId, status: ['pending', 'in_progress'], dueTo: addDaysIso(todayIST(), s.soon_days), limit: 100 })),
    countTasksToCheck(),
    stagesWaitingFor(meId),
  ]);

  const inPeriod = complianceTasks.filter((t) => t.due_date >= bounds.from && t.due_date <= bounds.to);
  const progressRows = summariseProgress(tasksToProgressEvents(inPeriod), home.todayIso);

  // Filing deadlines in the next 14 days, soonest first.
  const deadlineRows = upcomingFilings(complianceTasks, home.todayIso, addDaysIso(home.todayIso, 14)).map((r) => ({
    key: r.key,
    name: r.name,
    period: '',
    due_date: r.due_date,
    filed: r.filed,
    total: r.total,
    overdue: r.overdue,
  }));

  // One query for the whole 90-day window, bucketed here (was three separate queries).
  const todayMs = Date.parse(`${todayIST()}T00:00:00Z`);
  const daysLeft = (iso: string) => Math.round((Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) - todayMs) / 86_400_000);
  const dsc30 = dscExpiring.filter((d: any) => daysLeft(d.expiry_date) <= 30).length;
  const dsc60 = dscExpiring.filter((d: any) => { const n = daysLeft(d.expiry_date); return n > 30 && n <= 60; }).length;
  const dsc90 = dscExpiring.length - dsc30 - dsc60;
  const dscSegments = [
    { label: '0-30 days', value: dsc30, color: '#DC2626' },
    { label: '31-60 days', value: dsc60, color: '#F59E0B' },
    { label: '61-90 days', value: dsc90, color: '#0D9488' },
  ].filter((s) => s.value > 0);

  const attentionItems: AttentionItem[] = [
    ...(attentionTasks ?? []).map((t: any) => ({
      id: t.id,
      type: 'blocked' as const,
      title: t.title,
      client: t.clients?.business_name ?? '—',
      reason: t.is_stuck
        ? 'Stuck'
        : t.due_date
          ? `${Math.max(1, -daysLeft(t.due_date))}d overdue`
          : 'Overdue',
      color: 'red' as AttentionItem['color'],
      href: `/admin/tasks/${t.id}`,
    })),
  ];

  const day = buildMyDay({ userId: meId, todayIso: home.todayIso, tasks: myTasks, bills: billing?.items ?? [], approvals: pendingApprovals.total, toCheck, stages, soonDays: (await getFirmSettings()).soon_days });

  const hourIst = new Date(Date.now() + 5.5 * 3600_000).getUTCHours();
  const greeting = hourIst < 12 ? 'Good morning' : hourIst < 17 ? 'Good afternoon' : 'Good evening';
  const dateLabel = new Date(`${home.todayIso}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const stuckCount = (attentionTasks ?? []).filter((t: any) => t.is_stuck).length;

  return (
    <div className="space-y-4">
      <HomeHero
        greeting={greeting}
        dateLabel={dateLabel}
        actions={<AdminQuickActions />}
        counts={
          <>
            <Link href={`/admin/tasks?due_to=${addDaysIso(home.todayIso, -1)}`}><Pill tone="bad">{home.overdue} overdue</Pill></Link>
            <Link href={`/admin/tasks?due_from=${home.todayIso}&due_to=${addDaysIso(home.todayIso, 7)}`}><Pill tone="warn">{home.dueThisWeek} due this week</Pill></Link>
            {stuckCount > 0 && <Link href="/admin/tasks?is_stuck=true"><Pill tone="info">{stuckCount} stuck</Pill></Link>}
          </>
        }
      />

      <HomeBoard id="admin" panels={[
        { id: 'beam', title: 'Open work by due date', zone: 'top', node: <WorkBeam title="Open work by due date" due={home.due} todayIso={home.todayIso} href="/admin/tasks" /> },
        { id: 'numbers', title: 'Key numbers', zone: 'top', node: (<div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3 md:gap-4">
        <StatCard
          label="Waiting on clients"
          value={home.waiting}
          hint={home.ageing.d8_plus > 0 ? `${home.ageing.d8_plus} for over a week` : undefined}
          icon={<CalendarClock className="h-5 w-5" />}
          href="/admin/tasks?status=blocked"
        />
        <StatCard
          label="Waiting for a check"
          value={toCheck}
          icon={<ShieldCheck className="h-5 w-5" />}
          href="/admin/tasks?status=completed&verification=pending"
        />
        <StatCard
          label={billing ? 'Outstanding bills' : 'Done, not yet billed'}
          value={billing ? formatInrCompact(billing.open) : formatInrCompact(unbilled?.amount ?? 0)}
          hint={billing
            ? `${billing.followUpsDue} follow-up${billing.followUpsDue === 1 ? '' : 's'} due${billing.paymentReceived > 0 ? `, ${billing.paymentReceived} payment${billing.paymentReceived === 1 ? '' : 's'} to check` : ''}`
            : `${(unbilled?.count ?? 0).toLocaleString('en-IN')} task${unbilled?.count === 1 ? '' : 's'}`}
          icon={<Wallet className="h-5 w-5" />}
          href={billing ? '/admin/billing' : '/admin/reports/pending-billing'}
        />
        <StatCard
          label="Team present today"
          value={`${attendanceToday.presentCount ?? 0} / ${attendanceToday.teamTotal ?? 0}`}
          hint={pendingApprovals.total > 0 ? `${pendingApprovals.total} approval${pendingApprovals.total === 1 ? '' : 's'} waiting` : undefined}
          icon={<LogIn className="h-5 w-5" />}
          href="/admin/attendance"
        />
      </div>) },
        { id: 'my-day', title: 'My day', zone: 'main', node: <MyDay day={day} base="/admin" canManageBills /> },
        { id: 'attention', title: 'Needs attention', zone: 'main', node: <NeedsAttentionHub items={attentionItems} /> },
        { id: 'compliance', title: 'Compliance progress', zone: 'main', node: (<ComplianceProgress
            rows={progressRows}
            view={view}
            monthKey={monthKey}
            currentMonthKey={currentMonthKey}
            basePath="/admin"
            complianceHref="/admin/compliance"
          />) },
        { id: 'next-due', title: 'Next due across the firm', zone: 'main', node: <PriorityList title="Next due across the firm" tasks={recentTasks} href="/admin/tasks" /> },
        { id: 'team-today', title: 'Team today', zone: 'side', node: <TeamToday people={attendanceToday.people} href="/admin/attendance" /> },
        { id: 'workload', title: 'Team workload', zone: 'side', node: <WorkloadBars rows={home.workload} tasksHref="/admin/tasks" /> },
        ...(billing ? [{ id: 'owed', title: 'Largest dues', zone: 'side' as const, node: <LargestDues rows={summarizeByClient(billing.items).slice(0, 6)} total={billing.open} base="/admin" /> }] : []),
        { id: 'deadlines', title: 'Next deadlines', zone: 'side', node: <DeadlineProgress rows={deadlineRows} href="/admin/compliance" /> },
        ...(dscSegments.length > 0 ? [{ id: 'dsc', title: 'DSC expiry', zone: 'side' as const, node: (<Link href="/admin/dsc" className="tff-card p-4 flex items-center gap-3 hover:-translate-y-0.5 transition-all">
              <span className="tff-icon bg-[#FDF3DC] text-[#A16207]"><ShieldCheck /></span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium text-slate-900">DSC expiry</div>
                <div className="text-xs text-slate-500">Next 90 days</div>
              </div>
              <div className="flex flex-wrap gap-1.5 justify-end">
                {dscSegments.map((s) => (
                  <span key={s.label} className={`tff-pill ${s.label === '0-30 days' ? 'tff-pill-bad' : s.label === '31-60 days' ? 'tff-pill-warn' : 'tff-pill-mute'}`}>{s.value} in {s.label}</span>
                ))}
              </div>
            </Link>) }] : []),
      ]} />
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="tff-card h-[74px] bg-slate-50" />
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 tff-card h-56 bg-slate-50" />
        <div className="lg:col-span-5 tff-card h-56 bg-slate-50" />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 tff-card h-64 bg-slate-50" />
        <div className="lg:col-span-5 tff-card h-64 bg-slate-50" />
      </div>
    </div>
  );
}
