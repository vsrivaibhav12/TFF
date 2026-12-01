import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  paidInTally, claimableAmount, validateClaim, reconcileClaims, deriveStage, GRACE_DAYS,
  type BillFacts, type ClaimFact,
} from '../lib/services/billing-claims';

const open = (originalAmount: number, openAmount: number): BillFacts => ({ status: 'open', originalAmount, openAmount });
const cleared = (originalAmount: number): BillFacts => ({ status: 'cleared', originalAmount, openAmount: 0 });
const claim = (id: string, amount: number, paidOn: string, status: ClaimFact['status'] = 'claimed'): ClaimFact => ({ id, amount, paidOn, status });
const today = '2026-12-01';

describe('paidInTally', () => {
  test('is what Tally has taken off the bill: original minus open, or everything once cleared', () => {
    assert.equal(paidInTally(open(10000, 10000)), 0);
    assert.equal(paidInTally(open(10000, 6000)), 4000);
    assert.equal(paidInTally(cleared(10000)), 10000);
  });
});

describe('claimableAmount', () => {
  test('is the open amount minus claims Tally has not confirmed yet; confirmed and void claims do not reduce it', () => {
    assert.equal(claimableAmount(open(10000, 10000), []), 10000);
    assert.equal(claimableAmount(open(10000, 10000), [claim('a', 3000, '2026-11-30'), claim('b', 2000, '2026-11-30', 'unposted')]), 5000);
    assert.equal(claimableAmount(open(10000, 6000), [claim('a', 4000, '2026-11-01', 'confirmed')]), 6000);
    assert.equal(claimableAmount(open(10000, 10000), [claim('a', 3000, '2026-11-30', 'void')]), 10000);
  });
  test('never negative and zero for a cleared bill', () => {
    assert.equal(claimableAmount(open(1000, 1000), [claim('a', 1500, '2026-11-30')]), 0);
    assert.equal(claimableAmount(cleared(1000), []), 0);
  });
});

describe('validateClaim', () => {
  const bill = open(10000, 10000);
  test('accepts a part payment within what is still claimable', () => {
    assert.deepEqual(validateClaim({ amount: 4000, paidOn: '2026-11-30', mode: 'bank' }, bill, [], today), { ok: true });
  });
  test('rejects more than is claimable, zero or negative amounts, future dates, and unknown modes', () => {
    assert.equal(validateClaim({ amount: 10001, paidOn: today, mode: 'cash' }, bill, [], today).ok, false);
    assert.equal(validateClaim({ amount: 6001, paidOn: today, mode: 'cash' }, bill, [claim('a', 4000, today)], today).ok, false);
    assert.equal(validateClaim({ amount: 0, paidOn: today, mode: 'cash' }, bill, [], today).ok, false);
    assert.equal(validateClaim({ amount: -5, paidOn: today, mode: 'cash' }, bill, [], today).ok, false);
    assert.equal(validateClaim({ amount: 100, paidOn: '2026-12-02', mode: 'cash' }, bill, [], today).ok, false);
    assert.equal(validateClaim({ amount: 100, paidOn: today, mode: 'barter' }, bill, [], today).ok, false);
  });
  test('rejects a claim on a cleared bill', () => {
    assert.equal(validateClaim({ amount: 100, paidOn: today, mode: 'cash' }, cleared(1000), [], today).ok, false);
  });
});

describe('reconcileClaims', () => {
  test('a claim fully covered by what Tally shows as paid is confirmed', () => {
    const r = reconcileClaims(open(10000, 6000), [claim('a', 4000, '2026-11-20')], today, 0);
    assert.deepEqual(r.claims, [{ id: 'a', status: 'confirmed' }]);
    assert.equal(r.tag, 'none');
    assert.equal(r.extraPaid, 0);
  });
  test('part payments: Tally payment is applied to claims oldest first, so the second claim waits', () => {
    const r = reconcileClaims(open(10000, 6000), [claim('b', 3000, '2026-11-30'), claim('a', 4000, '2026-11-10')], today, 0);
    assert.deepEqual(r.claims, [{ id: 'a', status: 'confirmed' }, { id: 'b', status: 'claimed' }]);
  });
  test('a claim Tally has not shown after the grace period is unposted and raises the tag', () => {
    const young = reconcileClaims(open(10000, 10000), [claim('a', 4000, '2026-11-30')], today, 0);
    assert.equal(young.claims[0].status, 'claimed');
    assert.equal(young.tag, 'none');
    const old = reconcileClaims(open(10000, 10000), [claim('a', 4000, '2026-11-20')], today, 0);
    assert.equal(old.claims[0].status, 'unposted');
    assert.equal(old.tag, 'claim_unposted');
    assert.equal(GRACE_DAYS, 3);
  });
  test('money Tally shows paid beyond every claim raises payment_received for the difference', () => {
    const r = reconcileClaims(open(10000, 3000), [claim('a', 4000, '2026-11-20')], today, 0);
    assert.equal(r.extraPaid, 3000);
    assert.equal(r.tag, 'payment_received');
    const none = reconcileClaims(cleared(10000), [], today, 0);
    assert.equal(none.extraPaid, 10000);
    assert.equal(none.tag, 'payment_received');
  });
  test('once acknowledged, the same extra amount no longer raises the tag, but a new payment does', () => {
    assert.equal(reconcileClaims(cleared(10000), [], today, 10000).tag, 'none');
    assert.equal(reconcileClaims(open(10000, 3000), [], today, 4000).tag, 'payment_received');
    assert.equal(reconcileClaims(open(10000, 3000), [], today, 7000).tag, 'none');
  });
  test('an earlier confirmed claim that Tally no longer covers is a mismatch for a super admin', () => {
    const r = reconcileClaims(open(10000, 9000), [claim('a', 4000, '2026-11-10', 'confirmed')], today, 0);
    assert.deepEqual(r.claims, [{ id: 'a', status: 'mismatch' }]);
    assert.equal(r.tag, 'claim_mismatch');
  });
  test('void claims are ignored; mismatch outranks unposted outranks payment_received', () => {
    const r = reconcileClaims(open(10000, 10000), [claim('v', 9000, '2026-11-01', 'void')], today, 0);
    assert.deepEqual(r.claims, []);
    const both = reconcileClaims(open(10000, 6000), [claim('c', 1000, '2026-11-10', 'confirmed'), claim('u', 5000, '2026-11-10')], today, 0);
    // 4,000 paid covers the 1,000 confirmed claim; 3,000 remains for the 5,000 claim, which is not covered
    assert.equal(both.claims.find((c) => c.id === 'u')?.status, 'unposted');
    assert.equal(both.tag, 'claim_unposted');
  });
  test('a tolerance of one rupee is allowed when matching amounts', () => {
    const r = reconcileClaims(open(10000, 6000.5), [claim('a', 4000, '2026-11-10')], today, 0);
    assert.equal(r.claims[0].status, 'confirmed');
  });
});

describe('deriveStage', () => {
  const none = { sentOn: null as string | null, followUps: 0, promiseDate: null as string | null };
  test('not sent, sent, following up, promised and claimed, in that order of progress', () => {
    assert.equal(deriveStage(open(100, 100), none, []), 'not_sent');
    assert.equal(deriveStage(open(100, 100), { ...none, sentOn: '2026-11-01' }, []), 'sent');
    assert.equal(deriveStage(open(100, 100), { sentOn: '2026-11-01', followUps: 2, promiseDate: null }, []), 'following_up');
    assert.equal(deriveStage(open(100, 100), { sentOn: '2026-11-01', followUps: 2, promiseDate: '2026-12-05' }, []), 'promised');
    assert.equal(deriveStage(open(100, 100), { sentOn: '2026-11-01', followUps: 2, promiseDate: '2026-12-05' }, [claim('a', 50, today)]), 'claimed');
  });
  test('a cleared bill is closed; claims that were voided or confirmed do not count as claimed', () => {
    assert.equal(deriveStage(cleared(100), none, []), 'closed');
    assert.equal(deriveStage(open(100, 100), none, [claim('a', 50, today, 'void')]), 'not_sent');
    assert.equal(deriveStage(open(100, 50), none, [claim('a', 50, today, 'confirmed')]), 'not_sent');
  });
});
