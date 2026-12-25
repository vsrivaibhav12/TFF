'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { ListChecks, Pencil, Plus, Users } from 'lucide-react';
import { DataList, type ListRow } from '@/components/list/DataList';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Pill } from '@/components/ui/pill';
import { ServiceTile } from '@/components/ui/service-tile';
import { useRolePrefix } from '@/lib/hooks/use-role-prefix';
import { subServicePeriodType } from '@/lib/periods';
import type { ListColumn, ListStart } from '@/lib/services/list-layout';
import ServiceDialog from './service-dialog';
import SubServiceDialog from './sub-service-dialog';
import TaskTemplatePanel from './task-template-panel';

const PERIOD: Record<string, string> = { none: '', monthly: 'Monthly', quarterly: 'Quarterly', half_yearly: 'Half-yearly', yearly: 'Yearly', gst_frequency: 'GST frequency' };
const NOUN = { one: 'sub-service', many: 'sub-services' };
const START: ListStart = { groupBy: 'service' };
const COLUMNS: ListColumn[] = [
  { id: 'name', label: 'Sub-service', kind: 'text', width: 200, fixed: true, grow: true, group: false },
  { id: 'service', label: 'Service', kind: 'text', width: 190, grow: true },
  { id: 'category', label: 'Category', kind: 'text', width: 115 },
  { id: 'code', label: 'Code', kind: 'reference', width: 110, off: true },
  { id: 'kind', label: 'Kind', kind: 'text', width: 120, off: true },
  { id: 'about', label: 'Description', kind: 'text', width: 220, off: true, group: false },
  { id: 'period', label: 'Period', kind: 'text', width: 110 },
  { id: 'compliance', label: 'Compliance', kind: 'text', width: 105 },
  { id: 'state', label: 'Status', kind: 'text', width: 85 },
  { id: 'steps', label: 'Steps', kind: 'amount', width: 75 },
];
const icon = 'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900';

interface Props { categories: any[]; services: any[]; subServices: any[]; templatesBySub: Record<string, any[]>; stepsByTemplate: Record<string, any[]> }

/** Every sub-service under its service. A service that has none yet still has a row, so one can be added to it. */
export function ServicesList({ categories, services, subServices, templatesBySub, stepsByTemplate }: Props) {
  const prefix = useRolePrefix();
  const rows = useMemo(() => {
    const category = new Map(categories.map((c) => [c.id, c.name as string]));
    return services.flatMap((s): ListRow[] => {
      const own = subServices.filter((x) => x.service_id === s.id);
      const about = { service: s.name, category: category.get(s.category_id) ?? null, kind: s.service_kind ? String(s.service_kind).replace(/_/g, ' ') : null };
      const service = (
        <span className="flex min-w-0 items-center gap-1.5">
          <ServiceTile name={s.name} size="sm" /><span className="min-w-0 truncate" title={s.name}>{s.name}</span>
          <ServiceDialog categories={categories} initial={s}><button type="button" className={icon} title="Edit service" aria-label={`Edit ${s.name}`}><Pencil className="h-3.5 w-3.5" /></button></ServiceDialog>
          <SubServiceDialog serviceId={s.id} serviceName={s.name}><button type="button" className={`${icon} -ml-1.5`} title={`Add a sub-service to ${s.name}`} aria-label={`Add a sub-service to ${s.name}`}><Plus className="h-3.5 w-3.5" /></button></SubServiceDialog>
        </span>
      );
      if (own.length === 0) return [{ id: `none-${s.id}`, values: { ...about, name: null, code: s.code, about: s.description || null }, cells: { name: <span className="text-slate-400">No sub-services yet</span>, service } }];
      return own.map((ss) => {
        const templates = templatesBySub[ss.id] ?? [];
        const steps = templates.reduce((n, t) => n + (stepsByTemplate[t.id]?.length ?? 0), 0);
        return {
          id: ss.id,
          values: { ...about, name: ss.name, code: ss.code, about: ss.description || s.description || null, period: PERIOD[subServicePeriodType({ period_type: ss.period_type, frequency: ss.frequency })] || null, compliance: ss.is_compliance ? 'Yes' : null, state: ss.is_active ? 'Active' : 'Paused', steps: templates.length ? steps : null },
          cells: {
            name: <span className="block truncate font-medium text-slate-900" title={ss.name}>{ss.name}</span>, service,
            ...(ss.is_compliance && { compliance: <Pill tone="accent">Yes</Pill> }),
            state: ss.is_active ? <span className="text-slate-500">Active</span> : <Pill tone="warn">Paused</Pill>,
          },
          actions: (
            <>
              <Link href={`${prefix}/services/sub-services/${ss.id}/clients`} className={icon} title="Clients" aria-label={`Clients for ${ss.name}`}><Users className="h-3.5 w-3.5" /></Link>
              <Dialog>
                <DialogTrigger asChild><button type="button" className={icon} title="Task templates" aria-label={`Task templates for ${ss.name}`}><ListChecks className="h-3.5 w-3.5" /></button></DialogTrigger>
                <DialogContent className="max-h-[85dvh] max-w-2xl overflow-y-auto"><DialogHeader><DialogTitle>{ss.name}</DialogTitle></DialogHeader><TaskTemplatePanel subService={ss} templates={templates} stepsByTemplate={stepsByTemplate} /></DialogContent>
              </Dialog>
              <SubServiceDialog serviceId={ss.service_id} serviceName={s.name} initial={ss}><button type="button" className={icon} title="Edit" aria-label={`Edit ${ss.name}`}><Pencil className="h-3.5 w-3.5" /></button></SubServiceDialog>
            </>
          ),
        };
      });
    });
  }, [categories, services, subServices, templatesBySub, stepsByTemplate, prefix]);
  return <DataList id="services" label="Services" noun={NOUN} columns={COLUMNS} rows={rows} start={START} actionsWidth={105} search="Search services, codes, descriptions" fileName="services" empty="No services yet. Start with one such as GST compliance, then add sub-services like GSTR-3B inside it." />;
}
