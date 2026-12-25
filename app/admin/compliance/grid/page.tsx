import Link from 'next/link';
import { CalendarClock, ChevronLeft, ChevronRight } from 'lucide-react';
import { requireRole } from '@/lib/auth/require-role';
import { createClient } from '@/lib/supabase/server';
import { listFilingTasks, listLinkedComplianceClients } from '@/lib/repositories/compliance-tasks';
import { getRulesForSubService, getSubServiceForDeadline, listDeadlineClientsDirect } from '@/lib/repositories/deadlines';
import { buildDeadlinePlan } from '@/lib/services/deadline-plan';
import { buildGrid, columnProgress, gridColumns, needsAction, taskPeriodKey, trackingStart } from '@/lib/services/period-grid';
import { rowKey, taskKeyer } from '@/lib/services/gst-registrations';
import { fyLabel, fyStartYear, parsePeriodKey, resolveTaskPeriodType, subServicePeriodType, type PeriodType } from '@/lib/periods';
import { PeriodGridList } from '@/components/compliance/period-grid-list';
import { ComplianceTabs } from '@/components/compliance/compliance-tabs';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { ServiceTile } from '@/components/ui/service-tile';
import EmptyState from '@/components/sophistication/empty-state';
import { cn, todayIST } from '@/lib/utils';

export const dynamic = 'force-dynamic';

type Params = { f?: string; filers?: string; fy?: string; gaps?: string };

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

  const onlyGaps = sp.gaps === '1';
  const shown = onlyGaps ? rows.filter(needsAction) : rows;

  const href = (o: Partial<Params>) => {
    const next: Params = { f: chosen.id, filers: byGst && type === 'quarterly' ? 'quarterly' : undefined, fy: fy === thisFy ? undefined : String(fy), gaps: onlyGaps ? '1' : undefined, ...o };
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
      </div>

      <PeriodGridList key={`${sub.id}-${type}-${fy}`} rows={shown} columns={columns} progress={columns.map((_, i) => columnProgress(rows, i))} subServiceId={sub.id} empty={rows.length === 0 ? 'No client files this for the periods shown.' : 'Nothing needs action. Choose All clients to see everyone.'} />
      {guessed > 0 && <p className="text-xs text-slate-500">{guessed.toLocaleString('en-IN')} older {guessed === 1 ? 'task has' : 'tasks have'} no period recorded, so {guessed === 1 ? 'it is' : 'they are'} placed by due date.</p>}
    </div>
  );
}
