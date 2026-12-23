import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { getRulesForSubService, getSubServiceForDeadline, listDeadlineClientsRpc } from '@/lib/repositories/deadlines';
import { getTrackerItems, listTaskPeriods, listTrackerColumns, listTrackerTasks } from '@/lib/repositories/trackers';
import { subServicePeriodType, type PeriodType } from '@/lib/periods';
import { buildDeadlinePlan } from '@/lib/services/deadline-plan';
import { rowKey, taskKeyer } from '@/lib/services/gst-registrations';
import { loadJobs } from '@/lib/services/tracker-jobs';
import type { TrackerColumn, TrackerItem, Viewer } from '@/lib/services/tracker-rules';
import { peopleNames } from '@/lib/services/tracker-service';
import { buildRow, inPeriod, nameMainRegistrations, trackerPeriods, type TrackerRow } from '@/lib/services/tracker-view';
import { addDaysIso } from '@/lib/services/home-metrics';
import { todayIST } from '@/lib/utils';

export interface TrackerData { items: TrackerItem[]; columns: Map<string, TrackerColumn>; people: Record<string, string>; rows: TrackerRow[] }

/**
 * Every job of a service for a period. `all` means open work of every period, which is also what a service with no
 * period shows, together with what was finished in the last 90 days.
 */
export async function loadTrackerRows(subServiceId: string, period: string, viewer: Viewer): Promise<TrackerData | null> {
  const [items, library, sub, people, tasks] = await Promise.all([
    getTrackerItems(subServiceId), listTrackerColumns(), getSubServiceForDeadline(createClient(), subServiceId), peopleNames(), listTaskPeriods(subServiceId),
  ]);
  if (!items || !library || !sub) return null;
  const today = todayIST();
  const { types } = trackerPeriods(subServicePeriodType(sub), today);
  const since = addDaysIso(today, -90);
  const chosen = tasks.filter((t) => (period === 'all' || types.includes('none') ? t.status !== 'completed' || (t.completed_date ?? '') >= since : inPeriod(t, period, types)));
  const full = await listTrackerTasks(chosen.map((t) => t.id));
  const used = new Set(items.flatMap((i) => (i.type === 'column' ? [i.columnId] : [])));
  const columns = new Map(library.map((c) => [c.id, c]));
  const { jobs } = await loadJobs(full, library.filter((c) => used.has(c.id)), people);
  return { items, columns, people, rows: nameMainRegistrations(full.map((t) => buildRow(t, jobs.get(t.id)!, items, columns, people, viewer, today))) };
}

/** Clients, or registrations of theirs, that file this but have no task for the period yet. Empty for "all" and for services with no period. */
export async function clientsWithoutTask(subServiceId: string, period: string, types: PeriodType[], rows: TrackerRow[]): Promise<Array<{ id: string; registrationId: string | null; name: string }>> {
  if (period === 'all' || types.includes('none')) return [];
  const sb = createClient();
  const [sub, rules, clients] = await Promise.all([getSubServiceForDeadline(sb, subServiceId), getRulesForSubService(sb, subServiceId), listDeadlineClientsRpc(sb, subServiceId, period)]);
  if (!sub) return [];
  const planned = buildDeadlinePlan({ subService: sub, periodKey: period, rules, clients });
  const keyOf = taskKeyer(clients);
  const have = new Set(rows.map((r) => keyOf({ client_id: r.clientId, gst_registration_id: r.registrationId })));
  return planned.ok ? planned.plan.clients.filter((c) => c.status === 'ready' && !have.has(rowKey(c.client_id, c.registration_id))).map((c) => ({ id: c.client_id, registrationId: c.registration_id ?? null, name: c.business_name })) : [];
}
