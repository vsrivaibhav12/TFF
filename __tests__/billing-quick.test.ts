import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { makeBillingService, type BillRow } from '../lib/services/billing-service';
import { chaseAfter, quickNextFollowUp } from '../lib/services/billing-followup';
import { buildBillItems, summarizeByClient, describeEvent } from '../lib/services/billing-view';

const NOW = new Date('2026-12-22T10:00:00Z');
const TODAY = '2026-12-22'; // a Tuesday
const key = { ledgerGuid: 'L1', reference: 'INV1' };
const bill = (over: Partial<BillRow> = {}): BillRow => ({
  ledgerGuid: 'L1', reference: 'INV1', clientId: 'c1', status: 'open', originalAmount: 1000, openAmount: 1000, billDate: '2026-12-01', dueDate: '2026-12-31', ...over,
});
function fake(opts: { bill?: BillRow | null; tracking?: any; eligible?: string[]; events?: any[] } = {}) {
  const tracked: any[] = []; const events: any[] = [];
  const repo: any = {
    getBill: async () => (opts.bill === undefined ? bill() : opts.bill),
    getTracking: async () => opts.tracking ?? null,
    upsertTracking: async (_l: string, _r: string, _c: string, patch: any) => { tracked.push(patch); },
    insertEvent: async (e: any) => { events.push(e); },
    listEligibleAssignees: async () => (opts.eligible ?? ['u1']).map((userId) => ({ userId, fullName: userId })),
    listBillEvents: async () => opts.events ?? [],
  };
  return { svc: makeBillingService({ repo, today: () => TODAY, now: () => NOW }), tracked, events };
}

describe('follow-up a week later', () => {
  test('is seven days on, and a Sunday moves to Monday', () => {
    assert.equal(chaseAfter('2026-12-22'), '2026-12-29');
    assert.equal(chaseAfter('2026-12-20'), '2026-12-28'); // Sunday to Sunday
  });
  test('a live promise is left alone; a missed one is not', () => {
    assert.equal(quickNextFollowUp(TODAY, { nextFollowUpDate: '2027-01-05', promiseDate: '2027-01-04' }), '2027-01-05');
    assert.equal(quickNextFollowUp(TODAY, { nextFollowUpDate: null, promiseDate: '2026-12-24' }), '2026-12-24');
    assert.equal(quickNextFollowUp(TODAY, { nextFollowUpDate: '2026-12-10', promiseDate: '2026-12-09' }), '2026-12-29');
    assert.equal(quickNextFollowUp(TODAY, null), '2026-12-29');
  });
});

describe('quick updates', () => {
  test('bill sent records today, plans the follow-up and takes an unassigned bill', async () => {
    const f = fake();
    const r = await f.svc.quickUpdate({ id: 'u1' }, { ...key, kind: 'sent' });
    assert.deepEqual(r, { nextFollowUpDate: '2026-12-29', assignedToMe: true });
    assert.deepEqual(f.tracked, [{ nextFollowUpDate: '2026-12-29', sentOn: TODAY, assignedTo: 'u1' }]);
    assert.equal(f.events.length, 1);
    assert.equal(f.events[0].eventType, 'sent');
    assert.equal(f.events[0].channel, 'whatsapp');
    assert.equal(f.events[0].data.quick, 'sent');
  });
  test('followed up sets the last follow-up date, not the sent date', async () => {
    const f = fake({ tracking: { assignedTo: 'u2', sentOn: '2026-12-10', lastFollowUpOn: null, nextFollowUpDate: null, promiseDate: null } });
    const r = await f.svc.quickUpdate({ id: 'u1' }, { ...key, kind: 'followed_up' });
    assert.equal(r.assignedToMe, false);
    assert.deepEqual(f.tracked, [{ nextFollowUpDate: '2026-12-29', lastFollowUpOn: TODAY }]);
    assert.equal(f.events[0].eventType, 'follow_up');
  });
  test('someone who cannot be assigned still logs it, and the bill stays unassigned', async () => {
    const f = fake({ eligible: ['u9'] });
    assert.equal((await f.svc.quickUpdate({ id: 'u1' }, { ...key, kind: 'sent' })).assignedToMe, false);
    assert.equal('assignedTo' in f.tracked[0], false);
  });
  test('the same click twice in a day is refused, and so is a cleared bill', async () => {
    const twice = fake({ tracking: { assignedTo: 'u1', sentOn: TODAY, lastFollowUpOn: TODAY, nextFollowUpDate: null, promiseDate: null } });
    await assert.rejects(twice.svc.quickUpdate({ id: 'u1' }, { ...key, kind: 'sent' }), (e: any) => e.code === 'ALREADY_LOGGED');
    await assert.rejects(twice.svc.quickUpdate({ id: 'u1' }, { ...key, kind: 'followed_up' }), (e: any) => e.code === 'ALREADY_LOGGED');
    await assert.rejects(fake({ bill: bill({ status: 'cleared' }) }).svc.quickUpdate({ id: 'u1' }, { ...key, kind: 'sent' }), (e: any) => e.code === 'BILL_CLEARED');
    assert.equal(twice.events.length, 0);
  });
});

describe('undo', () => {
  const before = { sentOn: null, lastFollowUpOn: null, nextFollowUpDate: '2026-12-23', assignedTo: null };
  const ev = (over: any = {}) => ({ eventType: 'sent', performedBy: 'u1', createdAt: '2026-12-22T09:55:00Z', data: { quick: 'sent', before }, ...over });
  test('puts the bill back as it was and adds an event', async () => {
    const f = fake({ events: [ev()] });
    await f.svc.undoQuick({ id: 'u1' }, key);
    assert.deepEqual(f.tracked, [before]);
    assert.equal(f.events[0].data.undo, 'sent');
  });
  test('only the latest event, by the same person, within ten minutes', async () => {
    for (const events of [
      [], [ev({ performedBy: 'u2' })], [ev({ createdAt: '2026-12-22T09:40:00Z' })],
      [{ eventType: 'note', performedBy: 'u1', createdAt: '2026-12-22T09:59:00Z', data: {} }, ev()],
    ]) {
      const f = fake({ events });
      await assert.rejects(f.svc.undoQuick({ id: 'u1' }, key), (e: any) => e.code === 'CANNOT_UNDO');
      assert.equal(f.tracked.length, 0);
    }
  });
});

describe('new bills', () => {
  const T1 = '2026-12-21T04:00:00.000Z'; const T2 = '2026-12-22T04:00:00.000Z';
  const row = (reference: string, firstSeenAt: string, lastSeenAt: string, over = {}) => ({
    ledgerGuid: 'L1', reference, clientId: 'c1', status: 'open' as const, billDate: '2026-12-01', dueDate: '2026-12-31', originalAmount: 100, openAmount: 100, firstSeenAt, lastSeenAt, ...over,
  });
  test('a bill is new when the latest sync, or one in the 24 hours before it, first brought it in', () => {
    const items = buildBillItems({
      asOf: TODAY, clients: [{ id: 'c1', name: 'Alpha', groupName: null }], tracking: [], claims: [], names: new Map(),
      bills: [
        row('FRESH', '2026-12-22T04:00:00.123456+00:00', T2), row('KNOWN', T1, T2), row('EARLIER_TODAY', '2026-12-21T11:00:00.000Z', T2),
        row('MISSED_BY_LAST_SYNC', T1, T1), row('NO_DATES', '', ''),
      ],
    });
    assert.deepEqual(items.filter((i) => i.isNew).map((i) => i.reference), ['FRESH', 'EARLIER_TODAY'].sort((a, b) => a.localeCompare(b)));
    assert.equal(summarizeByClient(items)[0].newBills, 2);
  });
});

test('quick events read plainly in the history', () => {
  const e = (over: any) => ({ eventType: 'follow_up', channel: 'other', outcome: 'other', data: {}, note: null, ...over }) as any;
  assert.equal(describeEvent(e({ data: { quick: 'followed_up' } })), 'Followed up');
  assert.equal(describeEvent(e({ eventType: 'note', data: { undo: 'sent' } })), 'Undone: bill sent');
});

describe('updating many bills together', () => {
  test('one refusal does not stop the rest, and repeats count once', async () => {
    const f = fake();
    const logged = new Set(['INV2']);
    const repo: any = {
      getBill: async (_l: string, r: string) => (r === 'GONE' ? null : bill({ reference: r })),
      getTracking: async (_l: string, r: string) => (logged.has(r) ? { assignedTo: 'u1', sentOn: TODAY, lastFollowUpOn: null, nextFollowUpDate: null, promiseDate: null } : null),
      upsertTracking: async () => {}, insertEvent: async (e: any) => { f.events.push(e); }, listEligibleAssignees: async () => [],
    };
    const svc = makeBillingService({ repo, today: () => TODAY, now: () => NOW });
    const refs = ['INV1', 'INV1', 'INV2', 'GONE', 'INV3', 'INV4', 'INV5', 'INV6'];
    const r = await svc.quickUpdateMany({ id: 'u1' }, refs.map((reference) => ({ ledgerGuid: 'L1', reference })), 'sent');
    assert.deepEqual(r.done.map((b) => b.reference), ['INV1', 'INV3', 'INV4', 'INV5', 'INV6']);
    assert.deepEqual([r.skipped, r.failed, f.events.length], [1, 1, 5]);
  });
});
