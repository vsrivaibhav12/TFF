import { z } from 'zod';

const groupSchema = z.object({
  guid: z.string().min(1).max(100),
  name: z.string().min(1).max(200),
  parent: z.string().max(200).nullable(),
});

const ledgerSchema = z.object({
  guid: z.string().min(1).max(100),
  name: z.string().min(1).max(300),
  parent: z.string().max(200).nullable(),
  incomeTaxNumber: z.string().max(50).nullable(),
  aliases: z.array(z.string().max(300)).max(50),
  /** Signed: positive = the client owes the firm. Null when Tally gave no balance. */
  closingBalance: z.number().nullable().optional(),
});

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const billSchema = z.object({
  ledgerName: z.string().min(1).max(300),
  reference: z.string().min(1).max(200),
  billDate: isoDate,
  dueDate: isoDate,
  isAdvance: z.boolean(),
  /** Signed: positive = the client owes the firm, negative = unapplied credit. */
  amount: z.number(),
});

const receiptSchema = z.object({
  guid: z.string().min(1).max(100),
  date: isoDate,
  /** The party ledger's name. */
  partyName: z.string().min(1).max(300),
  /** The receipt value. */
  amount: z.number().nonnegative(),
  /** How much of it Tally applied to which bill (against a reference). Part payments show as part amounts. */
  allocations: z.array(z.object({ reference: z.string().min(1).max(200), amount: z.number().nonnegative() })).max(500),
});

const invoiceSchema = z.object({
  guid: z.string().min(1).max(100),
  number: z.string().max(100),
  date: isoDate,
  voucherType: z.string().min(1).max(200),
  /** The party ledger's name. */
  partyName: z.string().min(1).max(300),
  /** Always positive: the invoice value, GST included. */
  amount: z.number(),
  /** The part booked to income ledgers: no GST, no recovered expenses. Null when a line's ledger is not known. */
  fee: z.number().nullable().optional(),
});

export const tallySnapshotSchema = z.object({
  company: z.string().min(1).max(200),
  complete: z.boolean(),
  /** The date the balances and bills are as of. */
  asOf: isoDate.optional(),
  groups: z.array(groupSchema).max(5000),
  ledgers: z.array(ledgerSchema).max(20000),
  /** All pending bills as of asOf. Left out when the snapshot did not fetch bills, so stored bills are kept. */
  bills: z.array(billSchema).max(50000).optional(),
  /** Live sales invoices for the financial year. Left out when not fetched, so stored invoices are kept. */
  invoices: z.array(invoiceSchema).max(50000).optional(),
  /** Receipt vouchers for the financial year. Left out when not fetched, so stored receipts are kept. */
  receipts: z.array(receiptSchema).max(50000).optional(),
  /** Money paid out per month this financial year (Tally payment vouchers). Left out when not fetched. */
  monthlyOutflows: z.array(z.object({ month: z.string().regex(/^\d{4}-\d{2}$/), amount: z.number().nonnegative() })).max(24).optional(),
});

export type TallySnapshot = z.infer<typeof tallySnapshotSchema>;

const ROOT = 'Sundry Debtors';
const MAX_HOPS = 12;

const INCOME_ROOTS = new Set(['Sales Accounts', 'Direct Incomes', 'Indirect Incomes', 'Income (Direct)', 'Income (Indirect)']);

/** Reads the fee in a sales voucher: what its income ledgers were credited. */
export function makeFeeReader(groups: Array<{ name: string; parent?: string | null }>, ledgers: Array<{ name: string; parent?: string | null }>) {
  const parentOf = new Map(groups.map((g) => [g.name, g.parent ?? null]));
  const groupOf = new Map(ledgers.map((l) => [l.name, l.parent ?? null]));
  const isIncome = (group: string | null) => {
    for (let cur = group, hops = 0; cur && hops < MAX_HOPS; hops += 1, cur = parentOf.get(cur) ?? null) if (INCOME_ROOTS.has(cur)) return true;
    return false;
  };
  return (entries: unknown): number | null => {
    if (!Array.isArray(entries) || entries.length === 0) return null;
    let fee = 0;
    let sawIncome = false;
    for (const e of entries as Array<{ ledgerName?: string | null; debit?: unknown; credit?: unknown }>) {
      if (!e.ledgerName || !groupOf.has(e.ledgerName)) return null;
      if (!isIncome(groupOf.get(e.ledgerName) ?? null)) continue;
      sawIncome = true;
      fee += (Number(e.credit) || 0) - (Number(e.debit) || 0);
    }
    // No income line at all: the ledger may sit in a group this does not know, so the fee is unknown rather than nothing.
    return sawIncome ? Math.round(fee * 100) / 100 : null;
  };
}

function makeReachesRoot(snapshot: TallySnapshot) {
  const parentOf = new Map(snapshot.groups.map((g) => [g.name, g.parent]));
  return (start: string | null): boolean => {
    const seen = new Set<string>();
    let cur = start;
    for (let hops = 0; cur && hops < MAX_HOPS; hops += 1) {
      if (cur === ROOT) return true;
      if (seen.has(cur)) return false;
      seen.add(cur);
      cur = parentOf.get(cur) ?? null;
    }
    return false;
  };
}

/** Ledgers whose parent chain, walked through the snapshot's groups, reaches Sundry Debtors. */
export function debtorLedgers(snapshot: TallySnapshot): TallySnapshot['ledgers'] {
  const reachesRoot = makeReachesRoot(snapshot);
  return snapshot.ledgers.filter((l) => reachesRoot(l.parent));
}

/** Groups that sit under Sundry Debtors (not Sundry Debtors itself). */
export function debtorGroups(snapshot: TallySnapshot): TallySnapshot['groups'] {
  const reachesRoot = makeReachesRoot(snapshot);
  return snapshot.groups.filter((g) => g.name !== ROOT && reachesRoot(g.parent));
}

/** A snapshot may flag ledgers as missing only when it is complete, for the expected company, and not empty. */
export function canMarkMissing(snapshot: TallySnapshot, expectedCompany: string | null): { ok: boolean; reason?: string } {
  if (!expectedCompany) return { ok: false, reason: 'No expected Tally company is set yet' };
  if (snapshot.company !== expectedCompany) return { ok: false, reason: `Snapshot is for ${snapshot.company}, not ${expectedCompany}` };
  if (!snapshot.complete) return { ok: false, reason: 'Snapshot is not marked complete' };
  if (debtorLedgers(snapshot).length === 0) return { ok: false, reason: 'Snapshot has no debtor ledgers' };
  return { ok: true };
}

const connectorBalance = z.object({ amount: z.string().nullable(), side: z.enum(['debit', 'credit']).nullable() }).nullable().optional();

/** Tally debit = the client owes the firm, so debit is positive. */
function signed(b: z.infer<typeof connectorBalance>): number | null {
  if (!b || b.amount === null || b.amount === undefined) return null;
  const n = Number(b.amount);
  if (!Number.isFinite(n)) return null;
  if (b.side === 'credit') return -n;
  return n;
}

const connectorFileSchema = z.object({
  company: z.string().min(1).max(200),
  complete: z.boolean().optional(),
  asOf: isoDate.optional(),
  groups: z.array(z.object({ name: z.string().min(1), tallyGuid: z.string().min(1), parent: z.string().nullable().optional() })),
  ledgers: z.array(z.object({
    name: z.string().min(1), tallyGuid: z.string().min(1), parent: z.string().nullable().optional(),
    incomeTaxNumber: z.string().nullable().optional(), aliases: z.array(z.string()).optional(),
    closingBalance: connectorBalance,
  })),
  bills: z.array(z.object({
    ledgerName: z.string().min(1), reference: z.string().min(1), billDate: isoDate, dueDate: isoDate,
    isAdvance: z.boolean().nullable().optional(), closingBalance: connectorBalance,
  })).optional(),
  invoices: z.array(invoiceSchema).optional(),
  receipts: z.array(receiptSchema).optional(),
  monthlyOutflows: z.array(z.object({ month: z.string().regex(/^\d{4}-\d{2}$/), amount: z.number().nonnegative() })).optional(),
});

/** Convert a file made from the connector's group and ledger records into a TallySnapshot. */
export function snapshotFromConnectorFile(raw: unknown): { ok: true; snapshot: TallySnapshot } | { ok: false; error: string } {
  const parsed = connectorFileSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Not a valid snapshot file' };
  const f = parsed.data;
  return {
    ok: true,
    snapshot: {
      company: f.company,
      complete: f.complete === true,
      asOf: f.asOf,
      groups: f.groups.map((g) => ({ guid: g.tallyGuid, name: g.name, parent: g.parent ?? null })),
      ledgers: f.ledgers.map((l) => ({ guid: l.tallyGuid, name: l.name, parent: l.parent ?? null, incomeTaxNumber: l.incomeTaxNumber ?? null, aliases: l.aliases ?? [], closingBalance: signed(l.closingBalance) })),
      bills: f.bills?.map((b) => ({ ledgerName: b.ledgerName, reference: b.reference, billDate: b.billDate, dueDate: b.dueDate, isAdvance: b.isAdvance === true, amount: signed(b.closingBalance) ?? 0 })),
      invoices: f.invoices,
      receipts: f.receipts,
      monthlyOutflows: f.monthlyOutflows,
    },
  };
}
