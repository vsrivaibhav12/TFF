import { DataList } from '@/components/list/DataList';
import { FullText } from '@/components/list/FullText';
import Link from 'next/link';
import { requireRole } from '@/lib/auth/require-role';
import { requireCapabilityOrRedirect } from '@/lib/auth/require-capability';
import { listAttendanceRange } from '@/lib/repositories/attendance';
import { listTeamUsers } from '@/lib/repositories/clients';
import { todayIST, formatDateIST, formatTimeIST, cn } from '@/lib/utils';
import { resolveRange, formatRangeLabel } from '@/lib/reports/date-range';
import { summariseAttendance, hoursWorked, STATUS_LABELS } from '@/lib/services/attendance-report';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import EmptyState from '@/components/sophistication/empty-state';
import { ReportFilters, type FilterSelect } from '@/components/reports/report-filters';
import { ReportExport } from '@/components/reports/report-export';
import { Pager } from '@/components/reports/report-bits';
import { UserCheck, Home, Palmtree, UserX, CircleHelp, Percent } from 'lucide-react';

interface SearchParams {
  from?: string;
  to?: string;
  range?: string;
  member?: string;
  status?: string;
  view?: string;
  page?: string;
}

const PAGE_SIZE = 1000;
const STATUS_VARIANT: Record<string, 'success' | 'teal' | 'warning' | 'danger'> = {
  present: 'success',
  work_from_home: 'teal',
  leave: 'warning',
  absent: 'danger',
};

const fmtHours = (h: number) => (h > 0 ? `${h.toFixed(1)} h` : '—');

/** Attendance report for admins and for team members who hold the "view all attendance" permission. */
export default async function AttendanceReportPage({ searchParams: searchParamsPromise }: { searchParams: Promise<SearchParams> }, rolePrefix: string) {
  const searchParams = await searchParamsPromise;
  const me = await requireRole(['admin', 'team']);
  await requireCapabilityOrRedirect(me, 'attendance.view_all');

  const today = todayIST();
  const range = resolveRange(searchParams, today);
  const view = searchParams.view === 'log' ? 'log' : 'summary';

  const [team, logs] = await Promise.all([
    listTeamUsers(),
    listAttendanceRange({ from: range.from, to: range.to }),
  ]);

  const members = team.map((m: { id: string; full_name: string | null; email: string }) => ({ id: m.id, name: m.full_name || m.email }));
  const memberFilter = searchParams.member;
  const statusFilter = searchParams.status;

  const scopedMembers = memberFilter ? members.filter((m) => m.id === memberFilter) : members;
  const scopedLogs = memberFilter ? logs.filter((l) => l.user_id === memberFilter) : logs;
  const { members: summary, totals } = summariseAttendance(scopedMembers, scopedLogs, range, today);

  const logRows = (statusFilter ? scopedLogs.filter((l) => l.status === statusFilter) : scopedLogs);
  const page = Math.max(1, parseInt(searchParams.page ?? '1', 10) || 1);
  const pages = Math.max(1, Math.ceil(logRows.length / PAGE_SIZE));
  const pageRows = logRows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const hrefFor = (p: number) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries(searchParams)) if (v && k !== 'page') u.set(k, v);
    u.set('page', String(p));
    return `?${u.toString()}`;
  };
  const viewHref = (v: 'summary' | 'log') => {
    const u = new URLSearchParams();
    for (const [k, val] of Object.entries(searchParams)) if (val && k !== 'page' && k !== 'view') u.set(k, val);
    u.set('view', v);
    return `?${u.toString()}`;
  };

  // Clicking a name in the summary opens that person's daily log, keeping the date range.
  const memberLogHref = (userId: string) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries(searchParams)) if (v && k !== 'page' && k !== 'view' && k !== 'member' && k !== 'status') u.set(k, v);
    u.set('member', userId);
    u.set('view', 'log');
    return `?${u.toString()}`;
  };

  const selects: FilterSelect[] = [
    { key: 'member', label: 'Team member', allLabel: 'All members', options: members.map((m) => ({ value: m.id, label: m.name })).sort((a, b) => a.label.localeCompare(b.label)) },
  ];
  if (view === 'log') {
    selects.push({
      key: 'status', label: 'Status', allLabel: 'All statuses',
      options: Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label })),
    });
  }

  const exportSummary = summary.map((s) => ({
    Member: s.name,
    'Working days': s.working_days,
    Present: s.present,
    'Work from home': s.work_from_home,
    Leave: s.leave,
    Absent: s.absent,
    'Not marked': s.not_marked,
    'Attendance rate %': s.rate ?? '',
    'Average hours': s.avg_hours,
    'Total hours': s.total_hours,
  }));
  const exportLog = logRows.map((l) => {
    const h = hoursWorked(l.check_in_time, l.check_out_time);
    return {
      Date: l.attendance_date,
      Member: l.user_name,
      Status: STATUS_LABELS[l.status] ?? l.status,
      'Check in': l.check_in_time ? formatTimeIST(l.check_in_time) : '',
      'Check out': l.check_out_time ? formatTimeIST(l.check_out_time) : '',
      Hours: h !== null ? Math.round(h * 10) / 10 : '',
      'Leave type': l.leave_type ?? '',
      'Entered by admin': l.is_manually_created ? 'Yes' : '',
      Note: l.override_reason ?? '',
    };
  });

  const rangeLabel = formatRangeLabel(range.from, range.to);
  const tab = (v: 'summary' | 'log', label: string) => (
    <Link
      href={viewHref(v)}
      aria-current={view === v ? 'page' : undefined}
      className={cn(
        'rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
        view === v ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-900',
      )}
    >
      {label}
    </Link>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Attendance report"
        subtitle={`Who was in, away or unmarked, ${rangeLabel}.`}
        actions={
          <>
            <Button variant="ghost" size="sm" asChild>
              <Link href={`${rolePrefix}/attendance`}>Daily attendance</Link>
            </Button>
            <ReportExport
              datasets={[
                { label: 'Summary by member', filename: `attendance-summary_${range.from}_${range.to}`, sheetName: 'Summary', rows: exportSummary },
                { label: 'Daily log', filename: `attendance-log_${range.from}_${range.to}`, sheetName: 'Daily log', rows: exportLog },
              ]}
            />
          </>
        }
      />

      <ReportFilters from={range.from} to={range.to} preset={range.preset} selects={selects} />

      {range.clamped && (
        <p className="tff-note tff-pill-warn">
          That range was longer than 400 days, so it was shortened to end on {formatDateIST(range.to)}.
        </p>
      )}

      <div className="grid grid-cols-1 min-[480px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        <StatCard label="Attendance rate" value={totals.rate === null ? '—' : `${totals.rate}%`} icon={<Percent className="h-4 w-4" />} tone="zinc" />
        <StatCard label="Present days" value={totals.present} icon={<UserCheck className="h-4 w-4" />} tone="zinc" />
        <StatCard label="Work from home" value={totals.work_from_home} icon={<Home className="h-4 w-4" />} tone="zinc" />
        <StatCard label="Leave days" value={totals.leave} icon={<Palmtree className="h-4 w-4" />} tone="zinc" />
        <StatCard label="Absent days" value={totals.absent} icon={<UserX className="h-4 w-4" />} tone={totals.absent > 0 ? 'red' : 'zinc'} />
        <StatCard label="Not marked" value={totals.not_marked} icon={<CircleHelp className="h-4 w-4" />} tone={totals.not_marked > 0 ? 'amber' : 'zinc'} />
      </div>

      <div className="inline-flex items-center gap-1 rounded-xl bg-slate-100 p-1" role="navigation" aria-label="Report view">
        {tab('summary', 'Summary by member')}
        {tab('log', 'Daily log')}
      </div>

      {view === 'summary' ? (
        <section className="space-y-2" aria-label="Summary by member">
          {summary.length === 0 ? (
            <EmptyState title="No team members" body="There is nobody to report on." variant="clients" />
          ) : (
            <DataList id="report-attendance" label="Attendance by member" noun={{ one: 'person', many: 'people' }} start={{ sort: { columnId: 'name', dir: 'asc' } }}
              columns={[
                { id: 'name', label: 'Member', kind: 'text', width: 170, fixed: true, grow: true, group: false },
                { id: 'present', label: 'Present', kind: 'amount', width: 90, total: true },
                { id: 'wfh', label: 'Work from home', kind: 'amount', width: 125, total: true },
                { id: 'leave', label: 'Leave', kind: 'amount', width: 80, total: true },
                { id: 'absent', label: 'Absent', kind: 'amount', width: 85, total: true },
                { id: 'unmarked', label: 'Not marked', kind: 'amount', width: 100, total: true },
                { id: 'rate', label: 'Attendance rate', kind: 'amount', width: 175, hint: '%' },
                { id: 'average', label: 'Average day', kind: 'amount', width: 105, hint: 'hours' },
                { id: 'hours', label: 'Total hours', kind: 'amount', width: 105, hint: 'hours', total: true },
              ]}
              rows={summary.map((s) => ({
                id: s.user_id, href: memberLogHref(s.user_id),
                values: { name: s.name, present: s.present, wfh: s.work_from_home, leave: s.leave, absent: s.absent, unmarked: s.not_marked, rate: s.rate, average: s.avg_hours || null, hours: s.total_hours || null },
                cells: {
                  name: <Link href={memberLogHref(s.user_id)} className="block truncate font-medium text-slate-900 hover:text-teal-700" title="See this person's daily log">{s.name}</Link>,
                  ...(s.absent > 0 ? { absent: <span className="font-semibold text-red-600">{s.absent}</span> } : {}),
                  ...(s.not_marked > 0 ? { unmarked: <span className="font-semibold text-amber-600">{s.not_marked}</span> } : {}),
                  ...(s.rate !== null ? { rate: <span className="flex w-36 items-center gap-2"><span className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100"><span className={cn('block h-full rounded-full', s.rate >= 90 ? 'bg-green-500' : s.rate >= 70 ? 'bg-amber-500' : 'bg-red-500')} style={{ width: `${s.rate}%` }} /></span><span className="w-10 text-right">{s.rate}%</span></span> } : {}),
                  ...(s.avg_hours > 0 ? { average: <span>{fmtHours(s.avg_hours)}</span> } : {}),
                  ...(s.total_hours > 0 ? { hours: <span>{fmtHours(s.total_hours)}</span> } : {}),
                },
              }))} />
          )}
          <p className="text-xs text-slate-500">
            Everyone together: average day {fmtHours(totals.avg_hours)}. Working days are Monday to Saturday, counted up to today. Attendance rate is present plus work from home, out of working days that were not leave. Not marked means a working day with no record.
          </p>
        </section>
      ) : (
        <section className="space-y-2" aria-label="Daily log">
          {logRows.length === 0 ? (
            <EmptyState title="No attendance records" body="Nothing matches these filters. Try a wider date range or clear the filters." variant="document" />
          ) : (
            <>
              <DataList id="report-attendance-log" label="Daily log" noun={{ one: 'day', many: 'days' }} of={logRows.length} start={{ sort: { columnId: 'date', dir: 'desc' } }}
                columns={[
                  { id: 'date', label: 'Date', kind: 'date', width: 115, fixed: true, group: true },
                  { id: 'member', label: 'Member', kind: 'text', width: 160, grow: true },
                  { id: 'status', label: 'Status', kind: 'text', width: 140 },
                  { id: 'in', label: 'Check in', kind: 'text', width: 100 },
                  { id: 'out', label: 'Check out', kind: 'text', width: 100 },
                  { id: 'hours', label: 'Hours', kind: 'amount', width: 90, hint: 'hours', total: true },
                  { id: 'note', label: 'Note', kind: 'text', width: 240, grow: true },
                ]}
                rows={pageRows.map((l) => {
                  const h = hoursWorked(l.check_in_time, l.check_out_time);
                  const note = [l.is_manually_created && 'Entered by admin.', l.override_reason].filter(Boolean).join(' ') || null;
                  return {
                    id: l.id,
                    values: { date: l.attendance_date, member: l.user_name, status: STATUS_LABELS[l.status] ?? l.status, in: l.check_in_time ? formatTimeIST(l.check_in_time) : null, out: l.check_out_time ? formatTimeIST(l.check_out_time) : null, hours: h !== null ? Math.round(h * 10) / 10 : null, note },
                    // Times sort by the clock, not by the letters.
                    sorts: { in: l.check_in_time ? new Date(l.check_in_time).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata' }) : null, out: l.check_out_time ? new Date(l.check_out_time).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata' }) : null },
                    cells: { status: <Badge variant={STATUS_VARIANT[l.status] ?? 'default'}>{STATUS_LABELS[l.status] ?? l.status}</Badge>, ...(note ? { note: <FullText text={note} /> } : {}) },
                  };
                })} />
              <Pager page={page} pages={pages} total={logRows.length} pageSize={PAGE_SIZE} hrefFor={hrefFor} />
            </>
          )}
        </section>
      )}
    </div>
  );
}
