import 'server-only';
import { hasCapabilities } from '@/lib/auth/capabilities-cache';
import { getClientById, listClientGroups, listTeamAssignments, listTeamUsers } from '@/lib/repositories/clients';
import { listClientServices, listClientSubServices } from '@/lib/repositories/services';
import { listEntityAuditLogs } from '@/lib/repositories/audit';
import { listDscRecords } from '@/lib/repositories/dsc';
import { listClientEvents } from '@/lib/repositories/billing';
import { listClientBills, listClientOpenTasks, listClientTaskEvents, listClientWork } from '@/lib/repositories/client-overview';
import { listClientRegistrations, listSamePanClients } from '@/lib/repositories/gst-registrations';
import { listNotNeededForClient } from '@/lib/repositories/trackers';
import { getFirmSettings } from '@/lib/repositories/firm-settings';
import { createClient } from '@/lib/supabase/server';
import { buildClientTimeline } from '@/lib/services/client-timeline';
import { ServiceError } from '@/lib/actions/result';
import { todayIST } from '@/lib/utils';

type Me = Parameters<typeof hasCapabilities>[0];
const TIMELINE_LIMIT = 200;

/**
 * Everything on a client's page, for the side panel and the full page alike. The caller has already checked that the
 * person may open clients. Bills, DSC, hours and changes are read only with the matching access; row level security
 * narrows each of them again.
 */
export async function loadClientOverview(me: Me, id: string) {
  const client = await getClientById(id);
  if (!client) throw new ServiceError('Client not found', 'NOT_FOUND');
  const caps = await hasCapabilities(me, ['clients.edit', 'clients.delete', 'collections.view', 'collections.manage', 'dsc.view', 'dsc.manage', 'view_workdone_reports']);
  const seesBills = caps.has('collections.view') || caps.has('collections.manage');
  const seesDsc = caps.has('dsc.view') || caps.has('dsc.manage');
  const today = todayIST();
  const yearAgo = `${Number(today.slice(0, 4)) - 1}${today.slice(4, 8)}01`;

  const [groups, owners, clientServices, clientSubServices, teamAssignments, changes, openTasks, taskEvents, bills, billEvents, work, dsc, registrations, samePan, notNeeded, lists] = await Promise.all([
    listClientGroups(), listTeamUsers(), listClientServices(id), listClientSubServices(id), listTeamAssignments(id),
    listEntityAuditLogs('client', id), listClientOpenTasks(id), listClientTaskEvents(id, TIMELINE_LIMIT),
    seesBills ? listClientBills(id) : Promise.resolve([]), seesBills ? listClientEvents(id, TIMELINE_LIMIT) : Promise.resolve([]),
    listClientWork(id, yearAgo), seesDsc ? listDscRecords({ clientId: id }) : Promise.resolve([]),
    listClientRegistrations(createClient(), id), client.pan ? listSamePanClients(createClient(), client.pan, id) : Promise.resolve([]), listNotNeededForClient(createClient(), id), getFirmSettings(),
  ]);

  const month = today.slice(0, 7);
  const active = (dsc as any[]).filter((d) => d.status === 'active');
  const open = bills.filter((b) => b.openAmount > 0);
  return {
    client, groups, owners, clientServices, clientSubServices, teamAssignments, openTasks, registrations, samePan, notNeeded,
    timeline: buildClientTimeline({ tasks: taskEvents, bills, billEvents, lists, work, dsc: dsc as any[], changes: changes as any[] }, today).slice(0, TIMELINE_LIMIT),
    facts: {
      // Staff who have billing access, but not for this client, see no figure rather than a false zero.
      outstanding: seesBills && (me.role === 'admin' || bills.length > 0) ? { amount: open.reduce((s, b) => s + b.openAmount, 0), bills: open.length } : null,
      overdueTasks: openTasks.filter((t) => t.due_date && t.due_date < today).length,
      dscExpiry: seesDsc ? (active.map((d) => d.expiry_date as string).sort()[0] ?? null) : undefined,
      minutesThisMonth: work.filter((w) => w.date.startsWith(month)).reduce((s, w) => s + w.minutes, 0),
    },
    today,
    basePath: me.role === 'admin' ? '/admin/clients' : '/team/clients',
    canEdit: caps.has('clients.edit'),
    canDelete: caps.has('clients.delete'),
    seesAllWork: me.role === 'admin' || caps.has('view_workdone_reports'),
    isAdmin: me.role === 'admin',
  };
}

export type ClientOverview = Awaited<ReturnType<typeof loadClientOverview>>;
