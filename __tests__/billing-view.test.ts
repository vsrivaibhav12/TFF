import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildBillItems, summarizeByClient, summarizeByGroup, totalsFor, describeEvent, type BillItem } from '../lib/services/billing-view';

const asOf = '2026-12-01';
const clients = [
  { id: 'c1', name: 'Alpha Traders', groupName: 'Office Clients' },
  { id: 'c2', name: 'Beta Stores', groupName: 'Office Clients' },
  { id: 'c3', name: 'Gamma', groupName: null },
];
const bill = (reference: string, clientId: string, over: Record<string, unknown> = {}) => ({
  ledgerGuid: `L-${clientId}`, reference, clientId, status: 'open' as const, billDate: '2026-09-01', dueDate: '2026-10-01', originalAmount: 10000, openAmount: 10000, ...over,
});
const track = (reference: string, clientId: string, over: Record<string, unknown> = {}) => ({
  ledgerGuid: `L-${clientId}`, reference, assignedTo: null, sentOn: null, lastFollowUpOn: null, nextFollowUpDate: null, promiseDate: null, promiseAmount: null, acknowledgedExtra: 0, ...over,
});
const claim = (reference: string, clientId: string, over: Record<string, unknown> = {}) => ({
  ledgerGuid: `L-${clientId}`, reference, id: `cl-${reference}`, amount: 1000, paidOn: '2026-11-29', status: 'claimed' as const, ...over,
});
const build = (over: Record<string, unknown> = {}) => buildBillItems({
  asOf, clients, bills: [bill('INV1', 'c1')], tracking: [], claims: [], names: new Map([['u1', 'Asha']]), ...over,
} as any);
const one = (over: Record<string, unknown> = {}): BillItem => build(over)[0];

describe('buildBillItems', () => {
  test('an open bill gets its client, group, age, bucket and the not sent stage', () => {
    const b = one();
    assert.equal(b.clientName, 'Alpha Traders');
    assert.equal(b.groupName, 'Office Clients');
    assert.equal(b.daysOverdue, 61);
    assert.equal(b.bucket, 'd61_90');
    assert.equal(b.stage, 'not_sent');
    assert.equal(b.partlyPaid, false);
    assert.equal(b.tag, 'none');
  });
  test('part payment: money Tally already took off the bill is shown, and ageing uses what is left', () => {
    const b = one({ bills: [bill('INV1', 'c1', { openAmount: 6000 })] });
    assert.equal(b.partlyPaid, true);
    assert.equal(b.paidInTally, 4000);
    assert.equal(b.openAmount, 6000);
    assert.equal(b.originalAmount, 10000);
  });
  test('tracking gives the stage, assignee name, dates and a missed promise', () => {
    const b = one({ tracking: [track('INV1', 'c1', { assignedTo: 'u1', sentOn: '2026-10-05', lastFollowUpOn: '2026-11-10', nextFollowUpDate: '2026-11-30', promiseDate: '2026-11-25', promiseAmount: 4000 })] });
    assert.equal(b.stage, 'promised');
    assert.equal(b.assigneeName, 'Asha');
    assert.equal(b.followUpState, 'overdue');
    assert.equal(b.promiseMissed, true);
    assert.equal(b.sentOn, '2026-10-05');
  });
  test('claims in progress sum into claimedPending, move the stage to claimed, and an old unmatched one is flagged unposted', () => {
    const b = one({ claims: [claim('INV1', 'c1', { amount: 3000, paidOn: '2026-11-10' }), claim('INV1', 'c1', { id: 'x2', amount: 1000, paidOn: '2026-11-30' })] });
    assert.equal(b.claimedPending, 4000);
    assert.equal(b.stage, 'claimed');
    assert.equal(b.tag, 'claim_unposted');
  });
  test('a claim Tally has already taken off the bill is confirmed and no longer pending', () => {
    const b = one({ bills: [bill('INV1', 'c1', { openAmount: 6000 })], claims: [claim('INV1', 'c1', { amount: 4000, paidOn: '2026-11-20' })] });
    assert.equal(b.claimedPending, 0);
    assert.equal(b.tag, 'none');
  });
  test('a cleared bill that someone tracked and nobody acknowledged is listed with the payment received tag; acknowledged or untracked ones are not', () => {
    const cleared = bill('INV9', 'c2', { status: 'cleared', openAmount: 0 });
    const listed = build({ bills: [cleared], tracking: [track('INV9', 'c2')] });
    assert.equal(listed.length, 1);
    assert.equal(listed[0].status, 'cleared');
    assert.equal(listed[0].tag, 'payment_received');
    assert.equal(build({ bills: [cleared], tracking: [track('INV9', 'c2', { acknowledgedExtra: 10000 })] })[0].tag, 'none');
    assert.equal(build({ bills: [cleared], tracking: [] }).length, 0);
  });
  test('credit and advance lines (nothing owed) are left out; unknown clients are skipped; bills sort oldest due first', () => {
    const items = build({
      bills: [bill('NEW', 'c1', { dueDate: '2026-11-20' }), bill('OLD', 'c2', { dueDate: '2026-08-01' }), bill('ADV', 'c1', { openAmount: 0 }), bill('X', 'zzz')],
    });
    assert.deepEqual(items.map((i) => i.reference), ['OLD', 'NEW']);
  });
});

describe('summaries', () => {
  const items = build({
    bills: [bill('A', 'c1', { openAmount: 1000, dueDate: '2026-11-25' }), bill('B', 'c1', { openAmount: 2000, dueDate: '2026-08-01' }), bill('C', 'c2', { openAmount: 500, dueDate: '2026-12-20' }), bill('D', 'c3', { openAmount: 700, dueDate: '2026-09-01' })],
  });
  test('by client: totals, overdue, bills and the oldest overdue, biggest first', () => {
    const rows = summarizeByClient(items);
    assert.deepEqual(rows.map((r) => [r.clientId, r.open, r.bills]), [['c1', 3000, 2], ['c3', 700, 1], ['c2', 500, 1]]);
    assert.equal(rows[0].overdue, 3000);
    assert.equal(rows[0].oldestOverdueDays, 122);
    assert.equal(rows.find((r) => r.clientId === 'c2')?.overdue, 0);
  });
  test('by group: clients without a group are listed as No group', () => {
    const rows = summarizeByGroup(items);
    assert.deepEqual(rows.map((r) => [r.group, r.open, r.clients, r.bills]), [['Office Clients', 3500, 2, 3], ['No group', 700, 1, 1]]);
  });
  test('totals: open, overdue, over 90 days and the counts that need attention', () => {
    const t = totalsFor(build({
      bills: [bill('A', 'c1', { openAmount: 1000, dueDate: '2026-11-25' }), bill('B', 'c1', { openAmount: 2000, dueDate: '2026-08-01' })],
      tracking: [track('A', 'c1', { nextFollowUpDate: '2026-12-01' }), track('B', 'c1', { nextFollowUpDate: '2026-11-20' })],
    }));
    assert.equal(t.open, 3000);
    assert.equal(t.overdue, 3000);
    assert.equal(t.over90, 2000);
    assert.equal(t.followUpsDue, 2);
  });
});

describe('describeEvent', () => {
  const ev = (over: Record<string, unknown>) => ({ id: 'e', ledgerGuid: 'L', reference: 'INV1', clientId: 'c1', eventType: 'note', occurredOn: '2026-11-20', createdAt: '2026-11-20T10:00:00Z', performedBy: 'u1', performedByName: 'Asha', channel: null, outcome: null, note: null, promiseDate: null, promiseAmount: null, claimId: null, data: {}, ...over } as any);
  test('says what happened in plain words for each kind of event', () => {
    assert.equal(describeEvent(ev({ eventType: 'sent', channel: 'whatsapp' })), 'Bill sent by WhatsApp');
    assert.equal(describeEvent(ev({ eventType: 'follow_up', channel: 'call', outcome: 'no_answer' })), 'Call: no answer');
    assert.equal(describeEvent(ev({ eventType: 'follow_up', channel: 'visit', outcome: 'promised', promiseDate: '2026-12-15', promiseAmount: 4000 })).startsWith('Visit: promised to pay'), true);
    assert.equal(describeEvent(ev({ eventType: 'claim', data: { amount: 3000, mode: 'upi' } })), 'Payment of 3,000 received by UPI, waiting for Tally');
    assert.equal(describeEvent(ev({ eventType: 'claim_void', data: { amount: 3000 } })), 'Payment of 3,000 withdrawn');
    assert.equal(describeEvent(ev({ eventType: 'acknowledge' })), 'Payment seen in Tally acknowledged');
    assert.equal(describeEvent(ev({ eventType: 'assign' })), 'Assigned');
    assert.equal(describeEvent(ev({ eventType: 'note', note: 'Spoke to owner' })), 'Note');
  });
});
