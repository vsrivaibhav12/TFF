// Turns stored Tally ledgers, bills and clients into the outstanding list. Pure.
import { AGE_BUCKETS, summarizeClient, summarizeLedger, type AgeBucket, type BillIn, type LedgerSummary, type Summary } from '@/lib/services/collections-math';

export interface OutLedger { guid: string; name: string; clientId: string; groupName: string | null; closingBalance: number | null }
export interface OutBill { ledgerGuid: string; reference: string; billDate: string; dueDate: string; amount: number; isAdvance: boolean }
export interface OutClient { id: string; name: string; groupName: string | null }

export interface ClientOutstanding {
  clientId: string;
  name: string;
  groupName: string | null;
  summary: Summary;
  ledgers: Array<{ guid: string; name: string; groupName: string | null; summary: LedgerSummary }>;
}

export interface OutstandingTotals {
  owed: number;
  credit: number;
  buckets: Record<AgeBucket, number>;
  clientsOwing: number;
  notReconciling: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function buildOutstanding(input: { asOf: string; clients: OutClient[]; ledgers: OutLedger[]; bills: OutBill[] }): { clients: ClientOutstanding[]; totals: OutstandingTotals } {
  const billsByLedger = new Map<string, BillIn[]>();
  for (const b of input.bills) {
    const list = billsByLedger.get(b.ledgerGuid) ?? [];
    list.push({ reference: b.reference, billDate: b.billDate, dueDate: b.dueDate, amount: b.amount, isAdvance: b.isAdvance });
    billsByLedger.set(b.ledgerGuid, list);
  }
  const ledgersByClient = new Map<string, OutLedger[]>();
  for (const l of input.ledgers) ledgersByClient.set(l.clientId, [...(ledgersByClient.get(l.clientId) ?? []), l]);

  const clients: ClientOutstanding[] = [];
  for (const c of input.clients) {
    const own = ledgersByClient.get(c.id) ?? [];
    if (own.length === 0) continue;
    const ledgers = own.map((l) => ({ guid: l.guid, name: l.name, groupName: l.groupName, summary: summarizeLedger(billsByLedger.get(l.guid) ?? [], l.closingBalance, input.asOf) }));
    const summary = summarizeClient(ledgers.map((l) => l.summary));
    // Skip clients with nothing owed and no credit, unless their bills do not match the ledger (worth seeing).
    if (summary.owed === 0 && summary.credit === 0 && summary.reconciles !== false) continue;
    clients.push({ clientId: c.id, name: c.name, groupName: c.groupName, summary, ledgers });
  }
  clients.sort((a, b) => b.summary.owed - a.summary.owed || a.name.localeCompare(b.name));

  const buckets = Object.fromEntries(AGE_BUCKETS.map((k) => [k, 0])) as Record<AgeBucket, number>;
  let owed = 0, credit = 0, clientsOwing = 0, notReconciling = 0;
  for (const c of clients) {
    owed += c.summary.owed;
    credit += c.summary.credit;
    if (c.summary.owed > 0) clientsOwing += 1;
    if (c.summary.reconciles === false) notReconciling += 1;
    for (const k of AGE_BUCKETS) buckets[k] += c.summary.buckets[k];
  }
  for (const k of AGE_BUCKETS) buckets[k] = round2(buckets[k]);
  return { clients, totals: { owed: round2(owed), credit: round2(credit), buckets, clientsOwing, notReconciling } };
}

/**
 * Clients that Tally positively shows as fully paid: every linked ledger has a known zero balance,
 * no open bills and no credit. A missing ledger or an unknown balance never counts as paid.
 */
export function clientsFullyPaid(input: { asOf: string; ledgers: OutLedger[]; bills: OutBill[] }): Set<string> {
  const billsByLedger = new Map<string, BillIn[]>();
  for (const b of input.bills) {
    const list = billsByLedger.get(b.ledgerGuid) ?? [];
    list.push({ reference: b.reference, billDate: b.billDate, dueDate: b.dueDate, amount: b.amount, isAdvance: b.isAdvance });
    billsByLedger.set(b.ledgerGuid, list);
  }
  const verdict = new Map<string, boolean>();
  for (const l of input.ledgers) {
    const s = summarizeLedger(billsByLedger.get(l.guid) ?? [], l.closingBalance, input.asOf);
    const paid = l.closingBalance !== null && s.owed === 0 && s.credit === 0 && s.reconciles === true;
    verdict.set(l.clientId, (verdict.get(l.clientId) ?? true) && paid);
  }
  return new Set([...verdict].filter(([, paid]) => paid).map(([id]) => id));
}
