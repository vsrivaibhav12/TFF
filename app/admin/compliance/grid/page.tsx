import Link from 'next/link';
import { CalendarClock, Check, ChevronLeft, ChevronRight, CircleAlert, Hourglass, Minus, Pause, Play, Plus, type LucideIcon } from 'lucide-react';
import { requireRole } from '@/lib/auth/require-role';
import { createClient } from '@/lib/supabase/server';
import { listFilingTasks, listLinkedComplianceClients } from '@/lib/repositories/compliance-tasks';
import { getRulesForSubService, getSubServiceForDeadline, listDeadlineClientsDirect } from '@/lib/repositories/deadlines';
import { buildDeadlinePlan } from '@/lib/services/deadline-plan';
import { buildGrid, columnProgress, gridColumns, GRID_LABEL, needsAction, taskPeriodKey, trackingStart, type GridCell, type GridStatus } from '@/lib/services/period-grid';
import { clientOfKey, rowKey, taskKeyer } from '@/lib/services/gst-registrations';
import { fyLabel, fyStartYear, parsePeriodKey, resolveTaskPeriodType, subServicePeriodType, type PeriodType } from '@/lib/periods';
import { ComplianceTabs } from '@/components/compliance/compliance-tabs';
import { DockLink } from '@/components/shell/dock-link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { ServiceTile } from '@/components/ui/service-tile';
import EmptyState from '@/components/sophistication/empty-state';
import { cn, formatDateIST, todayIST } from '@/lib/utils';

export const dynamic = 'force-dynamic';

type Params = { f?: string; filers?: string; fy?: string; q?: string; gaps?: string; page?: string };
const PAGE_SIZE = 50;

const LOOK: Partial<Record<GridStatus, { icon: LucideIcon; cls: string }>> = {
  done: { icon: Check, cls: 'tff-pill-good' },
  overdue: { icon: CircleAlert, cls: 'tff-pill-bad' },
  stuck: { icon: Pause, cls: 'tff-pill-info' },
  waiting: { icon: Hourglass, cls: 'tff-pill-warn' },
  in_progress: { icon: Play, cls: 'tff-pill-accent' },
  not_started: { icon: Minus, cls: 'tff-pill-mute' },
  missing: { icon: Plus, cls: 'border border-dashed border-slate-300 text-slate-500' },
};
const LEGEND: GridStatus[] = ['done', 'in_progress', 'not_started', 'waiting', 'stuck', 'overdue', 'missing'];
const CELL = 'inline-flex h-[34px] w-[34px] items-center justify-center rounded-[9px]';

function Cell({ cell, client, period, createHref }: { cell: GridCell; client: string; period: string; createHref: string }) {
  const look = LOOK[cell.status];
  if (!look) return <span className={cn(CELL, 'text-slate-300')} aria-label={GRID_LABEL[cell.status]}><span aria-hidden="true">·</span></span>;
  const Icon = look.icon;
  const words = [`${client}, ${period}: ${GRID_LABEL[cell.status]}`, cell.due && `due ${formatDateIST(cell.due)}`, cell.owner].filter(Boolean).join(', ');
  const cls = cn(CELL, look.cls, 'transition-transform hover:-translate-y-0.5 hover:shadow-card');
  if (cell.taskId) return <DockLink item={{ type: 'task', id: cell.taskId }} href={`/admin/tasks/${cell.taskId}`} className={cls}><Icon className="h-4 w-4" aria-hidden="true" /><span className="sr-only">{words}</span></DockLink>;
  return <Link href={createHref} prefetch={false} className={cls} title={`Create the task for ${client}`}><Icon className="h-4 w-4" aria-hidden="true" /><span className="sr-only">{words}. Create it</span></Link>;
}

export default async function PeriodGridPage({ searchParams: searchParamsPromise }: { searchParams?: Promise<Params> }) {
  const searchParams = await searchParamsPromise;
  await requireRole('admin');
  const sp = searchParams ?? {};
  const today = todayIST();
  const [y, m] = today.split('-').map(Number);
  const thisFy = fyStartYear(y, m);

  // The filings with clients, most clients first.
  const filings = new Map<string, { id: string; name: string; periodType: string | null; clients: number }>();
  const counted = new Set<string>();
  for (const l of await listLinkedComplianceClients()) {
    if (!l.period_type || l.period_type === 'none') continue;
    const f = filings.get(l.sub_service_id) ?? { id: l.sub_service_id, name: l.sub_service_name, periodType: l.period_type, clients: 0 };
    if (!counted.has(`${f.id}|${l.client_id}`)) f.clients += 1;
    counted.add(`${f.id}|${l.client_id}`);
    filings.set(f.id, f);
  }
  const list = [...filings.values()].sort((a, b) => b.clients - a.clients || a.name.localeCompare(b.name));
  const chosen = (sp.f && filings.get(sp.f)) || list[0];

  const header = (
    <>
      <PageHeader
        title="Compliance"
        subtitle="One filing at a time: every client, every period. Click a square to open its task, or a plus to create it."
        showBreadcrumbs={false}
        actions={<Button size="sm" asChild><Link href="/admin/compliance/create-tasks"><CalendarClock className="h-4 w-4" /> Create tasks for a deadline</Link></Button>}
      />
      <ComplianceTabs active="grid" />
    </>
  );
  const sb = createClient();
  const sub = chosen ? await getSubServiceForDeadline(sb, chosen.id) : null;
  if (!chosen || !sub) {
    return <div className="space-y-5">{header}<EmptyState variant="chart" title="No filings to show yet" body="Mark a service as a compliance item, give it a period and link clients to it. It then appears here." actionHref="/admin/services" actionLabel="Open services" /></div>;
  }

  const declared = subServicePeriodType(sub);
  const byGst = declared === 'gst_frequency';
  const type = (byGst ? (sp.filers === 'quarterly' ? 'quarterly' : 'monthly') : declared) as Exclude<PeriodType, 'none'>;
  const fy = /^\d{4}$/.test(sp.fy ?? '') ? Number(sp.fy) : thisFy;
  const columns = gridColumns(type, fy, today);

  const [clients, rules, allTasks] = await Promise.all([
    listDeadlineClientsDirect(sb, sub.id, columns[0].key), getRulesForSubService(sb, sub.id), listFilingTasks(sub.id),
  ]);
  const filers = new Map(clients.map((c) => [c.client_id, resolveTaskPeriodType(declared, c.gst_filing_frequency)]));
  // A service filed for each GST registration has a row for each, so rows go by filing row and not by client.
  const keyOf = taskKeyer(clients);
  let guessed = 0;
  const tasks = allTasks.flatMap((t) => {
    // A task with no usable period belongs to the view its client files under, not to both.
    const exact = !!t.periodKey && parsePeriodKey(t.periodKey)?.type === type;
    if (!exact && byGst && filers.get(t.clientId) !== type) return [];
    const p = taskPeriodKey(type, t.periodKey, t.dueDate);
    if (!p) return [];
    if (p.guessed && columns.some((c) => c.key === p.key)) guessed += 1;
    return [{ ...t, clientId: keyOf({ client_id: t.clientId, gst_registration_id: t.registrationId }), periodKey: p.key }];
  });
  // The same test the create screen uses, so a plus here is always a task that can be created there.
  const needed = new Set<string>();
  for (const col of columns) {
    const planned = buildDeadlinePlan({ subService: sub, periodKey: col.key, rules, clients: clients.map((c) => ({ ...c, existing_task_id: null })) });
    if (planned.ok) for (const c of planned.plan.clients) if (c.status === 'ready') needed.add(`${rowKey(c.client_id, c.registration_id)}|${col.key}`);
  }
  const withTask = new Set(tasks.filter((t) => columns.some((c) => c.key === t.periodKey)).map((t) => t.clientId));
  const rows = buildGrid({
    columns, tasks, todayIso: today,
    clients: clients.map((c) => ({ id: rowKey(c.client_id, c.registration_id), name: c.business_name, group: c.group_name })).filter((c) => withTask.has(c.id) || columns.some((col) => needed.has(`${c.id}|${col.key}`))),
    needs: (id, key) => needed.has(`${id}|${key}`),
    firstKey: trackingStart(tasks),
  });

  const q = (sp.q ?? '').trim().toLowerCase();
  const onlyGaps = sp.gaps === '1';
  const filtered = rows.filter((r) => (!q || r.name.toLowerCase().includes(q) || (r.group ?? '').toLowerCase().includes(q)) && (!onlyGaps || needsAction(r)));
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Number(sp.page) || 1));
  const shown = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const href = (o: Partial<Params>) => {
    const next: Params = { f: chosen.id, filers: byGst && type === 'quarterly' ? 'quarterly' : undefined, fy: fy === thisFy ? undefined : String(fy), q: sp.q || undefined, gaps: onlyGaps ? '1' : undefined, ...o };
    const qs = new URLSearchParams(Object.entries(next).filter((e): e is [string, string] => !!e[1]));
    return `/admin/compliance/grid?${qs}`;
  };
  const navBtn = 'inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-[#DCDFE5] bg-white text-slate-600 hover:bg-slate-50';

  return (
    <div className="space-y-5">
      {header}

      <nav aria-label="Filing" className="flex flex-wrap gap-2">
        {list.map((f) => (
          <Link key={f.id} href={href({ f: f.id, filers: undefined })} aria-current={f.id === chosen.id ? 'true' : undefined} className={cn('tff-card inline-flex items-center gap-2 px-2.5 py-1.5 text-[13px] font-medium text-slate-700', f.id === chosen.id && 'border-teal-600 text-slate-900 ring-1 ring-teal-600')}>
            <ServiceTile name={f.name} size="sm" />{f.name}<span className="text-xs tabular-nums text-slate-500">{f.clients}</span>
          </Link>
        ))}
      </nav>

      <div className="flex flex-wrap items-center gap-3">
        <Link href={href({ fy: String(fy - 1) })} aria-label="Previous financial year" className={navBtn}><ChevronLeft className="h-4 w-4" /></Link>
        <span className="min-w-[6.5rem] text-center text-sm font-semibold text-slate-900">{type === 'yearly' ? `To ${fyLabel(fy)}` : fyLabel(fy)}</span>
        <Link href={href({ fy: fy + 1 === thisFy ? undefined : String(fy + 1) })} aria-label="Next financial year" className={navBtn}><ChevronRight className="h-4 w-4" /></Link>
        {byGst && (
          <nav className="tff-tabs" aria-label="Clients that file">
            <Link href={href({ filers: undefined })} className="tff-tab" aria-current={type === 'monthly' ? 'true' : undefined}>Monthly filers</Link>
            <Link href={href({ filers: 'quarterly' })} className="tff-tab" aria-current={type === 'quarterly' ? 'true' : undefined}>Quarterly filers</Link>
          </nav>
        )}
        <nav className="tff-tabs" aria-label="Which clients">
          <Link href={href({ gaps: undefined })} className="tff-tab" aria-current={!onlyGaps ? 'true' : undefined}>All clients</Link>
          <Link href={href({ gaps: '1' })} className="tff-tab" aria-current={onlyGaps ? 'true' : undefined}>Needs action <span className="tff-pill tff-pill-mute">{rows.filter(needsAction).length}</span></Link>
        </nav>
        <form action="/admin/compliance/grid" className="ml-auto flex gap-2">
          <input type="hidden" name="f" value={chosen.id} />
          {type === 'quarterly' && byGst && <input type="hidden" name="filers" value="quarterly" />}
          {fy !== thisFy && <input type="hidden" name="fy" value={fy} />}
          {onlyGaps && <input type="hidden" name="gaps" value="1" />}
          <Input name="q" defaultValue={sp.q ?? ''} placeholder="Search client or group" aria-label="Search client or group" className="w-56" />
          <Button type="submit" variant="outline">Search</Button>
        </form>
      </div>

      <div className="tff-card overflow-hidden">
        {shown.length === 0 ? (
          <p className="px-5 py-12 text-center text-sm text-slate-500">{rows.length === 0 ? 'No client files this for the periods shown.' : 'No client matches. Clear the search or choose All clients.'}</p>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className="sticky left-0 z-10 min-w-[12rem] bg-white px-4 py-3 text-left align-bottom text-xs font-medium text-slate-500">Client</th>
                  {columns.map((c, i) => {
                    const p = columnProgress(filtered, i);
                    const pct = p ? Math.round((p.done / p.of) * 100) : null;
                    return (
                      <th key={c.key} scope="col" className={cn('min-w-[3.5rem] px-1.5 py-3 text-center text-xs font-medium', c.current ? 'bg-[#EEF9F7] text-[#0B6B62]' : 'text-slate-600')}>
                        <span className="block">{c.label}</span>
                        <span className="mt-1 block text-[11px] font-normal tabular-nums text-slate-500" title={p ? `${p.done} of ${p.of} done` : undefined}>{pct === null ? '\u00a0' : `${pct}%`}</span>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.clientId} className="tff-row group">
                    <th scope="row" className="sticky left-0 z-10 max-w-[16rem] bg-white px-4 py-1.5 text-left font-normal group-hover:bg-[#F8FBFB]">
                      <DockLink item={{ type: 'client', id: clientOfKey(r.clientId) }} href={`/admin/clients/${clientOfKey(r.clientId)}`} className="block truncate text-[13px] font-medium text-slate-900 hover:text-teal-700">{r.name}</DockLink>
                      {r.group && <span className="block truncate text-xs text-slate-500">{r.group}</span>}
                    </th>
                    {r.cells.map((cell, i) => (
                      <td key={columns[i].key} className={cn('px-1.5 py-1.5 text-center', columns[i].current && 'bg-[#EEF9F7]/60')}>
                        <Cell cell={cell} client={r.name} period={columns[i].label} createHref={`/admin/compliance/create-tasks?sub=${sub.id}&period=${columns[i].key}&client=${r.clientId}`} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E8EAEE] px-4 py-3 text-xs text-slate-500">
          <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5" aria-label="What the squares mean">
            {LEGEND.map((s) => {
              const look = LOOK[s]!;
              const Icon = look.icon;
              return <li key={s} className="inline-flex items-center gap-1.5"><span className={cn('inline-flex h-5 w-5 items-center justify-center rounded-md', look.cls)}><Icon className="h-3 w-3" aria-hidden="true" /></span>{GRID_LABEL[s]}</li>;
            })}
          </ul>
          <span className="flex items-center gap-3 tabular-nums">
            {filtered.length.toLocaleString('en-IN')} {filtered.some((r) => r.clientId.includes(':')) ? 'rows' : filtered.length === 1 ? 'client' : 'clients'}
            {pages > 1 && <>
              {page > 1 && <Link href={href({ page: String(page - 1) })} className="font-medium text-teal-700 hover:underline">Previous</Link>}
              <span>Page {page} of {pages}</span>
              {page < pages && <Link href={href({ page: String(page + 1) })} className="font-medium text-teal-700 hover:underline">Next</Link>}
            </>}
          </span>
        </div>
      </div>
      {guessed > 0 && <p className="text-xs text-slate-500">{guessed.toLocaleString('en-IN')} older {guessed === 1 ? 'task has' : 'tasks have'} no period recorded, so {guessed === 1 ? 'it is' : 'they are'} placed by due date.</p>}
    </div>
  );
}
