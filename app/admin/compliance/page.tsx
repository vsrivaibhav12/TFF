import { Pill } from '@/components/ui/pill';
import Link from 'next/link';
import { CalendarPlus, CheckCircle2, CircleAlert, Play, CalendarClock, ChevronLeft, ChevronRight } from 'lucide-react';
import { ServiceTile } from '@/components/ui/service-tile';
import { OverviewList } from '@/components/compliance/overview-list';
import { ComplianceTabs } from '@/components/compliance/compliance-tabs';
import { requireRole } from '@/lib/auth/require-role';
import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { StatCard } from '@/components/ui/stat-card';
import EmptyState from '@/components/sophistication/empty-state';
import { listLinkedComplianceClients, listOverviewTasks } from '@/lib/repositories/compliance-tasks';
import { isMonthKey, monthKeyOf, periodBounds, periodLabel, periodStep, shiftMonth, type ProgressView } from '@/lib/services/compliance-progress';
import { buildClientRows, buildFilings, totalsOf, type StatusKey } from '@/lib/services/compliance-overview';
import { cn, formatDateIST, todayIST } from '@/lib/utils';

export const dynamic = 'force-dynamic';

type Params = { w?: string; m?: string; f?: string; s?: string };

const FILTERS: Array<{ key: string; label: string }> = [
  { key: '', label: 'Needs action' },
  { key: 'all', label: 'Everything' },
  { key: 'overdue', label: 'Overdue' },
  { key: 'missing', label: 'No task yet' },
  { key: 'open', label: 'In progress' },
  { key: 'done', label: 'Done' },
];

function tier(pct: number) {
  return pct >= 90 ? 'tff-pill-good' : pct >= 75 ? 'tff-pill-warn' : 'tff-pill-bad';
}
function matches(status: StatusKey, filter: string) {
  if (filter === 'all') return true;
  if (filter === '') return status === 'overdue' || status === 'missing' || status === 'waiting';
  if (filter === 'open') return status === 'in_progress' || status === 'not_started' || status === 'waiting';
  return status === filter;
}

export default async function AdminCompliancePage({ searchParams: searchParamsPromise }: { searchParams?: Promise<Params> }) {
  const searchParams = await searchParamsPromise;
  await requireRole('admin');
  const todayIso = todayIST();
  const currentMonth = monthKeyOf(todayIso);
  const view: ProgressView = searchParams?.w === 'quarter' || searchParams?.w === 'year' ? searchParams.w : 'month';
  const monthKey = isMonthKey(searchParams?.m) ? searchParams!.m! : currentMonth;
  const bounds = periodBounds(view, monthKey);
  const step = periodStep(view);

  const [tasks, linked] = await Promise.all([listOverviewTasks(bounds.from, bounds.to), listLinkedComplianceClients()]);
  const filings = buildFilings(tasks, linked, view, todayIso);
  const totals = totalsOf(filings);

  const selected = filings.find((f) => f.id === searchParams?.f) ?? null;
  const filter = searchParams?.s ?? '';
  const allRows = buildClientRows(tasks, filings, todayIso, selected?.id ?? null);
  const filterCounts = Object.fromEntries(FILTERS.map((f) => [f.key, allRows.filter((r) => matches(r.status, f.key)).length]));
  const rows = allRows.filter((r) => matches(r.status, filter));

  const href = (o: Partial<Params>) => {
    const next: Params = { w: view === 'month' ? undefined : view, m: monthKey === currentMonth ? undefined : monthKey, f: selected?.id, s: filter || undefined, ...o };
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(next)) if (v) qs.set(k, v);
    const s = qs.toString();
    return s ? `/admin/compliance?${s}` : '/admin/compliance';
  };
  const monthParam = (delta: number) => {
    const m = shiftMonth(monthKey, delta);
    return m === currentMonth ? undefined : m;
  };
  const navBtn = 'h-9 w-9 inline-flex items-center justify-center rounded-[10px] border border-[#DCDFE5] bg-white text-slate-600 hover:bg-slate-50';

  return (
    <div className="space-y-5">
      <PageHeader
        title="Compliance"
        subtitle="Where every filing stands, and which clients still need work. Counts come from tasks, however they were created."
        showBreadcrumbs={false}
        actions={
          <>
            <Link href="/admin/compliance/create-tasks">
              <Button size="sm" data-testid="create-deadline-tasks-link"><CalendarClock className="h-4 w-4" /> Create tasks for a deadline</Button>
            </Link>
          </>
        }
      />

      <ComplianceTabs active="overview" />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="tff-tabs">
            {(['month', 'quarter', 'year'] as const).map((v) => (
              <Link key={v} href={href({ w: v === 'month' ? undefined : v, f: undefined, s: undefined })} aria-current={view === v ? 'true' : undefined} className="tff-tab">
                {v === 'month' ? 'Month' : v === 'quarter' ? 'Quarter' : 'Financial year'}
              </Link>
            ))}
          </div>
          <Link href={href({ m: monthParam(-step), f: undefined, s: undefined })} aria-label="Previous period" className={navBtn}><ChevronLeft className="h-4 w-4" /></Link>
          <span className="min-w-[9rem] text-center text-sm font-semibold text-slate-900">{periodLabel(view, monthKey)}</span>
          <Link href={href({ m: monthParam(step), f: undefined, s: undefined })} aria-label="Next period" className={navBtn}><ChevronRight className="h-4 w-4" /></Link>
          {monthKey !== currentMonth && <Link href={href({ m: undefined, f: undefined, s: undefined })} className="text-sm font-medium text-teal-700 hover:underline">Today</Link>}
        </div>
        <span className="text-xs text-slate-500">Filings due {formatDateIST(bounds.from)} to {formatDateIST(bounds.to)}</span>
      </div>

      {filings.length === 0 ? (
        <EmptyState
          variant="chart"
          title="No compliance work in this period"
          body="Tasks appear here when their sub-service is marked as a compliance item. Mark GSTR-1, GSTR-3B, TDS and similar services in the Services screen, or pick another period."
          actionHref="/admin/services"
          actionLabel="Open services"
        />
      ) : (
        <>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(45%,220px),1fr))] gap-4">
            <StatCard label="Completed" value={`${totals.pct}%`} hint={`${totals.done.toLocaleString('en-IN')} of ${totals.expected.toLocaleString('en-IN')} filings`} icon={<CheckCircle2 />} />
            <StatCard label="In progress" value={totals.inProgress} hint="Started or waiting on a client" icon={<Play />} />
            <StatCard label="Overdue" value={totals.overdue} hint="Past the due date or stuck" icon={<CircleAlert />} tone="red" />
            <StatCard label="No task yet" value={totals.missing} hint="Linked clients without a task" icon={<CalendarPlus />} tone="amber" />
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="tff-section-title">Filings</h2>
              {selected && <Link href={href({ f: undefined, s: undefined })} className="text-sm font-medium text-teal-700 hover:underline">Show all filings</Link>}
            </div>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-3">
              {filings.map((f) => (
                <Link
                  key={f.id}
                  href={href({ f: selected?.id === f.id ? undefined : f.id, s: undefined })}
                  aria-current={selected?.id === f.id ? 'true' : undefined}
                  className={cn('tff-card p-4 block transition-all hover:-translate-y-0.5', selected?.id === f.id && 'border-teal-600 ring-1 ring-teal-600')}
                >
                  <div className="flex items-start justify-between gap-3">
                    <ServiceTile name={f.name} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-slate-900">{f.name}</div>
                      <div className="mt-0.5 text-xs text-slate-500 tabular-nums">{f.done.toLocaleString('en-IN')} of {f.expected.toLocaleString('en-IN')} done</div>
                    </div>
                    <span className={cn('tff-pill min-w-[3.25rem] justify-center', tier(f.pct))}>{f.pct}%</span>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {f.overdue > 0 && <Pill tone="bad">{f.overdue} overdue</Pill>}
                    {(f.missing ?? 0) > 0 && <Pill tone="info">{f.missing} no task yet</Pill>}
                    {f.waiting > 0 && <Pill tone="warn">{f.waiting} waiting</Pill>}
                    {f.inProgress + f.notStarted > 0 && <Pill tone="mute">{f.inProgress + f.notStarted} open</Pill>}
                    {f.overdue + (f.missing ?? 0) + f.waiting + f.inProgress + f.notStarted === 0 && <Pill tone="good">All done</Pill>}
                  </div>
                </Link>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h3 className="tff-section-title">{selected ? selected.name : 'All filings'}</h3>
                <p className="text-xs text-slate-500">
                  {selected && selected.missing === null
                    ? 'Clients without a task are listed only when the period matches how often this filing is due. Pick its own period to see them.'
                    : 'Clients that need action come first.'}
                </p>
              </div>
              <div className="tff-tabs" role="group" aria-label="Filter by status">
                {FILTERS.map((f) => (
                  <Link
                    key={f.key}
                    href={href({ s: f.key || undefined })}
                    aria-current={filter === f.key ? 'true' : undefined}
                    className="tff-tab"
                  >
                    {f.label}
                    <span className="tff-pill tff-pill-mute">{filterCounts[f.key]}</span>
                  </Link>
                ))}
              </div>
            </div>

            <OverviewList rows={rows} empty={filter === '' ? 'Nothing needs action here. Choose Everything to see every client.' : 'No clients match this filter.'} />
            {allRows.some((r) => r.status === 'missing') && <p className="text-right text-xs"><Link href="/admin/compliance/create-tasks" className="font-medium text-teal-700 hover:underline">Create the missing tasks</Link></p>}
          </div>
        </>
      )}
    </div>
  );
}
