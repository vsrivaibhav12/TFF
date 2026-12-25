import Link from 'next/link';
import { Info, Pencil, Plus } from 'lucide-react';
import { requireRole } from '@/lib/auth/require-role';
import { hasCapability, requireCapabilityOrRedirect } from '@/lib/auth/require-capability';
import { createClient } from '@/lib/supabase/server';
import { getSubServiceForDeadline } from '@/lib/repositories/deadlines';
import { listSheetViews, readClock } from '@/lib/repositories/sheet-views';
import { listNotNeeded, listTrackers } from '@/lib/repositories/trackers';
import { subServicePeriodType } from '@/lib/periods';
import { normalizeLayout } from '@/lib/services/sheet/layout';
import { TRACKER_LAYOUT } from '@/lib/services/tracker-sheet';
import { clientsWithoutTask, loadTrackerRows } from '@/lib/services/tracker-page';
import { filterRows, sortRows, stageCounts, trackerPeriods, inView, VIEWS, type View } from '@/lib/services/tracker-view';
import { ClientLists } from '@/components/trackers/client-lists';
import { TrackerFilters } from '@/components/trackers/tracker-filters';
import { OnComputer } from '@/components/sheet/OnComputer';
import { TrackerSheetLoader } from '@/components/trackers/TrackerSheetLoader';
import EmptyState from '@/components/sophistication/empty-state';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { ViewTabs } from '@/components/ui/view-tabs';
import { todayIST } from '@/lib/utils';

export type TrackerParams = Promise<Record<string, string | string[] | undefined>>;

export default async function TrackersPage({ searchParams, base }: { searchParams: TrackerParams; base: '/admin' | '/team' }) {
  const me = await requireRole(['admin', 'team']);
  await requireCapabilityOrRedirect(me, ['tasks.view', 'tasks.create', 'tasks.edit', 'tasks.assign', 'tasks.complete', 'tasks.delete']);
  const isAdmin = me.role === 'admin';
  const raw = await searchParams;
  const param = (k: string) => { const v = raw[k]; return (Array.isArray(v) ? v[0] : v)?.trim() ?? ''; };

  const trackers = await listTrackers();
  const setUp = isAdmin && <Button size="sm" variant="outline" asChild><Link href="/admin/trackers/new"><Plus className="h-4 w-4" /> Set up a tracker</Link></Button>;
  if (!trackers || trackers.length === 0) {
    return (
      <div className="space-y-5">
        <PageHeader title="Trackers" subtitle="One table for each service: who has done what for every client." showBreadcrumbs={false} actions={trackers && setUp} />
        {trackers === null
          ? <p className="tff-note tff-pill-warn"><Info className="h-4 w-4 shrink-0" /> Trackers start working once the tracker database update is applied.</p>
          : <EmptyState variant="chart" title="No trackers yet" body={isAdmin ? 'Choose a service, pick its stages and columns, and publish. Its tasks then appear here as a table.' : 'An admin has not set up a tracker yet.'} {...(isAdmin && { actionHref: '/admin/trackers/new', actionLabel: 'Set up a tracker' })} />}
      </div>
    );
  }

  const tracker = trackers.find((t) => t.sub_service_id === param('service')) ?? trackers[0];
  const id = tracker.sub_service_id;
  const today = todayIST();
  const sub = await getSubServiceForDeadline(createClient(), id);
  const { types, options, start } = trackerPeriods(sub ? subServicePeriodType(sub) : 'none', today);
  const period = types.includes('none') ? 'all' : options.some((o) => o.key === param('period')) || param('period') === 'all' ? param('period') : start ?? 'all';
  const viewer = { id: me.id, isAdmin };
  const readAt = readClock();
  const [data, canFill, canSign, canCreate, views] = await Promise.all([
    loadTrackerRows(id, period, viewer), hasCapability(me, ['tasks.edit', 'tasks.complete']), hasCapability(me, 'tasks.complete'), hasCapability(me, 'compliance.generate_tasks'), listSheetViews(`tracker:${id}`),
  ]);
  if (!data) return <EmptyState variant="chart" title="This tracker could not be opened" body="The service may have been removed." />;
  const [missing, notNeeded] = await Promise.all([
    canCreate ? clientsWithoutTask(id, period, types, data.rows) : Promise.resolve([]), listNotNeeded(id),
  ]);

  const view = VIEWS.find((v) => v.key === param('view'))?.key ?? 'open';
  const filters = { person: param('person'), stage: param('stage') };
  const matching = filterRows(data.rows, { view: 'all', ...filters });
  const rows = sortRows(filterRows(matching, { view }));
  const counts = stageCounts(matching, data.items);
  const stages = data.items.flatMap((i) => (i.type === 'stage' && !i.hidden ? [{ id: i.id, name: i.name }] : []));
  const names = new Map(Object.entries(data.people));
  const href = (v: View) => `${base}/trackers?${new URLSearchParams({ service: id, period, view: v, ...Object.fromEntries(Object.entries(filters).filter(([, x]) => x)) })}`;
  const tone = { late: 'danger', waiting: 'warning' } as Partial<Record<View, 'danger' | 'warning'>>;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Trackers" subtitle="Type in a cell to fill it in, or choose Sign off. The same work shows on each task." showBreadcrumbs={false}
        actions={isAdmin && <>{setUp}<Button size="sm" variant="outline" asChild><Link href={`/admin/trackers/${id}/edit`}><Pencil className="h-4 w-4" /> Edit tracker</Link></Button></>}
      />
      <TrackerFilters
        base={base} service={id} period={period} view={view} filters={filters} periods={types.includes('none') ? [] : options}
        services={trackers.map((t) => ({ id: t.sub_service_id, name: t.name }))}
        people={[...new Map(data.rows.flatMap((r) => (r.ownerId ? [[r.ownerId, r.owner] as const] : []))).entries()].map(([pid, name]) => ({ id: pid, name })).sort((a, b) => a.name.localeCompare(b.name))}
        stages={stages}
      />
      <ViewTabs tabs={VIEWS.map((v) => ({ key: v.key, label: v.label, href: href(v.key), active: v.key === view, count: matching.filter((r) => inView(r, v.key)).length, tone: tone[v.key] }))} />
      {stages.length > 0 && matching.length > 0 && (
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">{stages.map((x) => <span key={x.id}>{x.name} <span className="tabular-nums text-slate-900">{counts[x.id]?.signed ?? 0} of {counts[x.id]?.needed ?? 0}</span></span>)}</p>
      )}
      <OnComputer href={`${base}/tasks`} label="Open the tasks list instead. Stages can be signed on each task">
        <TrackerSheetLoader key={id} rows={rows} readAt={readAt} items={data.items.filter((i) => !i.hidden)} columns={[...data.columns.values()]} people={data.people}
          views={views.map((v) => ({ ...v, owner_name: names.get(v.owner_id) ?? null, layout: normalizeLayout(v.layout, TRACKER_LAYOUT) }))}
          canFill={canFill} canSign={canSign} isAdmin={isAdmin} meId={me.id} today={today} subServiceId={id} service={tracker.name} />
      </OnComputer>
      <ClientLists missing={missing} notNeeded={notNeeded} isAdmin={isAdmin} subServiceId={id} createHref={`${base}/compliance/create-tasks`} />
    </div>
  );
}
