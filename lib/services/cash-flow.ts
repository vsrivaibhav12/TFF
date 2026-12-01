// Cash flow forecast: where the bank balance is likely to go over the next 13 weeks. Pure.
// Money in: open bills at the date each client usually pays (or their promised date). Money out: the recent monthly run rate.
import { daysBetween } from '@/lib/services/collections-math';
import type { TallySnapshot } from '@/lib/services/tally-snapshot';

const MAX_HOPS = 12;
const round2 = (n: number) => Math.round(n * 100) / 100;
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export interface CashAccount { guid: string; name: string; kind: 'bank' | 'cash'; balance: number }

/** Bank and cash ledgers: those whose group chain reaches Bank Accounts or Cash-in-Hand. Overdraft accounts are loans and are left out. */
export function cashAccountsFrom(snapshot: Pick<TallySnapshot, 'groups' | 'ledgers'>): CashAccount[] {
  const parentOf = new Map(snapshot.groups.map((g) => [g.name, g.parent]));
  const kindOf = (start: string | null): 'bank' | 'cash' | null => {
    const seen = new Set<string>();
    let cur = start;
    for (let hops = 0; cur && hops < MAX_HOPS; hops += 1) {
      if (cur === 'Bank Accounts') return 'bank';
      if (cur === 'Cash-in-Hand') return 'cash';
      if (seen.has(cur)) return null;
      seen.add(cur);
      cur = parentOf.get(cur) ?? null;
    }
    return null;
  };
  const out: CashAccount[] = [];
  for (const l of snapshot.ledgers) {
    const kind = kindOf(l.parent);
    if (kind && l.closingBalance !== null && l.closingBalance !== undefined) out.push({ guid: l.guid, name: l.name, kind, balance: l.closingBalance });
  }
  return out;
}

/** Payment vouchers summed per calendar month. */
export function monthlyOutflowsFrom(payments: Array<{ date: string; amount: number }>): Array<{ month: string; amount: number }> {
  const by = new Map<string, number>();
  for (const p of payments) by.set(p.date.slice(0, 7), (by.get(p.date.slice(0, 7)) ?? 0) + p.amount);
  return [...by.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([month, amount]) => ({ month, amount: round2(amount) }));
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** How many days after the due date each ledger usually pays, from bills already cleared. */
export function typicalDelays(cleared: Array<{ ledgerGuid: string; dueDate: string; clearedOn: string }>): { byLedger: Map<string, number>; firmMedian: number } {
  const per = new Map<string, number[]>();
  const all: number[] = [];
  for (const b of cleared) {
    const d = Math.max(0, daysBetween(b.dueDate, b.clearedOn));
    per.set(b.ledgerGuid, [...(per.get(b.ledgerGuid) ?? []), d]);
    all.push(d);
  }
  return { byLedger: new Map([...per.entries()].map(([k, v]) => [k, median(v)])), firmMedian: all.length ? median(all) : 0 };
}

/** When a bill is expected to be paid. A promise still ahead wins; otherwise due date plus the usual delay; an overdue bill is put two weeks out. */
export function expectedReceiptDate(i: { today: string; dueDate: string; delay: number; promiseDate: string | null }): string {
  if (i.promiseDate && daysBetween(i.today, i.promiseDate) >= 0) return i.promiseDate;
  const usual = addDays(i.dueDate, Math.round(i.delay));
  return daysBetween(i.today, usual) >= 0 ? usual : addDays(i.today, 14);
}

export interface ForecastWeek { start: string; end: string; inflow: number; outflow: number; closing: number }
export interface Forecast {
  weeks: ForecastWeek[];
  laterInflow: number;
  lowest: ForecastWeek;
  firstBelowMin: ForecastWeek | null;
}

export function buildForecast(i: { today: string; openingCash: number; minCash: number; weeks: number; weeklyOutflow: number; receipts: Array<{ date: string; amount: number }> }): Forecast {
  const weeks: ForecastWeek[] = [];
  let cash = i.openingCash;
  for (let w = 0; w < i.weeks; w += 1) {
    const start = addDays(i.today, w * 7);
    const end = addDays(start, 6);
    const inflow = round2(i.receipts.filter((r) => r.date >= start && r.date <= end).reduce((s, r) => s + r.amount, 0));
    cash = round2(cash + inflow - i.weeklyOutflow);
    weeks.push({ start, end, inflow, outflow: round2(i.weeklyOutflow), closing: cash });
  }
  const horizonEnd = weeks[weeks.length - 1]?.end ?? i.today;
  const laterInflow = round2(i.receipts.filter((r) => r.date > horizonEnd).reduce((s, r) => s + r.amount, 0));
  const lowest = weeks.reduce((m, w) => (w.closing < m.closing ? w : m), weeks[0]);
  return { weeks, laterInflow, lowest, firstBelowMin: weeks.find((w) => w.closing < i.minCash) ?? null };
}

/**
 * The weekly money going out: the average of whole months that have finished, over the last three. Null when there is none yet
 * (early in the financial year), so the page can say the figure is missing instead of showing zero.
 */
export function weeklyOutflowFrom(months: Array<{ month: string; amount: number }>, today: string): number | null {
  const current = today.slice(0, 7);
  const done = months.filter((m) => m.month < current).sort((a, b) => b.month.localeCompare(a.month)).slice(0, 3);
  if (done.length === 0) return null;
  return round2(done.reduce((s, m) => s + m.amount, 0) / done.length / (52 / 12));
}
