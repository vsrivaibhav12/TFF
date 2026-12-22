import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { BillItem } from '@/lib/services/billing-view';
import { summarizeByClient, summarizeByGroup } from '@/lib/services/billing-view';
import { parseListQuery, applyFilters, ageingTotals, sortClients, sortGroups, sortBills, riskClass, listQueryToParams } from '@/lib/services/billing-list';

function bill(o: Partial<BillItem>): BillItem {
  return {
    ledgerGuid: 'l1', reference: 'B1', clientId: 'c1', clientName: 'Alpha', groupName: 'G1', status: 'open', billDate: '2026-01-01', dueDate: '2026-01-31',
    originalAmount: 1000, openAmount: 1000, paidInTally: 0, partlyPaid: false, daysOverdue: 0, bucket: 'not_due', stage: 'sent', tag: 'none', extraPaid: 0,
    claimedPending: 0, assignedTo: null, assigneeName: null, sentOn: null, nextFollowUpDate: null, followUpState: 'none', promiseDate: null, promiseAmount: null,
    promiseMissed: false, isNew: false, ...o,
  };
}

const items = [
  bill({ reference: 'A', clientId: 'c1', clientName: 'Alpha', groupName: 'G1', openAmount: 500, daysOverdue: 10, bucket: 'd1_30', assignedTo: 'u1', followUpState: 'overdue' }),
  bill({ reference: 'B', clientId: 'c1', clientName: 'Alpha', groupName: 'G1', openAmount: 2000, daysOverdue: 95, bucket: 'd90_plus', assignedTo: 'u2' }),
  bill({ reference: 'C', clientId: 'c2', clientName: 'Beta', groupName: null, openAmount: 800, daysOverdue: 0, bucket: 'not_due' }),
  bill({ reference: 'D', clientId: 'c3', clientName: 'Gamma', groupName: 'G2', openAmount: 300, daysOverdue: 45, bucket: 'd31_60', stage: 'promised', promiseMissed: true, assignedTo: 'u1' }),
];

describe('parseListQuery', () => {
  it('reads known values and drops unknown ones', () => {
    const q = parseListQuery({ q: ' Al ', bucket: 'd90_plus', stage: 'bogus', assignee: 'me', attention: '1', min: '1000', sort: 'open', dir: 'asc' });
    assert.equal(q.q, 'al');
    assert.equal(q.bucket, 'd90_plus');
    assert.equal(q.stage, '');
    assert.equal(q.assignee, 'me');
    assert.equal(q.attention, true);
    assert.equal(q.min, 1000);
    assert.equal(q.sort, 'open');
    assert.equal(q.dir, 'asc');
  });
  it('defaults to descending and ignores a negative or non-numeric minimum', () => {
    const q = parseListQuery({ min: '-5', dir: 'sideways' });
    assert.equal(q.min, 0);
    assert.equal(q.dir, 'desc');
  });
  it('round-trips through params without losing a filter', () => {
    const q = parseListQuery({ bucket: 'd31_60', assignee: 'none', min: '250', sort: 'days', dir: 'asc' });
    const p = listQueryToParams(q);
    assert.deepEqual(parseListQuery(Object.fromEntries(p)), { ...q, q: q.q });
  });
});

describe('applyFilters', () => {
  const base = parseListQuery({});
  it('filters by ageing bucket', () => assert.deepEqual(applyFilters(items, { ...base, bucket: 'd90_plus' }, 'u1').map((i) => i.reference), ['B']));
  it('filters by stage', () => assert.deepEqual(applyFilters(items, { ...base, stage: 'promised' }, 'u1').map((i) => i.reference), ['D']));
  it('filters to my bills', () => assert.deepEqual(applyFilters(items, { ...base, assignee: 'me' }, 'u1').map((i) => i.reference), ['A', 'D']));
  it('filters to unassigned bills', () => assert.deepEqual(applyFilters(items, { ...base, assignee: 'none' }, 'u1').map((i) => i.reference), ['C']));
  it('filters to a named person', () => assert.deepEqual(applyFilters(items, { ...base, assignee: 'u2' }, 'u1').map((i) => i.reference), ['B']));
  it('new keeps only what the latest sync brought in, and survives the URL', () => {
    assert.equal(parseListQuery({ new: '1' }).fresh, true);
    assert.equal(listQueryToParams({ ...base, fresh: true }).get('new'), '1');
    assert.deepEqual(applyFilters(items.map((i, n) => ({ ...i, isNew: n === 1 })), { ...base, fresh: true }, 'u1').map((i) => i.reference), [items[1].reference]);
  });
  it('attention keeps follow-ups due and missed promises', () => assert.deepEqual(applyFilters(items, { ...base, attention: true }, 'u1').map((i) => i.reference), ['A', 'D']));
  it('minimum amount applies to the open amount', () => assert.deepEqual(applyFilters(items, { ...base, min: 800 }, 'u1').map((i) => i.reference), ['B', 'C']));
  it('group filter treats a missing group as No group', () => assert.deepEqual(applyFilters(items, { ...base, group: 'No group' }, 'u1').map((i) => i.reference), ['C']));
  it('search matches client or bill reference', () => {
    assert.deepEqual(applyFilters(items, { ...base, q: 'gam' }, 'u1').map((i) => i.reference), ['D']);
    assert.deepEqual(applyFilters(items, { ...base, q: 'b' }, 'u1').map((i) => i.reference), ['B', 'C']);
  });
});

describe('ageingTotals', () => {
  it('sums open bills into the five buckets in order and ignores cleared bills', () => {
    const r = ageingTotals([...items, bill({ reference: 'Z', status: 'cleared', openAmount: 0, bucket: 'not_due' })]);
    assert.deepEqual(r.map((b) => [b.bucket, b.amount, b.bills]), [['not_due', 800, 1], ['d1_30', 500, 1], ['d31_60', 300, 1], ['d61_90', 0, 0], ['d90_plus', 2000, 1]]);
  });
});

describe('riskClass', () => {
  it('classifies by oldest overdue bill, and a missed promise raises it', () => {
    assert.equal(riskClass(0, false), 'current');
    assert.equal(riskClass(12, false), 'watch');
    assert.equal(riskClass(40, false), 'overdue');
    assert.equal(riskClass(95, false), 'critical');
    assert.equal(riskClass(12, true), 'overdue');
    assert.equal(riskClass(40, true), 'critical');
    assert.equal(riskClass(0, true), 'watch');
  });
});

describe('rollups carry ageing and risk', () => {
  it('clients get bucket totals and a risk class', () => {
    const rows = summarizeByClient(items);
    const alpha = rows.find((r) => r.clientId === 'c1')!;
    assert.equal(alpha.buckets.d90_plus, 2000);
    assert.equal(alpha.buckets.d1_30, 500);
    assert.equal(alpha.risk, 'critical');
    assert.equal(rows.find((r) => r.clientId === 'c2')!.risk, 'current');
    assert.equal(rows.find((r) => r.clientId === 'c3')!.risk, 'critical');
  });
  it('groups get bucket totals', () => {
    const g = summarizeByGroup(items).find((r) => r.group === 'G1')!;
    assert.equal(g.buckets.d90_plus, 2000);
  });
});

describe('sorting', () => {
  it('sorts clients by any column in either direction, name as the tie-break', () => {
    const rows = summarizeByClient(items);
    assert.deepEqual(sortClients(rows, 'open', 'desc').map((r) => r.clientId), ['c1', 'c2', 'c3']);
    assert.deepEqual(sortClients(rows, 'open', 'asc').map((r) => r.clientId), ['c3', 'c2', 'c1']);
    assert.deepEqual(sortClients(rows, 'oldest', 'desc').map((r) => r.clientId), ['c1', 'c3', 'c2']);
    assert.deepEqual(sortClients(rows, 'name', 'asc').map((r) => r.clientName), ['Alpha', 'Beta', 'Gamma']);
  });
  it('an unknown client sort key falls back to the open amount', () => {
    const rows = summarizeByClient(items);
    assert.deepEqual(sortClients(rows, 'nonsense', 'desc').map((r) => r.clientId), ['c1', 'c2', 'c3']);
  });
  it('sorts groups', () => {
    const rows = summarizeByGroup(items);
    assert.deepEqual(sortGroups(rows, 'name', 'asc').map((r) => r.group), ['G1', 'G2', 'No group']);
  });
  it('sorts bills, with empty dates last whichever way', () => {
    const open = items.filter((i) => i.status === 'open');
    assert.deepEqual(sortBills(open, 'days', 'desc').map((i) => i.reference), ['B', 'D', 'A', 'C']);
    assert.deepEqual(sortBills(open, 'amount', 'asc').map((i) => i.reference), ['D', 'A', 'C', 'B']);
    const withDates = [bill({ reference: 'X', nextFollowUpDate: '2026-12-05' }), bill({ reference: 'Y', nextFollowUpDate: null }), bill({ reference: 'W', nextFollowUpDate: '2026-12-01' })];
    assert.deepEqual(sortBills(withDates, 'followup', 'asc').map((i) => i.reference), ['W', 'X', 'Y']);
    assert.deepEqual(sortBills(withDates, 'followup', 'desc').map((i) => i.reference), ['X', 'W', 'Y']);
  });
});
