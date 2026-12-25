import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AGE_BUCKETS, bucketFor } from '../lib/services/collections-math';
import { bandFor, bandLabels, DEFAULT_SETTINGS, planList, readSettings, type ListEntry } from '../lib/services/firm-settings';
import { describeEvent } from '../lib/services/billing-view';
import { makeBillingService } from '../lib/services/billing-service';
import { quickNextFollowUp } from '../lib/services/billing-followup';

const OWN: ListEntry = { code: 'own_0000abcd', label: 'Post-dated cheque', means: 'promised', hidden: false };
const firm = { ...DEFAULT_SETTINGS, outcomes: [...DEFAULT_SETTINGS.outcomes, OWN] };
const send = (l: ListEntry[]) => l.map((e) => ({ code: e.code as string | null, label: e.label, hidden: e.hidden }));
const code = () => 'own_00000001';

describe('reading the settings', () => {
  it('uses today’s values when nothing is stored', () => assert.deepEqual(readSettings([]), DEFAULT_SETTINGS));
  it('uses today’s values for anything stored wrongly', () => {
    const s = readSettings([{ key: 'bands', value: [60, 30, 90] }, { key: 'follow_up_days', value: 0 }, { key: 'soon_days', value: '9' }, { key: 'outcomes', value: 'x' }]);
    assert.deepEqual(s, DEFAULT_SETTINGS);
  });
  it('never loses a built-in entry, and never lets one mean something else', () => {
    const s = readSettings([{ key: 'outcomes', value: [{ code: 'paid', label: 'Paid, they say', means: 'other' }, { code: 'nonsense', label: 'X', means: 'paid' }] }]);
    assert.equal(s.outcomes.length, DEFAULT_SETTINGS.outcomes.length);
    assert.deepEqual(s.outcomes[0], { code: 'paid', label: 'Paid, they say', means: 'paid', hidden: false });
  });
});

describe('age bands', () => {
  it('match the shared arithmetic until they are changed', () => {
    for (let d = -5; d < 200; d++) assert.equal(bandFor(d), bucketFor(d), `day ${d}`);
  });
  it('move with the settings and keep their keys', () => {
    assert.equal(bandFor(40, [45, 90, 180]), 'd1_30');
    assert.equal(bandFor(181, [45, 90, 180]), 'd90_plus');
    assert.deepEqual(Object.keys(bandLabels()).sort(), [...AGE_BUCKETS].sort());
    assert.equal(bandLabels([45, 90, 180]).d31_60, '46 to 90 days');
  });
});

describe('changing a list', () => {
  const now = firm.outcomes;
  it('renames, reorders and adds', () => {
    const r = planList('outcomes', now, [{ code: null, label: ' Left a message ', means: 'other', hidden: false }, ...send(now).reverse()], code);
    assert.ok(r.ok);
    assert.deepEqual(r.list[0], { code: 'own_00000001', label: 'Left a message', means: 'other', hidden: false });
    assert.equal(r.list.length, now.length + 1);
  });
  it('hides what is left out instead of losing it', () => {
    const r = planList('outcomes', now, send(now).filter((e) => e.code !== OWN.code), code);
    assert.ok(r.ok);
    assert.deepEqual(r.list.at(-1), { ...OWN, hidden: true });
  });
  it('keeps the meaning of an entry that exists', () => {
    const r = planList('outcomes', now, now.map((e) => ({ ...e, means: 'paid' })), code);
    assert.ok(r.ok && r.list.every((e, i) => e.means === now[i].means));
  });
  it('refuses an empty list, a blank name, two the same and a made-up meaning', () => {
    assert.equal(planList('outcomes', now, now.map((e) => ({ ...e, hidden: true })), code).ok, false);
    assert.equal(planList('outcomes', now, [{ code: null, label: ' ', hidden: false }], code).ok, false);
    assert.equal(planList('outcomes', now, [...send(now), { code: null, label: 'no ANSWER', means: 'other', hidden: false }], code).ok, false);
    assert.equal(planList('modes', DEFAULT_SETTINGS.modes, [{ code: null, label: 'Card', means: 'bank', hidden: false }], code).ok, false);
  });
});

describe('billing with the firm’s own lists', () => {
  function fake() {
    const events: any[] = []; const tracking: any[] = []; const claims: any[] = [];
    const repo: any = {
      getBill: async () => ({ ledgerGuid: 'l', reference: 'B1', clientId: 'c', billDate: '2026-11-01', dueDate: '2026-11-30', originalAmount: 1000, openAmount: 1000, status: 'open' }),
      getTracking: async () => null, upsertTracking: async (_l: string, _r: string, _c: string, p: any) => { tracking.push(p); }, insertEvent: async (e: any) => { events.push(e); },
      listClaims: async () => [], insertClaim: async (c: any) => { claims.push(c); return 'id'; }, listEligibleAssignees: async () => [],
    };
    const own = { ...firm, follow_up_days: 10, modes: [...DEFAULT_SETTINGS.modes, { code: 'own_0000beef', label: 'Card', means: 'other', hidden: false }], channels: DEFAULT_SETTINGS.channels.map((c) => ({ ...c, hidden: c.code === 'visit' })) };
    return { events, tracking, claims, own, billing: makeBillingService({ repo, today: () => '2026-12-08', settings: async () => own }) };
  }
  const key = { ledgerGuid: 'l', reference: 'B1' };

  it('keeps the built-in meaning and the firm’s name, with the promise rules', async () => {
    const f = fake();
    const follow = { ...key, channel: 'call', outcome: OWN.code, note: '', nextFollowUpDate: '2026-12-20', promiseDate: null as string | null, promiseAmount: null };
    await assert.rejects(f.billing.logFollowUp({ id: 'me' }, follow));
    await f.billing.logFollowUp({ id: 'me' }, { ...follow, promiseDate: '2026-12-18' });
    assert.equal(f.events[0].outcome, 'promised');
    assert.equal(f.tracking[0].promiseDate, '2026-12-18');
    assert.equal(describeEvent({ ...f.events[0], eventType: 'follow_up' }, f.own), 'Call: post-dated cheque by 2026-12-18');
    assert.equal(describeEvent({ ...f.events[0], eventType: 'follow_up' }), 'Call: promised to pay by 2026-12-18');
  });
  it('refuses a hidden or unknown entry', async () => {
    const { billing } = fake();
    await assert.rejects(billing.logSent({ id: 'me' }, { ...key, sentOn: '2026-12-08', channel: 'visit', note: '' }));
    await assert.rejects(billing.logSent({ id: 'me' }, { ...key, sentOn: '2026-12-08', channel: 'own_ffffffff', note: '' }));
  });
  it('stores a payment under a mode the sync knows', async () => {
    const f = fake();
    await f.billing.recordClaim({ id: 'me' }, { ...key, amount: 400, paidOn: '2026-12-07', mode: 'own_0000beef', referenceNo: null, note: '' });
    assert.equal(f.claims[0].mode, 'other');
    assert.equal(describeEvent({ ...f.events[0] }, f.own), 'Payment of 400 received by Card, waiting for Tally');
  });
  it('plans the next call by the firm’s gap, moving a Sunday to Monday', async () => {
    const f = fake();
    await f.billing.logSent({ id: 'me' }, { ...key, sentOn: '2026-12-08', channel: 'email', note: '' });
    assert.equal(f.tracking[0].nextFollowUpDate, '2026-12-18');
    assert.equal(quickNextFollowUp('2026-12-08', null, 5), '2026-12-14');
  });
});
