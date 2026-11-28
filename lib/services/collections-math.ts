// Ageing and reconciliation of pending Tally bills. Pure: no database, no HTTP.
// Amounts are signed with the client's point of view: positive = the client owes the firm,
// negative = unapplied credit (an advance, an on-account receipt or a credit note).

export type AgeBucket = 'not_due' | 'd1_30' | 'd31_60' | 'd61_90' | 'd90_plus';
export const AGE_BUCKETS: AgeBucket[] = ['not_due', 'd1_30', 'd31_60', 'd61_90', 'd90_plus'];

export interface BillIn {
  reference: string;
  billDate: string;
  dueDate: string;
  amount: number;
  isAdvance: boolean;
}

export interface AgedBill extends BillIn {
  daysOverdue: number;
  bucket: AgeBucket;
}

export interface Summary {
  /** Sum of the bills the client owes, before any credit is applied. */
  grossOwed: number;
  /** What is still owed after unapplied credit has been applied to the oldest bills first. Never negative. */
  owed: number;
  /** Credit left over once every bill is cleared (an advance or an overpayment). */
  credit: number;
  net: number;
  buckets: Record<AgeBucket, number>;
  oldestOverdueDays: number;
  billCount: number;
  /** true when the open bills add up to the ledger balance, false when they do not, null when the balance is unknown. */
  reconciles: boolean | null;
  ledgerBalance: number | null;
  /** net minus the ledger balance, when both are known. */
  difference: number | null;
}

export interface LedgerSummary extends Summary {
  bills: AgedBill[];
}

const RECONCILE_TOLERANCE = 1; // one rupee

const toPaise = (n: number) => Math.round(n * 100);
const fromPaise = (p: number) => p / 100;

const MS_PER_DAY = 86_400_000;
const dayNumber = (iso: string) => Math.floor(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / MS_PER_DAY);

/** Whole days from `from` to `to` (both YYYY-MM-DD). Positive when `to` is later. */
export function daysBetween(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from);
}

export function bucketFor(daysOverdue: number): AgeBucket {
  if (daysOverdue <= 0) return 'not_due';
  if (daysOverdue <= 30) return 'd1_30';
  if (daysOverdue <= 60) return 'd31_60';
  if (daysOverdue <= 90) return 'd61_90';
  return 'd90_plus';
}

const emptyBuckets = (): Record<AgeBucket, number> => ({ not_due: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0 });

export function summarizeLedger(bills: BillIn[], ledgerBalance: number | null, asOf: string): LedgerSummary {
  const aged: AgedBill[] = bills
    .map((b) => {
      const daysOverdue = daysBetween(b.dueDate, asOf);
      return { ...b, daysOverdue, bucket: bucketFor(daysOverdue) };
    })
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.reference.localeCompare(b.reference));

  let grossP = 0;
  let creditP = 0;
  for (const b of aged) {
    const p = toPaise(b.amount);
    if (p > 0) grossP += p; else creditP += -p;
  }

  // Unapplied credit (an on-account receipt, an advance, a credit note) clears the oldest bills first, so a
  // client who has paid is not chased and old amounts do not stay in the old buckets.
  let remainingCredit = creditP;
  let owedP = 0;
  const bucketsP: Record<AgeBucket, number> = emptyBuckets();
  let oldest = 0;
  for (const b of aged) {
    const p = toPaise(b.amount);
    if (p <= 0) continue;
    const applied = Math.min(remainingCredit, p);
    remainingCredit -= applied;
    const left = p - applied;
    if (left > 0) {
      owedP += left;
      bucketsP[b.bucket] += left;
      if (b.daysOverdue > oldest) oldest = b.daysOverdue;
    }
  }

  const net = fromPaise(grossP - creditP);
  const difference = ledgerBalance === null ? null : fromPaise(toPaise(net) - toPaise(ledgerBalance));
  const buckets = emptyBuckets();
  for (const k of AGE_BUCKETS) buckets[k] = fromPaise(bucketsP[k]);

  return {
    grossOwed: fromPaise(grossP),
    owed: fromPaise(owedP),
    credit: fromPaise(remainingCredit),
    net,
    buckets,
    oldestOverdueDays: oldest,
    billCount: aged.length,
    reconciles: difference === null ? null : Math.abs(difference) < RECONCILE_TOLERANCE,
    ledgerBalance,
    difference,
    bills: aged,
  };
}

/** Add several ledgers of one client together. Reconciles only when every ledger does. */
export function summarizeClient(ledgers: Summary[]): Summary {
  let grossP = 0, owedP = 0, creditP = 0, billCount = 0, oldest = 0;
  const bucketsP = emptyBuckets();
  let reconciles: boolean | null = ledgers.length === 0 ? null : true;
  let balanceP = 0;
  let balanceKnown = ledgers.length > 0;
  for (const l of ledgers) {
    grossP += toPaise(l.grossOwed);
    owedP += toPaise(l.owed);
    creditP += toPaise(l.credit);
    billCount += l.billCount;
    if (l.oldestOverdueDays > oldest) oldest = l.oldestOverdueDays;
    for (const k of AGE_BUCKETS) bucketsP[k] += toPaise(l.buckets[k]);
    if (l.reconciles === false) reconciles = false;
    else if (l.reconciles === null && reconciles !== false) reconciles = null;
    if (l.ledgerBalance === null) balanceKnown = false;
    else balanceP += toPaise(l.ledgerBalance);
  }
  const buckets = emptyBuckets();
  for (const k of AGE_BUCKETS) buckets[k] = fromPaise(bucketsP[k]);
  const net = fromPaise(owedP - creditP);
  return {
    grossOwed: fromPaise(grossP), owed: fromPaise(owedP), credit: fromPaise(creditP), net, buckets, oldestOverdueDays: oldest, billCount, reconciles,
    ledgerBalance: balanceKnown ? fromPaise(balanceP) : null,
    difference: balanceKnown ? fromPaise(toPaise(net) - balanceP) : null,
  };
}
