// Trends and follow-up performance. Pure: no database, no HTTP.
import { daysBetween } from '@/lib/services/collections-math';
import type { ClientOutstanding, OutstandingTotals } from '@/lib/services/collections-view';

export interface GroupRow { group: string; owed: number; overdue: number; d90Plus: number; clients: number }

export interface HistoryRow {
  asOf: string;
  owed: number;
  credit: number;
  overdue: number;
  notDue: number;
  d1to30: number;
  d31to60: number;
  d61to90: number;
  d90Plus: number;
  clientsOwing: number;
  notReconciling: number;
  openCases: number;
  byGroup: GroupRow[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const NO_GROUP = 'No group';

/** Owed, overdue and over-90 per Tally group, largest first. */
export function groupAgeing(view: { clients: ClientOutstanding[] }): GroupRow[] {
  const map = new Map<string, { owed: number; overdue: number; d90Plus: number; clients: number }>();
  for (const c of view.clients) {
    if (c.summary.owed <= 0) continue;
    const key = c.groupName ?? NO_GROUP;
    const row = map.get(key) ?? { owed: 0, overdue: 0, d90Plus: 0, clients: 0 };
    const b = c.summary.buckets;
    row.owed += c.summary.owed;
    row.overdue += b.d1_30 + b.d31_60 + b.d61_90 + b.d90_plus;
    row.d90Plus += b.d90_plus;
    row.clients += 1;
    map.set(key, row);
  }
  return [...map.entries()]
    .map(([group, r]) => ({ group, owed: round2(r.owed), overdue: round2(r.overdue), d90Plus: round2(r.d90Plus), clients: r.clients }))
    .sort((a, b) => b.owed - a.owed || a.group.localeCompare(b.group));
}

/** One row summarising a sync, stored so trends survive the next sync overwriting the staging data. */
export function historyRow(view: { clients: ClientOutstanding[]; totals: OutstandingTotals }, openCases: number, asOf: string): HistoryRow {
  const t = view.totals;
  const b = t.buckets;
  return {
    asOf,
    owed: t.owed,
    credit: t.credit,
    overdue: round2(b.d1_30 + b.d31_60 + b.d61_90 + b.d90_plus),
    notDue: b.not_due,
    d1to30: b.d1_30,
    d31to60: b.d31_60,
    d61to90: b.d61_90,
    d90Plus: b.d90_plus,
    clientsOwing: t.clientsOwing,
    notReconciling: t.notReconciling,
    openCases,
    byGroup: groupAgeing(view),
  };
}

export interface CaseFact {
  id: string;
  clientId: string;
  assignedTo: string | null;
  status: string;
  amountAtOpen: number;
  createdAt: string;
  closedAt: string | null;
  closedReason: string | null;
}

export interface AttemptFact {
  caseId: string;
  performedBy: string;
  performedAt: string;
  outcome: string;
  promiseDate: string | null;
}

const GRACE_DAYS = 2;
const day = (iso: string) => iso.slice(0, 10);

/** Promises made, kept (case closed as paid by the promised date plus grace), missed and still pending. */
export function promiseStats(cases: CaseFact[], attempts: AttemptFact[], today: string): { made: number; kept: number; missed: number; pending: number } {
  const byId = new Map(cases.map((c) => [c.id, c]));
  let made = 0, kept = 0, missed = 0, pending = 0;
  for (const a of attempts) {
    if (a.outcome !== 'promised' || !a.promiseDate) continue;
    made += 1;
    const c = byId.get(a.caseId);
    const paidInTime = !!c && c.status === 'closed' && c.closedReason === 'paid' && !!c.closedAt && daysBetween(a.promiseDate, day(c.closedAt)) <= GRACE_DAYS;
    if (paidInTime) kept += 1;
    else if (daysBetween(a.promiseDate, today) > GRACE_DAYS) missed += 1;
    else pending += 1;
  }
  return { made, kept, missed, pending };
}

export interface StaffRow {
  userId: string | null;
  name: string;
  casesOpen: number;
  casesClosedPaid: number;
  recoveredAmount: number;
  attempts: number;
  avgDaysToClose: number | null;
}

/** Per assignee: open cases, attempts logged, cases closed as paid, amount recovered, average days to close. */
export function staffPerformance(cases: CaseFact[], attempts: AttemptFact[], names: Map<string, string>): StaffRow[] {
  const rows = new Map<string, { userId: string | null; open: number; paid: number; recovered: number; attempts: number; closeDays: number[] }>();
  const keyOf = (id: string | null) => id ?? '__none__';
  const row = (id: string | null) => {
    const k = keyOf(id);
    if (!rows.has(k)) rows.set(k, { userId: id, open: 0, paid: 0, recovered: 0, attempts: 0, closeDays: [] });
    return rows.get(k)!;
  };
  for (const c of cases) {
    const r = row(c.assignedTo);
    if (c.status !== 'closed') r.open += 1;
    else if (c.closedReason === 'paid') {
      r.paid += 1;
      r.recovered += c.amountAtOpen;
      if (c.closedAt) r.closeDays.push(daysBetween(day(c.createdAt), day(c.closedAt)));
    }
  }
  for (const a of attempts) row(a.performedBy).attempts += 1;
  return [...rows.values()]
    .map((r) => ({
      userId: r.userId,
      name: r.userId ? names.get(r.userId) ?? 'Unknown' : 'Unassigned',
      casesOpen: r.open,
      casesClosedPaid: r.paid,
      recoveredAmount: round2(r.recovered),
      attempts: r.attempts,
      avgDaysToClose: r.closeDays.length ? Math.round(r.closeDays.reduce((s, d) => s + d, 0) / r.closeDays.length) : null,
    }))
    .sort((a, b) => b.recoveredAmount - a.recoveredAmount || b.attempts - a.attempts || a.name.localeCompare(b.name));
}
