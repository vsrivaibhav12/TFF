// Profit by client: fees billed in Tally less the pay cost of the hours logged. Pure: no database, no HTTP.
//
// It is as good as the hours people log, and it leaves out rent, software and other overheads, so it is a guide to
// which clients take more than they bring in, not an account.
import { monthDates } from '@/lib/services/payroll-inputs';

export interface ProfitInvoice { clientId: string; date: string; amount: number; /** Without GST or recovered expenses; null until a sync reads it. */ fee: number | null }
export interface ProfitWork { clientId: string | null; userId: string; date: string; minutes: number }
export interface ProfitPay { monthlyPay: number; hoursPerDay: number }
export interface ProfitClient { id: string; name: string; groupName: string | null }

export interface ProfitRow {
  clientId: string;
  name: string;
  groupName: string | null;
  linked: boolean;
  /** Invoice total with GST. */
  billed: number;
  /** Null when it is not known: not linked to Tally, or an invoice not read since the fee was added. */
  fee: number | null;
  minutes: number;
  cost: number;
  /** Minutes by people with no pay set: their cost is not in `cost`. */
  unpricedMinutes: number;
  /** Null when the fee is not known. The most it can be when there are unpriced minutes. */
  profit: number | null;
  margin: number | null;
}

export interface ProfitReport {
  rows: ProfitRow[];
  /** Only clients whose fee is known, so fees, cost and profit add up. */
  total: { fee: number; cost: number; profit: number; clients: number };
  losses: number;
  feesMissing: boolean;
  /** At least one invoice has a known fee, so the totals mean something. */
  feesRead: boolean;
  internalMinutes: number;
  unpricedPeople: number;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Pay per hour in a month: the same day of pay payroll uses (days that are not a weekly off), over the person's hours a day. */
export function hourlyCost(pay: ProfitPay, month: string, weeklyOffs: number[]): number {
  const off = new Set([0, ...weeklyOffs]);
  const days = monthDates(month).filter((d) => !off.has(new Date(`${d}T00:00:00Z`).getUTCDay())).length;
  return days > 0 && pay.hoursPerDay > 0 ? pay.monthlyPay / days / pay.hoursPerDay : 0;
}

/** Fees and hours must cover the same time: from the financial year's start, or the month hours were first logged if later. */
export const profitWindowStart = (fyStart: string, firstLogged: string | null) =>
  firstLogged && firstLogged.slice(0, 7) > fyStart.slice(0, 7) ? `${firstLogged.slice(0, 7)}-01` : fyStart;

export function buildProfit(input: {
  clients: ProfitClient[];
  invoices: ProfitInvoice[];
  work: ProfitWork[];
  pay: Map<string, ProfitPay>;
  weeklyOffs: number[];
  linkedClientIds: Set<string>;
}): ProfitReport {
  const rates = new Map<string, number>();
  const rateOf = (userId: string, month: string): number | null => {
    const pay = input.pay.get(userId);
    if (!pay || pay.monthlyPay <= 0) return null;
    const k = `${userId}|${month}`;
    if (!rates.has(k)) rates.set(k, hourlyCost(pay, month, input.weeklyOffs));
    return rates.get(k) as number;
  };

  const blank = () => ({ billed: 0, fee: 0, feeKnown: true, minutes: 0, cost: 0, unpriced: 0 });
  const acc = new Map<string, ReturnType<typeof blank>>();
  const at = (id: string) => { const a = acc.get(id) ?? blank(); acc.set(id, a); return a; };
  for (const i of input.invoices) {
    const a = at(i.clientId);
    a.billed += i.amount;
    if (i.fee === null) a.feeKnown = false; else a.fee += i.fee;
  }
  let internalMinutes = 0;
  const unpricedPeople = new Set<string>();
  for (const w of input.work) {
    const rate = rateOf(w.userId, w.date.slice(0, 7));
    if (rate === null) unpricedPeople.add(w.userId);
    if (!w.clientId) { internalMinutes += w.minutes; continue; }
    const a = at(w.clientId);
    a.minutes += w.minutes;
    if (rate === null) a.unpriced += w.minutes; else a.cost += (w.minutes / 60) * rate;
  }

  const rows: ProfitRow[] = [];
  for (const c of input.clients) {
    const a = acc.get(c.id);
    if (!a) continue;
    const linked = input.linkedClientIds.has(c.id);
    const fee = linked && a.feeKnown ? round2(a.fee) : null;
    const cost = round2(a.cost);
    const profit = fee === null ? null : round2(fee - cost);
    rows.push({ clientId: c.id, name: c.name, groupName: c.groupName, linked, billed: round2(a.billed), fee, minutes: a.minutes, cost, unpricedMinutes: a.unpriced, profit, margin: profit !== null && fee ? Math.round((profit / fee) * 100) : null });
  }
  const known = rows.filter((r) => r.profit !== null);
  const sum = (f: (r: ProfitRow) => number) => round2(known.reduce((s, r) => s + f(r), 0));
  return {
    rows,
    total: { fee: sum((r) => r.fee as number), cost: sum((r) => r.cost), profit: sum((r) => r.profit as number), clients: known.length },
    losses: known.filter((r) => (r.profit as number) < 0).length,
    feesMissing: input.invoices.some((i) => i.fee === null),
    feesRead: input.invoices.some((i) => i.fee !== null),
    internalMinutes,
    unpricedPeople: unpricedPeople.size,
  };
}

export type ProfitSort = 'low' | 'high' | 'hours';

/** Rows with no known profit always come last, whichever end is asked for. */
export function sortProfit(rows: ProfitRow[], by: ProfitSort): ProfitRow[] {
  const name = (a: ProfitRow, b: ProfitRow) => a.name.localeCompare(b.name);
  if (by === 'hours') return [...rows].sort((a, b) => b.minutes - a.minutes || name(a, b));
  const dir = by === 'low' ? 1 : -1;
  return [...rows].sort((a, b) => {
    if (a.profit === null || b.profit === null) return a.profit === b.profit ? b.cost - a.cost || name(a, b) : a.profit === null ? 1 : -1;
    return dir * (a.profit - b.profit) || name(a, b);
  });
}
