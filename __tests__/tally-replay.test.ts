// The same snapshots must always give the same result. A change here means the sync now behaves differently.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { makeTallySyncService } from '../lib/services/tally-sync-service';
import { planClaimUpdates } from '../lib/services/billing-reconcile';
import type { TallySnapshot } from '../lib/services/tally-snapshot';

const COMPANY = 'Sample Practice';
const prime = { id: 'u1', is_prime_admin: true };
const snap = (over: Partial<TallySnapshot> = {}): TallySnapshot => ({
  company: COMPANY, complete: true, asOf: '2026-12-24',
  groups: [{ guid: 'g1', name: 'Office Clients', parent: 'Sundry Debtors' }],
  ledgers: [{ guid: 'l1', name: 'Sample Co', parent: 'Office Clients', incomeTaxNumber: 'AAAPA1111A', aliases: [], closingBalance: 100 }],
  bills: [{ ledgerName: 'Sample Co', reference: 'B1', billDate: '2026-12-01', dueDate: '2026-12-15', amount: 100, isAdvance: false }],
  ...over,
});

/** A small stand-in for the bill table that behaves like the real one: upsert reopens, clearing keeps the row. */
function store() {
  const bills = new Map<string, { status: string; amount: number; cleared_on: string | null; seen: string }>();
  let hooks = 0;
  const none = async () => 0;
  const repo: any = {
    getExpectedCompany: async () => COMPANY, listLedgers: async () => [], upsertGroups: none, upsertLedgers: none, markMissing: none, recordRun: none,
    upsertReceipts: none, countStaleReceipts: none, deleteUnseenReceipts: none, upsertInvoices: none, countStaleInvoices: none, deleteUnseenInvoices: none,
    replaceCashAccounts: none, upsertMonthlyOutflows: none,
    upsertBills: async (rows: any[]) => rows.forEach((r) => bills.set(`${r.ledger_guid}|${r.reference}`, { status: 'open', amount: r.amount, cleared_on: null, seen: r.last_seen_at })),
    listStaleBills: async (at: string) => [...bills].filter(([, b]) => b.status === 'open' && b.seen < at).map(([k]) => ({ ledger_guid: k.split('|')[0], reference: k.split('|')[1] })),
    countStaleBills: async (at: string) => [...bills.values()].filter((b) => b.status === 'open' && b.seen < at).length,
    markBillsCleared: async (rows: any[]) => rows.forEach((r) => Object.assign(bills.get(`${r.ledger_guid}|${r.reference}`)!, { status: 'cleared', cleared_on: r.cleared_on })),
  };
  const svc = makeTallySyncService({ repo, audit: async () => {}, afterBillsSynced: async () => { hooks += 1; return 0; } });
  const run = async (s: TallySnapshot) => { await new Promise((r) => setTimeout(r, 3)); return svc.ingestSnapshot(prime, s, 'scheduled'); };
  const state = () => Object.fromEntries([...bills].map(([k, b]) => [k, `${b.status} ${b.amount}${b.cleared_on ? ` ${b.cleared_on}` : ''}`]));
  return { run, state, hooks: () => hooks };
}

describe('Tally replay', () => {
  it('a new bill, a part payment, then cleared on the date of the receipt', async () => {
    const s = store();
    await s.run(snap());
    assert.deepEqual(s.state(), { 'l1|B1': 'open 100' });
    await s.run(snap({ bills: [{ ...snap().bills![0], amount: 40 }] }));
    assert.deepEqual(s.state(), { 'l1|B1': 'open 40' });
    const r = await s.run(snap({
      bills: [{ ...snap().bills![0], reference: 'B2', amount: 70 }],
      receipts: [{ guid: 'r1', partyName: 'Sample Co', date: '2026-12-20', amount: 40, allocations: [{ reference: 'B1', amount: 40 }] }] as TallySnapshot['receipts'],
    }));
    assert.deepEqual(s.state(), { 'l1|B1': 'cleared 40 2026-12-20', 'l1|B2': 'open 70' });
    assert.equal(r.billsCleared, 1);
    assert.equal(s.hooks(), 3);
  });

  it('an incomplete snapshot clears nothing and checks no payments', async () => {
    const s = store();
    await s.run(snap());
    await s.run(snap({ complete: false, bills: [] }));
    assert.deepEqual(s.state(), { 'l1|B1': 'open 100' });
    assert.equal(s.hooks(), 1);
  });

  it('no bills while money is still owed is a bad read: every bill is kept', async () => {
    const s = store();
    await s.run(snap());
    const r = await s.run(snap({ bills: [] }));
    assert.deepEqual(s.state(), { 'l1|B1': 'open 100' });
    assert.ok(r.billsDeleteSkippedReason);
  });

  it('another company changes nothing', async () => {
    const s = store();
    await s.run(snap());
    await assert.rejects(s.run(snap({ company: 'Someone Else', bills: [] })), (e: any) => e.code === 'WRONG_COMPANY');
    assert.deepEqual(s.state(), { 'l1|B1': 'open 100' });
  });

  it('payments people reported: covered by Tally is confirmed, missing after 3 days is flagged, and the client follows the ledger', () => {
    const bill = (reference: string, openAmount: number, clientId = 'c1') => ({ ledgerGuid: 'l1', reference, clientId, status: 'open' as const, billDate: '2026-12-01', dueDate: '2026-12-15', originalAmount: 100, openAmount });
    const claim = (reference: string, id: string) => ({ ledgerGuid: 'l1', reference, id, amount: 60, paidOn: '2026-12-10', status: 'claimed' as const });
    const out = planClaimUpdates({ asOf: '2026-12-24', tracking: [], claims: [claim('B1', 'x'), claim('B2', 'y')], bills: [bill('B1', 40, 'c2'), bill('B2', 100, 'c2')] });
    assert.deepEqual(out.map((u) => [u.claimId, u.to, u.clientId]), [['x', 'confirmed', 'c2'], ['y', 'unposted', 'c2']]);
  });
});
