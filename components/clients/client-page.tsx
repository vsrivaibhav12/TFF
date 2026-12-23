'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Building2, CheckSquare, Clock, ExternalLink, IndianRupee, KeyRound, Mail, MapPin, Phone, Users, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Pill, pillIcon } from '@/components/ui/pill';
import { InitialsAvatar, initialsOf } from '@/components/ui/initials-avatar';
import { ServiceTile } from '@/components/ui/service-tile';
import { StatCard } from '@/components/ui/stat-card';
import { Timeline, TimelineRow } from '@/components/ui/timeline';
import { DockLink } from '@/components/shell/dock-link';
import { DuePill, StatusPill } from '@/components/tasks/task-cells';
import { formatPeriodColumns } from '@/lib/periods';
import { hoursText, type TimelineItem, type TimelineKind } from '@/lib/services/client-timeline';
import type { ClientOverview } from '@/lib/services/client-overview-service';
import { displayTaskName, formatCurrencyINR, formatDateIST, formatTimeIST } from '@/lib/utils';
import ClientProfileSection from './client-profile-section';
import { GstRegistrationsCard, SamePanCard } from './gst-registrations-card';
import ClientServiceManager from '@/app/admin/clients/[id]/service-manager';
import ClientTeamManager from '@/app/admin/clients/[id]/team-manager';

const KINDS: Array<{ key: TimelineKind | 'all'; label: string }> = [
  { key: 'all', label: 'Everything' }, { key: 'task', label: 'Tasks' }, { key: 'bill', label: 'Bills' }, { key: 'work', label: 'Work done' }, { key: 'dsc', label: 'DSC' }, { key: 'client', label: 'Changes' },
];
const KIND_ICON: Record<TimelineKind, LucideIcon> = { task: CheckSquare, bill: IndianRupee, work: Clock, dsc: KeyRound, client: Building2 };
const STEP = 20;

function ClientTimeline({ items, taskBase }: { items: TimelineItem[]; taskBase: string }) {
  const [kind, setKind] = useState<TimelineKind | 'all'>('all');
  const [shown, setShown] = useState(STEP);
  const list = kind === 'all' ? items : items.filter((i) => i.kind === kind);
  const tabs = KINDS.filter((k) => k.key === 'all' || items.some((i) => i.kind === k.key));
  return (
    <section className="tff-card">
      <div className="tff-card-head flex-wrap gap-2">
        <h2 className="tff-section-title">Timeline</h2>
        {tabs.length > 2 && (
          <div className="tff-tabs" role="group" aria-label="Show in the timeline">
            {tabs.map((k) => <button key={k.key} type="button" className="tff-tab" aria-pressed={kind === k.key} onClick={() => { setKind(k.key); setShown(STEP); }}>{k.label}</button>)}
          </div>
        )}
      </div>
      <div className="p-4 md:p-5">
        {list.length === 0 ? <p className="py-6 text-center text-sm text-slate-500">Nothing has happened here yet.</p> : (
          <Timeline>
            {list.slice(0, shown).map((i) => (
              <TimelineRow
                key={i.id}
                icon={i.kind === 'task' ? pillIcon(i.detail ?? '') ?? KIND_ICON.task : KIND_ICON[i.kind]}
                tone={i.tone}
                title={i.taskId ? <DockLink item={{ type: 'task', id: i.taskId }} href={`${taskBase}/${i.taskId}`} className="hover:text-teal-700 hover:underline">{i.title}</DockLink> : i.title}
                detail={i.detail}
                meta={[i.who, formatDateIST(i.at), i.at.length > 10 ? formatTimeIST(i.at) : null].filter(Boolean).join(' · ')}
              />
            ))}
          </Timeline>
        )}
        {list.length > shown && <Button variant="outline" size="sm" className="mt-3" onClick={() => setShown((n) => n + STEP)}>Show older</Button>}
      </div>
    </section>
  );
}

/** One client, one page: the same content in the side panel and on the full page, for admins and staff. */
export default function ClientPage({ data, isModal = false }: { data: ClientOverview; isModal?: boolean }) {
  const { client, facts, openTasks, basePath, today, isAdmin, canEdit, canDelete } = data;
  const c = client as Record<string, any>;
  const root = basePath.replace('/clients', '');
  const taskBase = `${root}/tasks`;
  const group = Array.isArray(c.client_groups) ? c.client_groups[0]?.name : c.client_groups?.name;
  const place = [c.city, c.state].filter(Boolean).join(', ');
  const dscLate = !!facts.dscExpiry && facts.dscExpiry < today;
  const [allTasks, setAllTasks] = useState(false);
  const factCount = 2 + (facts.outstanding ? 1 : 0) + (facts.dscExpiry !== undefined ? 1 : 0);

  const work = (
    <section className="tff-card">
      <div className="tff-card-head">
        <h2 className="tff-section-title">Open work</h2>
        <Pill icon={false}>{openTasks.length}</Pill>
      </div>
      {openTasks.length === 0 ? <p className="px-4 py-6 text-center text-sm text-slate-500">No open tasks for this client.</p> : (
        <div>
          {openTasks.slice(0, allTasks ? undefined : 6).map((t) => (
            <DockLink key={t.id} item={{ type: 'task', id: t.id }} label={displayTaskName(t)} href={`${taskBase}/${t.id}`} className="tff-row flex items-center gap-3 px-4 py-2.5">
              <ServiceTile name={t.sub_services?.name ?? t.title} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium text-slate-900">{displayTaskName(t)}</span>
                <span className="block truncate text-xs text-slate-500">{[t.period_key ? formatPeriodColumns({ period_key: t.period_key }) : null, t.owner ?? 'Unassigned'].filter(Boolean).join(' · ')}</span>
              </span>
              <DuePill due={t.due_date} status={t.status} todayIso={today} />
              <StatusPill status={t.status} stuck={t.is_stuck} />
            </DockLink>
          ))}
          {openTasks.length > 6 && !allTasks && <button type="button" onClick={() => setAllTasks(true)} className="w-full px-4 py-2.5 text-left text-xs font-medium text-teal-700 hover:underline">Show all {openTasks.length}</button>}
        </div>
      )}
    </section>
  );

  const details = (
    <>
      <ClientProfileSection client={c} groups={data.groups as any} owners={data.owners as any} canEdit={canEdit} canDelete={canDelete} />
      <SamePanCard others={data.samePan} services={data.clientSubServices as any} base={basePath} />
      <GstRegistrationsCard client={c as any} registrations={data.registrations} services={data.clientSubServices as any} notNeeded={data.notNeeded} canEdit={canEdit} isAdmin={isAdmin} />
      <section className="tff-card p-4">
        <h2 className="tff-section-title mb-3">Services</h2>
        {isAdmin && !isModal ? (
          <ClientServiceManager clientId={c.id} existingSubServices={data.clientSubServices as any} existingServices={data.clientServices as any} teamUsers={data.owners as any} />
        ) : data.clientSubServices.length === 0 ? <p className="text-sm text-slate-500">No services assigned.</p> : (
          <ul className="flex flex-wrap gap-2">
            {(data.clientSubServices as any[]).map((s) => <li key={s.id} className="flex items-center gap-2 text-[13px] text-slate-700"><ServiceTile name={s.sub_services?.name} />{s.sub_services?.name ?? 'Unknown'}</li>)}
          </ul>
        )}
      </section>
      <section className="tff-card p-4">
        <h2 className="tff-section-title mb-3">Team</h2>
        {isAdmin && !isModal ? (
          <ClientTeamManager clientId={c.id} assignments={data.teamAssignments as any[]} availableTeam={data.owners as any[]} />
        ) : data.teamAssignments.length === 0 ? <p className="text-sm text-slate-500">No team assigned.</p> : (
          <ul className="flex flex-wrap gap-x-4 gap-y-2">
            {(data.teamAssignments as any[]).map((a) => <li key={a.id} className="flex items-center gap-2 text-[13px] text-slate-700"><InitialsAvatar name={a.users_profile?.full_name} />{a.users_profile?.full_name ?? 'Unknown'}</li>)}
          </ul>
        )}
      </section>
    </>
  );

  return (
    <div className="space-y-4">
      <header className="tff-card flex flex-wrap items-start gap-4 p-4 md:p-5">
        <span aria-hidden="true" className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#1AA496] to-[#0B3F3C] text-lg font-semibold text-white shadow-[0_8px_18px_-8px_rgba(11,63,60,0.7)]">{initialsOf(c.business_name)}</span>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold tracking-[-0.02em] text-slate-900">{c.business_name}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {c.pan && <Pill icon={false} className="tabular-nums">PAN {c.pan}</Pill>}
            {c.gstin && <Pill icon={false} className="tabular-nums">GSTIN {c.gstin}</Pill>}
            {data.registrations.some((r) => r.is_active) && <Pill icon={false}>{data.registrations.filter((r) => r.is_active).length + (c.main_gst_closed ? 0 : 1)} GST registrations</Pill>}
            {group && <Pill tone="accent" icon={Users}>{group}</Pill>}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-slate-500">
            {place && <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{place}</span>}
            {c.primary_contact_phone && <a href={`tel:${c.primary_contact_phone}`} className="inline-flex items-center gap-1 hover:text-teal-700"><Phone className="h-3.5 w-3.5" />{c.primary_contact_phone}</a>}
            {c.primary_contact_email && <a href={`mailto:${c.primary_contact_email}`} className="inline-flex items-center gap-1 hover:text-teal-700"><Mail className="h-3.5 w-3.5" />{c.primary_contact_email}</a>}
          </div>
        </div>
        {isModal && <Button asChild variant="outline" size="sm"><Link href={`${basePath}/${c.id}`}><ExternalLink className="h-4 w-4" /> Open full page</Link></Button>}
      </header>

      <div className={`grid grid-cols-2 gap-3 ${isModal ? '' : factCount === 4 ? 'lg:grid-cols-4' : factCount === 3 ? 'lg:grid-cols-3' : ''}`}>
        {facts.outstanding && <StatCard label="Outstanding" value={formatCurrencyINR(facts.outstanding.amount)} tone="amber" icon={<IndianRupee className="h-4 w-4" />} href={`${root}/billing?client=${c.id}`} hint={facts.outstanding.bills === 0 ? 'No open bills' : `${facts.outstanding.bills} open ${facts.outstanding.bills === 1 ? 'bill' : 'bills'}`} />}
        <StatCard label="Open tasks" value={openTasks.length} tone={facts.overdueTasks > 0 ? 'red' : 'default'} icon={<CheckSquare className="h-4 w-4" />} hint={facts.overdueTasks > 0 ? `${facts.overdueTasks} overdue` : 'None overdue'} />
        {facts.dscExpiry !== undefined && <StatCard label={dscLate ? 'DSC expired' : 'DSC expires'} value={facts.dscExpiry ? formatDateIST(facts.dscExpiry) : 'None'} tone={dscLate ? 'red' : 'default'} icon={<KeyRound className="h-4 w-4" />} hint={facts.dscExpiry ? 'Earliest active certificate' : 'No active DSC on record'} />}
        <StatCard label={data.seesAllWork ? 'Work this month' : 'Your work this month'} value={hoursText(facts.minutesThisMonth)} icon={<Clock className="h-4 w-4" />} hint="Time logged" />
      </div>

      {isModal ? <>{work}<ClientTimeline items={data.timeline} taskBase={taskBase} />{details}</> : (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7 xl:col-span-8">{work}<ClientTimeline items={data.timeline} taskBase={taskBase} /></div>
          <div className="space-y-4 lg:col-span-5 xl:col-span-4">{details}</div>
        </div>
      )}
    </div>
  );
}
