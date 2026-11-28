import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { daysBetween, bucketFor, summarizeLedger, summarizeClient, type BillIn } from '../lib/services/collections-math';

const bill = (reference: string, dueDate: string, amount: number, over: Partial<BillIn> = {}): BillIn => ({
  reference, billDate: '2026-04-01', dueDate, amount, isAdvance: false, ...over,
});

describe('daysBetween and bucketFor', () => {
  test('daysBetween counts whole days between two ISO dates', () => {
    assert.equal(daysBetween('2026-05-01', '2026-05-31'), 30);
    assert.equal(daysBetween('2026-05-31', '2026-05-01'), -30);
    assert.equal(daysBetween('2026-03-01', '2026-04-01'), 31);
  });
  test('bucket boundaries: not due up to the due date, then 1-30, 31-60, 61-90 and 90 plus', () => {
    assert.equal(bucketFor(-5), 'not_due');
    assert.equal(bucketFor(0), 'not_due');
    assert.equal(bucketFor(1), 'd1_30');
    assert.equal(bucketFor(30), 'd1_30');
    assert.equal(bucketFor(31), 'd31_60');
    assert.equal(bucketFor(60), 'd31_60');
    assert.equal(bucketFor(61), 'd61_90');
    assert.equal(bucketFor(90), 'd61_90');
    assert.equal(bucketFor(91), 'd90_plus');
  });
});

describe('summarizeLedger', () => {
  const asOf = '2026-11-28';
  test('splits owed from unapplied credit and ages only what is owed', () => {
    const s = summarizeLedger(
      [bill('A', '2026-11-30', 1000), bill('B', '2026-10-20', 2000), bill('ADV', '2026-05-01', -500, { isAdvance: true })],
      2500, asOf,
    );
    assert.equal(s.owed, 3000);
    assert.equal(s.credit, 500);
    assert.equal(s.net, 2500);
    assert.equal(s.buckets.not_due, 1000);
    assert.equal(s.buckets.d31_60, 2000);
    assert.equal(s.buckets.d1_30, 0);
    assert.equal(s.oldestOverdueDays, 39);
    assert.equal(s.billCount, 3);
  });
  test('reconciles when the open bills match the ledger balance to within a rupee, and says how far off it is when not', () => {
    assert.equal(summarizeLedger([bill('A', '2026-11-30', 1000)], 1000.4, asOf).reconciles, true);
    const off = summarizeLedger([bill('A', '2026-11-30', 1000)], 1500, asOf);
    assert.equal(off.reconciles, false);
    assert.equal(off.difference, -500); // open bills (1,000) minus ledger balance (1,500)
  });
  test('without a ledger balance the result is unknown, not true', () => {
    const s = summarizeLedger([bill('A', '2026-11-30', 1000)], null, asOf);
    assert.equal(s.reconciles, null);
    assert.equal(s.difference, null);
  });
  test('money is summed in paise so 0.1 + 0.2 is 0.3', () => {
    const s = summarizeLedger([bill('A', '2026-11-30', 0.1), bill('B', '2026-11-30', 0.2)], 0.3, asOf);
    assert.equal(s.owed, 0.3);
    assert.equal(s.reconciles, true);
  });
  test('no bills gives zeros and oldest overdue of zero', () => {
    const s = summarizeLedger([], 0, asOf);
    assert.equal(s.net, 0);
    assert.equal(s.oldestOverdueDays, 0);
    assert.equal(s.reconciles, true);
  });
  test('bills are returned oldest due first, each with days overdue and bucket', () => {
    const s = summarizeLedger([bill('NEW', '2026-11-30', 10), bill('OLD', '2026-06-01', 10)], null, asOf);
    assert.deepEqual(s.bills.map((b) => b.reference), ['OLD', 'NEW']);
    assert.equal(s.bills[0].daysOverdue, 180);
    assert.equal(s.bills[0].bucket, 'd90_plus');
  });
});

describe('summarizeClient', () => {
  test('adds up several ledgers and reconciles only when every ledger does', () => {
    const a = summarizeLedger([bill('A', '2026-10-01', 100)], 100, '2026-11-28');
    const b = summarizeLedger([bill('B', '2026-11-30', 50)], 70, '2026-11-28');
    const c = summarizeClient([a, b]);
    assert.equal(c.owed, 150);
    assert.equal(c.net, 150);
    assert.equal(c.reconciles, false);
    assert.equal(c.buckets.d1_30 + c.buckets.d31_60, 100);
    assert.equal(c.oldestOverdueDays, 58);
  });
});
