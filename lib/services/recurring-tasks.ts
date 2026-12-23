// Which tasks a recurring filing should create for a period, and for whom. Pure.
import { formatPeriod, periodEndIso, type PeriodType } from '@/lib/periods';
import type { DeadlinePlan } from '@/lib/services/deadline-plan';
import { rowKey, taskKeyer } from '@/lib/services/gst-registrations';
import { taskPeriodKey } from '@/lib/services/period-grid';
import { buildTaskTitle } from '@/lib/utils';

/** Every task the filing ever had, including cancelled and deleted ones. */
export interface PastTask { client_id: string; gst_registration_id?: string | null; period_key: string | null; due_date: string | null; assigned_to: string | null; is_deleted: boolean; created_at: string }

export interface RecurringPlan {
  periodKey: string;
  periodLabel: string;
  /** The first day the job creates them: the day after the period ends. */
  opensOn: string;
  dueDate: string | null;
  create: Array<{ client_id: string; registration_id: string | null; assigned_to: string; title: string }>;
  /** Clients with nobody to give the task to: no earlier task and no default person, or that person has left. */
  noPerson: string[];
  /** Why nothing is created, if so. */
  blocked: 'no_due_date' | 'due_passed' | null;
}

const nextDay = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

export function planRecurring(input: {
  plan: DeadlinePlan; subServiceName: string; past: PastTask[]; activeIds: ReadonlySet<string>; todayIso: string;
}): RecurringPlan {
  const { period, due, clients } = input.plan;
  const key = period.key as string;
  const type = period.type as Exclude<PeriodType, 'none'>;

  const had = new Set<string>();
  const last = new Map<string, { key: string; at: string; userId: string }>();
  const keyOf = taskKeyer(clients);
  // The person who did it for this registration; for a new one, whoever did the client's others.
  const remember = (row: string, p: string, t: PastTask) => {
    const prev = last.get(row);
    if (!prev || p > prev.key || (p === prev.key && t.created_at > prev.at)) last.set(row, { key: p, at: t.created_at, userId: t.assigned_to as string });
  };
  for (const t of input.past) {
    const p = taskPeriodKey(type, t.period_key, t.due_date);
    if (!p) continue;
    if (p.key === key) had.add(keyOf(t));
    // Keys of one period type sort in time order.
    if (p.key < key && t.assigned_to && !t.is_deleted) {
      remember(keyOf(t), p.key, t);
      remember(`any:${t.client_id}`, p.key, t);
    }
  }

  const create: RecurringPlan['create'] = [];
  const noPerson: string[] = [];
  for (const c of clients) {
    const row = rowKey(c.client_id, c.registration_id);
    if (c.status !== 'ready' || had.has(row)) continue;
    const person = [last.get(row)?.userId, last.get(`any:${c.client_id}`)?.userId, c.default_assignee_id].find((id) => id && input.activeIds.has(id));
    if (person) create.push({ client_id: c.client_id, registration_id: c.registration_id ?? null, assigned_to: person, title: buildTaskTitle({ subServiceName: input.subServiceName, clientName: c.business_name, periodKey: key }) });
    else noPerson.push(c.business_name);
  }
  return {
    periodKey: key, periodLabel: formatPeriod(period), opensOn: nextDay(periodEndIso(period) as string), dueDate: due.dueDate, create, noPerson,
    blocked: !due.dueDate ? 'no_due_date' : due.dueDate < input.todayIso ? 'due_passed' : null,
  };
}

/** One line per person for the notice: "12 new tasks: GSTR-1, Nov 2026". */
export function assigneeCounts(created: Array<{ assigned_to: string }>): Map<string, number> {
  const out = new Map<string, number>();
  for (const c of created) out.set(c.assigned_to, (out.get(c.assigned_to) ?? 0) + 1);
  return out;
}

