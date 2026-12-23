// The tracker as a table: one row for each job, ready to show, filter and export. Pure.
import { defaultPeriodKey, parsePeriodKey, periodOptions, type PeriodOption, type PeriodType, type SubServicePeriodType } from '@/lib/periods';
import { taskPeriodKey } from '@/lib/services/period-grid';
import { registrationName } from '@/lib/services/gst-registrations';
import { formatDateIST } from '@/lib/utils';
import { columnState, showValue, stagesOf, stageState, waitsFor, type Job, type StageState, type TrackerColumn, type TrackerItem, type Viewer } from '@/lib/services/tracker-rules';

export interface TaskFacts {
  id: string; title: string; status: string; client_id: string; assigned_to: string | null; also?: string[]; due_date: string | null; target_date: string | null; tracker_note: string | null;
  is_billable: boolean | null; is_blocked_on_client: boolean | null; bill_reference: string | null; bill_amount: number | null; clients: { business_name: string; pan: string | null; gstin?: string | null } | null;
  gst_registration_id?: string | null; client_gst_registrations?: { gstin: string; label: string | null } | null;
}
export interface ValueCell { value: string; shown: string; state: 'open' | 'locked' | 'not_needed'; why: string }
export interface TrackerRow {
  taskId: string; clientId: string; client: string; pan: string; gstin: string;
  /** The further GST registration this job is for, and what it is called. */
  registrationId: string | null; registration: string; ownerId: string | null; owner: string; due: string | null; target: string | null; note: string;
  done: boolean; late: boolean; waiting: boolean; mine: boolean; billable: boolean; billReference: string; billAmount: number | null;
  /** The stages that could be signed now, by anyone. */
  next: string[];
  stages: Record<string, StageState>; cells: Record<string, ValueCell>;
}

/** The periods to choose from. A GST service has both monthly and quarterly filers. */
export function trackerPeriods(declared: SubServicePeriodType, todayIso: string): { types: PeriodType[]; options: PeriodOption[]; start: string | null } {
  const [year, month] = todayIso.split('-').map(Number);
  const types: PeriodType[] = declared === 'gst_frequency' ? ['monthly', 'quarterly'] : [declared];
  return { types, options: types.flatMap((t) => periodOptions(t, { year, month })), start: defaultPeriodKey(types[0], { year, month }) };
}

/** Whether a task belongs to the chosen period. Older tasks without one are placed by their due date, as the period grid does. */
export function inPeriod(task: { period_key: string | null; due_date: string | null }, key: string, types: PeriodType[]): boolean {
  const own = task.period_key ? parsePeriodKey(task.period_key) : null;
  if (own && types.includes(own.type)) return task.period_key === key;
  const type = parsePeriodKey(key)?.type;
  return !!type && type !== 'none' && taskPeriodKey(type, null, task.due_date)?.key === key;
}

export function buildRow(t: TaskFacts, job: Job, items: TrackerItem[], columns: Map<string, TrackerColumn>, people: Record<string, string>, viewer: Viewer, todayIso: string): TrackerRow {
  const names = { columns, people };
  const done = t.status === 'completed';
  const stages: Record<string, StageState> = {};
  const cells: Record<string, ValueCell> = {};
  const next: string[] = [];
  let mine = false;
  for (const i of items) {
    if (i.hidden) continue;
    if (i.type === 'stage') {
      const st = stageState(i, items, job, viewer, names);
      stages[i.id] = st;
      if (!done && (st.state === 'ready' || st.state === 'others')) next.push(i.id);
      if (!done && waitsFor(i, items, job, viewer, [t.assigned_to, ...(t.also ?? [])], names)) mine = true;
      continue;
    }
    const col = columns.get(i.columnId);
    if (!col) continue;
    const st = columnState(i, job, viewer, names);
    const value = job.values[i.columnId] ?? '';
    cells[i.columnId] = { value, shown: showValue(col, value, people), state: st.state, why: st.state === 'locked' ? st.why : '' };
  }
  const by = t.target_date ?? t.due_date;
  return {
    taskId: t.id, clientId: t.client_id, client: t.clients?.business_name ?? 'Client', pan: t.clients?.pan ?? '', gstin: t.client_gst_registrations?.gstin ?? t.clients?.gstin ?? '',
    registrationId: t.gst_registration_id ?? null, registration: t.client_gst_registrations ? registrationName(t.client_gst_registrations.gstin, t.client_gst_registrations.label) : '', ownerId: t.assigned_to, owner: t.assigned_to ? people[t.assigned_to] ?? 'Someone who left' : '',
    due: t.due_date, target: t.target_date, note: t.tracker_note ?? '', done, late: !done && !!by && by < todayIso, waiting: !done && !!t.is_blocked_on_client, mine,
    billable: !!t.is_billable, billReference: t.bill_reference ?? '', billAmount: t.bill_amount, next, stages, cells,
  };
}

export type View = 'open' | 'mine' | 'late' | 'waiting' | 'done' | 'all';
export const VIEWS: Array<{ key: View; label: string }> = [
  { key: 'open', label: 'Open' }, { key: 'mine', label: 'Waiting for me' }, { key: 'late', label: 'Late' }, { key: 'waiting', label: 'Waiting on client' }, { key: 'done', label: 'Done' }, { key: 'all', label: 'All' },
];
export const inView = (r: TrackerRow, v: View): boolean =>
  v === 'all' || (v === 'open' ? !r.done : v === 'mine' ? r.mine : v === 'late' ? r.late : v === 'waiting' ? r.waiting : r.done);

export interface RowFilters { view: View; q?: string; person?: string; stage?: string }
export function filterRows(rows: TrackerRow[], f: RowFilters): TrackerRow[] {
  const q = f.q?.trim().toLowerCase();
  return rows.filter((r) => inView(r, f.view)
    && (!q || r.client.toLowerCase().includes(q) || r.pan.toLowerCase().includes(q) || r.gstin.toLowerCase().includes(q) || r.registration.toLowerCase().includes(q))
    && (!f.person || (f.person === 'none' ? !r.ownerId : r.ownerId === f.person))
    && (!f.stage || r.next.includes(f.stage)));
}

/** A client whose list holds more than one registration has its main one named too, so the rows can be told apart. */
export function nameMainRegistrations(rows: TrackerRow[]): TrackerRow[] {
  const several = new Set(rows.filter((r) => r.registrationId).map((r) => r.clientId));
  return rows.map((r) => (!r.registrationId && r.gstin && several.has(r.clientId) ? { ...r, registration: registrationName(r.gstin) } : r));
}

/** Late first, then by the date that matters, then by name. */
export const sortRows = (rows: TrackerRow[]): TrackerRow[] =>
  [...rows].sort((a, b) => Number(a.done) - Number(b.done) || (a.target ?? a.due ?? '9999').localeCompare(b.target ?? b.due ?? '9999') || a.client.localeCompare(b.client) || a.registration.localeCompare(b.registration));

/** For each stage, how many are signed out of those that need it. */
export function stageCounts(rows: TrackerRow[], items: TrackerItem[]): Record<string, { signed: number; needed: number }> {
  return Object.fromEntries(stagesOf(items).map((s) => {
    const states = rows.map((r) => r.stages[s.id]?.state);
    return [s.id, { signed: states.filter((x) => x === 'done').length, needed: states.filter((x) => x && x !== 'not_needed').length }];
  }));
}

/** The table as plain rows for Excel. */
export function exportRows(rows: TrackerRow[], items: TrackerItem[], columns: Map<string, TrackerColumn>): Record<string, string | number>[] {
  return rows.map((r) => {
    const out: Record<string, string | number> = { Client: r.client, PAN: r.pan, GSTIN: r.gstin, Person: r.owner, 'Target date': r.target ?? '', 'Due date': r.due ?? '', Status: r.done ? 'Done' : r.waiting ? 'Waiting on client' : r.late ? 'Late' : 'Open' };
    const put = (name: string, v: string | number) => { out[name in out ? `${name} (tracker)` : name] = v; };
    for (const i of items) {
      if (i.hidden) continue;
      if (i.type === 'column') {
        const col = columns.get(i.columnId);
        const c = r.cells[i.columnId];
        if (col && c) put(col.name, c.state === 'not_needed' ? 'Not needed' : col.kind === 'amount' && c.value ? Number(c.value) : c.shown);
        continue;
      }
      const st = r.stages[i.id];
      put(i.name, st.state === 'done' ? `${st.signed.byName ?? 'Someone who left'}, ${formatDateIST(st.signed.at)}` : st.state === 'not_needed' ? 'Not needed' : '');
    }
    out.Notes = r.note;
    return out;
  });
}
