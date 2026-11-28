import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { findUnbilled, DEFAULT_GAP_DAYS, DEFAULT_MIN_TASKS } from '../lib/services/unbilled';

const today = '2026-11-28';
const clients = [
  { id: 'c1', name: 'Alpha', groupName: 'Office Clients' },
  { id: 'c2', name: 'Beta', groupName: null },
  { id: 'c3', name: 'Gamma', groupName: null },
];
const work = (clientId: string, completedDate: string) => ({ clientId, completedDate });
const inv = (clientId: string, date: string, amount = 1000) => ({ clientId, date, amount });
const run = (over: Partial<Parameters<typeof findUnbilled>[0]>) => findUnbilled({
  // The original loose rule, so each test states what it is about; the defaults are tested at the end.
  clients, work: [], invoices: [], today, linkedClientIds: new Set(['c1', 'c2', 'c3']), gapDays: 45, minTasksSince: 1, ...over,
});
const runDefaults = (over: Partial<Parameters<typeof findUnbilled>[0]>) => findUnbilled({
  clients, work: [], invoices: [], today, linkedClientIds: new Set(['c1', 'c2', 'c3']), ...over,
});

describe('findUnbilled', () => {
  test('work completed this year but no invoice at all is never_invoiced', () => {
    const r = run({ work: [work('c1', '2026-06-01'), work('c1', '2026-08-01')] });
    assert.equal(r.length, 1);
    assert.equal(r[0].flag, 'never_invoiced');
    assert.equal(r[0].tasksCompleted, 2);
    assert.equal(r[0].lastInvoice, null);
  });
  test('review focus: recent work with no invoice yet is not flagged, so early in the financial year not everyone is listed', () => {
    assert.deepEqual(run({ work: [work('c1', '2026-11-20')] }), []);
    assert.equal(run({ work: [work('c1', '2026-11-20')], gapDays: 5 }).length, 1);
    assert.equal(runDefaults({ work: [work('c1', '2026-09-01')] }).length, 0); // 88 days, under the 90 day default
  });
  test('work completed after the last invoice, once the gap is long enough, is work_after_last_invoice', () => {
    const r = run({ work: [work('c1', '2026-09-10'), work('c1', '2026-10-05')], invoices: [inv('c1', '2026-08-20'), inv('c1', '2026-09-01', 2500)] });
    assert.equal(r[0].flag, 'work_after_last_invoice');
    assert.equal(r[0].tasksSinceLastInvoice, 2);
    assert.equal(r[0].lastInvoice, '2026-09-01');
    assert.equal(r[0].daysSinceLastInvoice, 88);
    assert.equal(r[0].invoicedTotal, 3500);
  });
  test('a recent invoice is not flagged even with later work, and work before the last invoice is covered', () => {
    assert.equal(run({ work: [work('c1', '2026-11-20')], invoices: [inv('c1', '2026-11-10')] }).length, 0);
    assert.equal(run({ work: [work('c1', '2026-05-10')], invoices: [inv('c1', '2026-09-01')] }).length, 0);
  });
  test('clients with no completed work are never listed', () => {
    assert.deepEqual(run({ invoices: [inv('c1', '2026-01-01')] }), []);
  });
  test('review focus: clients that are not linked to Tally are not called never invoiced', () => {
    const r = run({ work: [work('c1', '2026-06-01')], linkedClientIds: new Set(['c2']) });
    assert.deepEqual(r, []);
  });
  test('sorted: never invoiced first (most work first), then the longest gaps', () => {
    const r = run({
      work: [work('c1', '2026-09-10'), work('c2', '2026-06-01'), work('c2', '2026-06-02'), work('c3', '2026-06-01')],
      invoices: [inv('c1', '2026-08-01')],
    });
    assert.deepEqual(r.map((x) => x.clientId), ['c2', 'c3', 'c1']);
  });
  test('the gap in days is configurable', () => {
    const base = { work: [work('c1', '2026-11-20')], invoices: [inv('c1', '2026-11-10')] };
    assert.equal(run({ ...base, gapDays: 10 }).length, 1);
    assert.equal(run({ ...base, gapDays: 45 }).length, 0);
  });
  test('the number of tasks since the last invoice is configurable', () => {
    const base = { work: [work('c1', '2026-09-10')], invoices: [inv('c1', '2026-09-01')] };
    assert.equal(run({ ...base, minTasksSince: 1 }).length, 1);
    assert.equal(run({ ...base, minTasksSince: 2 }).length, 0);
  });
  test('defaults: over 90 days since the last invoice and at least 2 tasks since; never invoiced is always listed', () => {
    assert.equal(DEFAULT_GAP_DAYS, 90);
    assert.equal(DEFAULT_MIN_TASKS, 2);
    const invoices = [inv('c1', '2026-07-01'), inv('c2', '2026-07-01')];
    const w = [work('c1', '2026-08-01'), work('c1', '2026-09-01'), work('c2', '2026-08-01'), work('c3', '2026-08-01')];
    assert.deepEqual(runDefaults({ work: w, invoices }).map((r) => r.clientId), ['c3', 'c1']);
  });
});
