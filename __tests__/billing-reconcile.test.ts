import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { planClaimUpdates } from '@/lib/services/billing-reconcile';

const bill = (over = {}) => ({ ledgerGuid: 'L', reference: 'B1', clientId: 'c1', status: 'open' as const, billDate: '2026-10-01', dueDate: '2026-10-15', originalAmount: 1000, openAmount: 1000, ...over });
const claim = (id: string, amount: number, paidOn: string, status: any = 'claimed') => ({ ledgerGuid: 'L', reference: 'B1', id, amount, paidOn, status });

describe('planClaimUpdates', () => {
  it('confirms a claim once Tally shows the money', () => {
    const u = planClaimUpdates({ asOf: '2026-11-30', bills: [bill({ openAmount: 600 })], claims: [claim('a', 400, '2026-11-28')], tracking: [] });
    assert.deepEqual(u.map((x) => [x.claimId, x.to]), [['a', 'confirmed']]);
  });
  it('flags a claim that is still not in Tally after three days', () => {
    const u = planClaimUpdates({ asOf: '2026-11-30', bills: [bill()], claims: [claim('a', 400, '2026-11-20')], tracking: [] });
    assert.equal(u[0].to, 'unposted');
  });
  it('leaves a fresh claim alone and returns nothing when nothing changes', () => {
    assert.deepEqual(planClaimUpdates({ asOf: '2026-11-30', bills: [bill()], claims: [claim('a', 400, '2026-11-29')], tracking: [] }), []);
  });
  it('applies part payments oldest first', () => {
    const u = planClaimUpdates({ asOf: '2026-11-30', bills: [bill({ openAmount: 700 })], claims: [claim('a', 300, '2026-11-10'), claim('b', 300, '2026-11-29')], tracking: [] });
    assert.deepEqual(u.map((x) => [x.claimId, x.to]), [['a', 'confirmed']]);
  });
  it('marks a confirmed claim as mismatch if Tally no longer shows it, and ignores void claims', () => {
    const u = planClaimUpdates({ asOf: '2026-11-30', bills: [bill()], claims: [claim('a', 400, '2026-11-01', 'confirmed'), claim('v', 100, '2026-11-01', 'void')], tracking: [] });
    assert.deepEqual(u.map((x) => [x.claimId, x.to]), [['a', 'mismatch']]);
  });
});
