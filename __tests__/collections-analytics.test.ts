import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { historyRow, promiseStats, staffPerformance, groupAgeing, type CaseFact, type AttemptFact } from '../lib/services/collections-analytics';
import { buildOutstanding } from '../lib/services/collections-view';

const asOf = '2026-11-28';

describe('historyRow', () => {
  const view = buildOutstanding({
    asOf,
    clients: [{ id: 'c1', name: 'A', groupName: 'Office Clients' }, { id: 'c2', name: 'B', groupName: 'Mithuna Clients' }],
    ledgers: [
      { guid: 'l1', name: 'L1', clientId: 'c1', groupName: 'Office Clients', closingBalance: 1000 },
      { guid: 'l2', name: 'L2', clientId: 'c2', groupName: 'Mithuna Clients', closingBalance: 500 },
    ],
    bills: [
      { ledgerGuid: 'l1', reference: 'A', billDate: '2026-04-01', dueDate: '2026-11-30', amount: 1000, isAdvance: false },
      { ledgerGuid: 'l2', reference: 'B', billDate: '2026-04-01', dueDate: '2026-06-01', amount: 500, isAdvance: false },
    ],
  });
  test('summarises one sync: totals, overdue, over 90 days, counts and open cases', () => {
    const r = historyRow(view, 2, asOf);
    assert.equal(r.asOf, asOf);
    assert.equal(r.owed, 1500);
    assert.equal(r.overdue, 500);
    assert.equal(r.d90Plus, 500);
    assert.equal(r.clientsOwing, 2);
    assert.equal(r.openCases, 2);
    assert.equal(r.notReconciling, 0);
  });
  test('keeps the split by Tally group so group trends survive later syncs', () => {
    const r = historyRow(view, 0, asOf);
    assert.deepEqual(r.byGroup.map((g) => [g.group, g.owed, g.d90Plus]).sort(), [['Mithuna Clients', 500, 500], ['Office Clients', 1000, 0]]);
  });
});

describe('groupAgeing', () => {
  test('puts clients without a group under No group', () => {
    const view = buildOutstanding({
      asOf,
      clients: [{ id: 'c1', name: 'A', groupName: null }],
      ledgers: [{ guid: 'l1', name: 'L1', clientId: 'c1', groupName: null, closingBalance: 10 }],
      bills: [{ ledgerGuid: 'l1', reference: 'A', billDate: '2026-04-01', dueDate: '2026-11-01', amount: 10, isAdvance: false }],
    });
    assert.equal(groupAgeing(view)[0].group, 'No group');
  });
});

const fact = (over: Partial<CaseFact> = {}): CaseFact => ({
  id: 'k1', clientId: 'c1', assignedTo: 'u1', status: 'open', amountAtOpen: 1000,
  createdAt: '2026-11-01T00:00:00Z', closedAt: null, closedReason: null, ...over,
});
const att = (over: Partial<AttemptFact> = {}): AttemptFact => ({ caseId: 'k1', performedBy: 'u1', performedAt: '2026-11-02T00:00:00Z', outcome: 'no_answer', promiseDate: null, ...over });

describe('promiseStats', () => {
  test('a promise is kept when the case closed as paid by the promised date plus two days of grace', () => {
    const r = promiseStats([fact({ status: 'closed', closedReason: 'paid', closedAt: '2026-11-11T10:00:00Z' })], [att({ outcome: 'promised', promiseDate: '2026-11-10' })], asOf);
    assert.deepEqual(r, { made: 1, kept: 1, missed: 0, pending: 0 });
  });
  test('missed once the grace has passed without payment; pending before the date', () => {
    const r = promiseStats(
      [fact({ id: 'k1' }), fact({ id: 'k2' })],
      [att({ caseId: 'k1', outcome: 'promised', promiseDate: '2026-11-10' }), att({ caseId: 'k2', outcome: 'promised', promiseDate: '2026-12-10' })],
      asOf,
    );
    assert.deepEqual(r, { made: 2, kept: 0, missed: 1, pending: 1 });
  });
  test('attempts that are not promises are ignored', () => {
    assert.equal(promiseStats([fact()], [att()], asOf).made, 0);
  });
});

describe('staffPerformance', () => {
  test('counts open cases, attempts, cases closed as paid, amount recovered and average days to close per assignee', () => {
    const cases = [
      fact({ id: 'a', assignedTo: 'u1', status: 'closed', closedReason: 'paid', closedAt: '2026-11-11T00:00:00Z', amountAtOpen: 4000 }),
      fact({ id: 'b', assignedTo: 'u1', status: 'open' }),
      fact({ id: 'c', assignedTo: 'u2', status: 'closed', closedReason: 'written_off', closedAt: '2026-11-05T00:00:00Z', amountAtOpen: 900 }),
    ];
    const attempts = [att({ caseId: 'a', performedBy: 'u1' }), att({ caseId: 'a', performedBy: 'u1' }), att({ caseId: 'c', performedBy: 'u2' })];
    const rows = staffPerformance(cases, attempts, new Map([['u1', 'Asha'], ['u2', 'Ravi']]));
    const u1 = rows.find((r) => r.userId === 'u1')!;
    assert.equal(u1.name, 'Asha');
    assert.equal(u1.casesOpen, 1);
    assert.equal(u1.casesClosedPaid, 1);
    assert.equal(u1.recoveredAmount, 4000);
    assert.equal(u1.attempts, 2);
    assert.equal(u1.avgDaysToClose, 10);
    const u2 = rows.find((r) => r.userId === 'u2')!;
    assert.equal(u2.casesClosedPaid, 0);
    assert.equal(u2.recoveredAmount, 0);
    assert.equal(u2.avgDaysToClose, null);
  });
  test('cases with no assignee are grouped as Unassigned and rows are sorted by amount recovered', () => {
    const rows = staffPerformance([fact({ assignedTo: null }), fact({ id: 'z', assignedTo: 'u1', status: 'closed', closedReason: 'paid', closedAt: '2026-11-03T00:00:00Z', amountAtOpen: 50 })], [], new Map([['u1', 'Asha']]));
    assert.equal(rows[0].name, 'Asha');
    assert.equal(rows.some((r) => r.name === 'Unassigned'), true);
  });
});
