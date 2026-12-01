import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cashAccountsFrom, monthlyOutflowsFrom, typicalDelays, expectedReceiptDate, buildForecast, weeklyOutflowFrom } from '@/lib/services/cash-flow';

describe('cashAccountsFrom', () => {
  const groups = [
    { guid: 'g1', name: 'Bank Accounts', parent: null },
    { guid: 'g2', name: 'HDFC group', parent: 'Bank Accounts' },
    { guid: 'g3', name: 'Cash-in-Hand', parent: null },
    { guid: 'g4', name: 'Sundry Debtors', parent: null },
    { guid: 'g5', name: 'Bank OD Accounts', parent: 'Loans (Liability)' },
  ];
  const l = (guid: string, parent: string | null, bal: number | null) => ({ guid, name: guid, parent, incomeTaxNumber: null, aliases: [], closingBalance: bal });
  it('picks bank and cash ledgers through the group chain and ignores the rest', () => {
    const r = cashAccountsFrom({ groups, ledgers: [l('a', 'Bank Accounts', 100), l('b', 'HDFC group', -20), l('c', 'Cash-in-Hand', 5), l('d', 'Sundry Debtors', 9), l('e', 'Bank OD Accounts', -50), l('f', 'Bank Accounts', null)] });
    assert.deepEqual(r.map((x) => [x.guid, x.kind, x.balance]), [['a', 'bank', 100], ['b', 'bank', -20], ['c', 'cash', 5]]);
  });
});

describe('monthlyOutflowsFrom', () => {
  it('sums payment amounts per month', () => {
    const r = monthlyOutflowsFrom([{ date: '2026-10-03', amount: 100 }, { date: '2026-10-20', amount: 50.5 }, { date: '2026-11-01', amount: 10 }]);
    assert.deepEqual(r, [{ month: '2026-10', amount: 150.5 }, { month: '2026-11', amount: 10 }]);
  });
});

describe('weeklyOutflowFrom', () => {
  it('averages up to the last three finished months and ignores the current one', () => {
    const w = weeklyOutflowFrom([{ month: '2026-08', amount: 9999 }, { month: '2026-09', amount: 1000 }, { month: '2026-10', amount: 2000 }, { month: '2026-11', amount: 3000 }, { month: '2026-12', amount: 5 }], '2026-12-02');
    assert.equal(w, Math.round((2000 / (52 / 12)) * 100) / 100);
  });
  it('is null when no month has finished', () => {
    assert.equal(weeklyOutflowFrom([{ month: '2026-12', amount: 5 }], '2026-12-02'), null);
  });
});

describe('typicalDelays', () => {
  it('uses each ledger median days from due date to clearing, and the firm median as a fallback', () => {
    const r = typicalDelays([
      { ledgerGuid: 'A', dueDate: '2026-01-01', clearedOn: '2026-01-11' },
      { ledgerGuid: 'A', dueDate: '2026-02-01', clearedOn: '2026-02-21' },
      { ledgerGuid: 'A', dueDate: '2026-03-01', clearedOn: '2026-03-16' },
      { ledgerGuid: 'B', dueDate: '2026-01-01', clearedOn: '2026-01-31' },
    ]);
    assert.equal(r.byLedger.get('A'), 15);
    assert.equal(r.firmMedian, 17.5);
  });
  it('never goes below zero', () => {
    assert.equal(typicalDelays([{ ledgerGuid: 'A', dueDate: '2026-01-10', clearedOn: '2026-01-01' }]).byLedger.get('A'), 0);
  });
});

describe('expectedReceiptDate', () => {
  it('uses the promise date when there is one', () => {
    assert.equal(expectedReceiptDate({ today: '2026-12-01', dueDate: '2026-11-01', delay: 10, promiseDate: '2026-12-10' }), '2026-12-10');
  });
  it('is the due date plus the typical delay when that is still ahead', () => {
    assert.equal(expectedReceiptDate({ today: '2026-12-01', dueDate: '2026-12-05', delay: 10, promiseDate: null }), '2026-12-15');
  });
  it('pushes an overdue bill two weeks out when its typical date has passed', () => {
    assert.equal(expectedReceiptDate({ today: '2026-12-01', dueDate: '2026-10-01', delay: 10, promiseDate: null }), '2026-12-15');
  });
  it('ignores a promise date in the past', () => {
    assert.equal(expectedReceiptDate({ today: '2026-12-01', dueDate: '2026-12-05', delay: 0, promiseDate: '2026-11-20' }), '2026-12-05');
  });
});

describe('buildForecast', () => {
  const base = { today: '2026-12-01', openingCash: 1000, minCash: 0, weeks: 13, weeklyOutflow: 100 };
  it('has thirteen weeks starting today and carries the balance forward', () => {
    const f = buildForecast({ ...base, receipts: [{ date: '2026-12-03', amount: 500 }, { date: '2026-12-12', amount: 300 }] });
    assert.equal(f.weeks.length, 13);
    assert.equal(f.weeks[0].start, '2026-12-01');
    assert.equal(f.weeks[0].end, '2026-12-07');
    assert.deepEqual([f.weeks[0].inflow, f.weeks[0].outflow, f.weeks[0].closing], [500, 100, 1400]);
    assert.deepEqual([f.weeks[1].inflow, f.weeks[1].closing], [300, 1600]);
    assert.equal(f.weeks[2].closing, 1500);
  });
  it('counts receipts after the horizon separately', () => {
    const f = buildForecast({ ...base, receipts: [{ date: '2027-06-01', amount: 900 }] });
    assert.equal(f.laterInflow, 900);
    assert.equal(f.weeks.reduce((s, w) => s + w.inflow, 0), 0);
  });
  it('finds the lowest point and the first week below the minimum', () => {
    const f = buildForecast({ ...base, openingCash: 250, minCash: 100, receipts: [] });
    assert.equal(f.lowest.closing, 250 - 100 * 13);
    assert.equal(f.firstBelowMin?.start, '2026-12-08');
  });
  it('reports no week below the minimum when cash stays above it', () => {
    assert.equal(buildForecast({ ...base, receipts: [{ date: '2026-12-02', amount: 5000 }] }).firstBelowMin, null);
  });
});
