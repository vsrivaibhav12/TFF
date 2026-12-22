import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { makeBillingService, type BillingDeps, type BillRow } from '../lib/services/billing-service';
import type { ClaimFact } from '../lib/services/billing-claims';

const me = { id: 'u1' };
const TODAY = '2026-12-01';
const bill = (over: Partial<BillRow> = {}): BillRow => ({
  ledgerGuid: 'L1', reference: 'INV1', clientId: 'c1', status: 'open', originalAmount: 10000, openAmount: 10000, billDate: '2026-10-01', dueDate: '2026-10-31', ...over,
});

function fake(opts: { bill?: BillRow | null; claims?: Array<ClaimFact & { claimedBy: string }>; tracking?: any; eligible?: string[]; followUps?: number } = {}) {
  const calls: Record<string, any[][]> = {};
  const rec = (name: string, ret?: any) => async (...a: any[]) => { (calls[name] ??= []).push(a); return ret; };
  const repo: any = {
    getBill: async () => (opts.bill === undefined ? bill() : opts.bill),
    getTracking: async () => opts.tracking ?? null,
    upsertTracking: rec('upsertTracking'),
    listClaims: async () => opts.claims ?? [],
    insertClaim: rec('insertClaim', 'claim-1'),
    setClaimStatus: rec('setClaimStatus'),
    insertEvent: rec('insertEvent'),
    listEligibleAssignees: async () => (opts.eligible ?? ['u1', 'u2']).map((id) => ({ userId: id, fullName: id })),
    countFollowUps: async () => opts.followUps ?? 0,
  };
  const deps: BillingDeps = { repo, today: () => TODAY };
  return { svc: makeBillingService(deps), calls };
}

const key = { ledgerGuid: 'L1', reference: 'INV1' };

describe('logSent', () => {
  test('records when the bill was sent, sets it on the tracking row and writes an event dated that day', async () => {
    const { svc, calls } = fake();
    await svc.logSent(me, { ...key, sentOn: '2026-11-05', channel: 'whatsapp', note: 'Sent the PDF' });
    assert.equal(calls.upsertTracking[0][3].sentOn, '2026-11-05');
    assert.equal(calls.upsertTracking[0][3].nextFollowUpDate, TODAY); // a week after sending has already passed
    const ev = calls.insertEvent[0][0];
    assert.equal(ev.eventType, 'sent');
    assert.equal(ev.occurredOn, '2026-11-05');
    assert.equal(ev.performedBy, 'u1');
    assert.equal(ev.clientId, 'c1');
  });
  test('refuses a future date, a date before the bill, an unknown channel, and a cleared bill, writing nothing', async () => {
    const f = fake();
    await assert.rejects(f.svc.logSent(me, { ...key, sentOn: '2026-12-02', channel: 'email', note: '' }), (e: any) => e.code === 'VALIDATION');
    await assert.rejects(f.svc.logSent(me, { ...key, sentOn: '2026-09-30', channel: 'email', note: '' }), (e: any) => e.code === 'VALIDATION');
    await assert.rejects(f.svc.logSent(me, { ...key, sentOn: '2026-11-05', channel: 'pigeon', note: '' }), (e: any) => e.code === 'VALIDATION');
    assert.equal(f.calls.insertEvent, undefined);
    await assert.rejects(fake({ bill: bill({ status: 'cleared', openAmount: 0 }) }).svc.logSent(me, { ...key, sentOn: '2026-11-05', channel: 'email', note: '' }), (e: any) => e.code === 'BILL_CLEARED');
    await assert.rejects(fake({ bill: null }).svc.logSent(me, { ...key, sentOn: '2026-11-05', channel: 'email', note: '' }), (e: any) => e.code === 'NOT_FOUND');
  });
});

describe('logFollowUp', () => {
  test('writes a follow-up event and sets the next follow-up date on the tracking row', async () => {
    const { svc, calls } = fake();
    await svc.logFollowUp(me, { ...key, channel: 'call', outcome: 'no_answer', note: 'Phone off', nextFollowUpDate: '2026-12-04', promiseDate: null, promiseAmount: null });
    assert.equal(calls.upsertTracking[0][3].nextFollowUpDate, '2026-12-04');
    assert.equal(calls.upsertTracking[0][3].lastFollowUpOn, TODAY);
    assert.equal(calls.insertEvent[0][0].eventType, 'follow_up');
    assert.equal(calls.insertEvent[0][0].outcome, 'no_answer');
  });
  test('a promise sets the promise date and amount, and can be for part of the bill', async () => {
    const { svc, calls } = fake();
    await svc.logFollowUp(me, { ...key, channel: 'call', outcome: 'promised', note: '', nextFollowUpDate: '2026-12-16', promiseDate: '2026-12-15', promiseAmount: 4000 });
    const t = calls.upsertTracking[0][3];
    assert.equal(t.promiseDate, '2026-12-15');
    assert.equal(t.promiseAmount, 4000);
    assert.equal(calls.insertEvent[0][0].promiseAmount, 4000);
  });
  test('a promise without a date, or for more than the bill, is refused', async () => {
    const f = fake();
    await assert.rejects(f.svc.logFollowUp(me, { ...key, channel: 'call', outcome: 'promised', note: '', nextFollowUpDate: '2026-12-16', promiseDate: null, promiseAmount: 100 }), (e: any) => e.code === 'VALIDATION');
    await assert.rejects(f.svc.logFollowUp(me, { ...key, channel: 'call', outcome: 'promised', note: '', nextFollowUpDate: '2026-12-16', promiseDate: '2026-12-15', promiseAmount: 99999 }), (e: any) => e.code === 'VALIDATION');
    assert.equal(f.calls.insertEvent, undefined);
  });
});

describe('recordClaim (part payments)', () => {
  test('records a part payment within what is left, with an event', async () => {
    const { svc, calls } = fake();
    const id = await svc.recordClaim(me, { ...key, amount: 4000, paidOn: '2026-11-30', mode: 'upi', referenceNo: 'UTR123', note: '' });
    assert.equal(id, 'claim-1');
    assert.equal(calls.insertClaim[0][0].amount, 4000);
    assert.equal(calls.insertClaim[0][0].claimedBy, 'u1');
    assert.equal(calls.insertEvent[0][0].eventType, 'claim');
    assert.equal(calls.insertEvent[0][0].claimId, 'claim-1');
  });
  test('a second part payment is limited by earlier unconfirmed claims; an over-claim is refused and writes nothing', async () => {
    const claims = [{ id: 'a', amount: 7000, paidOn: '2026-11-20', status: 'claimed' as const, claimedBy: 'u9' }];
    const ok = fake({ claims });
    await ok.svc.recordClaim(me, { ...key, amount: 3000, paidOn: '2026-11-30', mode: 'cash', referenceNo: null, note: '' });
    assert.equal(ok.calls.insertClaim.length, 1);
    const over = fake({ claims });
    await assert.rejects(over.svc.recordClaim(me, { ...key, amount: 3001, paidOn: '2026-11-30', mode: 'cash', referenceNo: null, note: '' }), (e: any) => e.code === 'VALIDATION');
    assert.equal(over.calls.insertClaim, undefined);
    assert.equal(over.calls.insertEvent, undefined);
  });
});

describe('voidClaim', () => {
  const claims = [{ id: 'a', amount: 4000, paidOn: '2026-11-20', status: 'claimed' as const, claimedBy: 'u1' }, { id: 'c', amount: 100, paidOn: '2026-11-20', status: 'confirmed' as const, claimedBy: 'u1' }];
  test('voids a claim that is still only a claim, and writes an event', async () => {
    const { svc, calls } = fake({ claims });
    await svc.voidClaim(me, { ...key, claimId: 'a', note: 'Entered by mistake' });
    assert.deepEqual(calls.setClaimStatus[0], ['a', 'void']);
    assert.equal(calls.insertEvent[0][0].eventType, 'claim_void');
  });
  test('a claim Tally has confirmed cannot be voided, and an unknown claim is refused', async () => {
    await assert.rejects(fake({ claims }).svc.voidClaim(me, { ...key, claimId: 'c', note: '' }), (e: any) => e.code === 'CLAIM_LOCKED');
    await assert.rejects(fake({ claims }).svc.voidClaim(me, { ...key, claimId: 'zzz', note: '' }), (e: any) => e.code === 'NOT_FOUND');
  });
});

describe('acknowledge', () => {
  test('accepts the money Tally shows beyond the claims, so the payment received tag goes away', async () => {
    const { svc, calls } = fake({ bill: bill({ openAmount: 3000 }) });
    await svc.acknowledge(me, key);
    assert.equal(calls.upsertTracking[0][3].acknowledgedExtra, 7000);
    assert.equal(calls.insertEvent[0][0].eventType, 'acknowledge');
  });
  test('nothing to acknowledge is refused', async () => {
    await assert.rejects(fake().svc.acknowledge(me, key), (e: any) => e.code === 'NOTHING_TO_ACKNOWLEDGE');
  });
});

describe('assign and notes', () => {
  test('assigns to an eligible person only', async () => {
    const ok = fake();
    await ok.svc.assign(me, { ...key, assignedTo: 'u2' });
    assert.equal(ok.calls.upsertTracking[0][3].assignedTo, 'u2');
    assert.equal(ok.calls.insertEvent[0][0].eventType, 'assign');
    await assert.rejects(fake().svc.assign(me, { ...key, assignedTo: 'stranger' }), (e: any) => e.code === 'NOT_ELIGIBLE');
  });
  test('a client-level note needs no bill; a note on a bill needs the bill', async () => {
    const { svc, calls } = fake();
    await svc.addNote(me, { clientId: 'c1', ledgerGuid: null, reference: null, note: 'Spoke to the owner' });
    assert.equal(calls.insertEvent[0][0].ledgerGuid, null);
    await assert.rejects(svc.addNote(me, { clientId: 'c1', ledgerGuid: null, reference: null, note: '   ' }), (e: any) => e.code === 'VALIDATION');
  });
});
