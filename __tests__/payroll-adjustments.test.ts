import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { applyAdjustments, type Adjustment } from '@/lib/services/payroll-adjustments';
import { computeForPerson, buildSheet, type StoredProfile, type Settings } from '@/lib/services/payroll-sheet';
import { evaluatePayroll, type Metrics } from '@/lib/services/payroll-rules';
import { adjustmentSchema } from '@/lib/validation/payroll';

const metrics = { days_in_month: 30 } as Metrics;
const base = evaluatePayroll({ monthlyPay: 30000, dayBasis: 'fixed30', hoursPerDay: 8, deductionsApply: true }, metrics, []);
const adj = (o: Partial<Adjustment> = {}): Adjustment => ({ id: 'a1', label: 'Diwali bonus', kind: 'addition', amount: 5000, note: '', ...o });

describe('applyAdjustments', () => {
  it('adds a bonus as a line and raises net pay and additions', () => {
    const r = applyAdjustments(base, [adj()]);
    assert.equal(r.net, 35000);
    assert.equal(r.additions, 5000);
    assert.equal(r.lines.at(-1)?.kind, 'addition');
    assert.equal(r.lines.at(-1)?.label, 'Diwali bonus');
  });
  it('takes off an advance recovery and counts it in deductions', () => {
    const r = applyAdjustments(base, [adj({ kind: 'deduction', amount: 2000, label: 'Advance recovery' })]);
    assert.equal(r.net, 28000);
    assert.equal(r.deductions, 2000);
  });
  it('a one-off deduction applies even to a person whose salary is never cut by rules', () => {
    const noCut = evaluatePayroll({ monthlyPay: 30000, dayBasis: 'fixed30', hoursPerDay: 8, deductionsApply: false }, metrics, []);
    assert.equal(applyAdjustments(noCut, [adj({ kind: 'deduction', amount: 1000 })]).net, 29000);
  });
  it('never takes net pay below zero', () => {
    assert.equal(applyAdjustments(base, [adj({ kind: 'deduction', amount: 99999 })]).net, 0);
  });
  it('does not change the original result and rounds to two places', () => {
    const r = applyAdjustments(base, [adj({ amount: 0.1 }), adj({ id: 'a2', amount: 0.2 })]);
    assert.equal(base.net, 30000);
    assert.equal(r.net, 30000.3);
  });
  it('with nothing to apply it returns the same figures', () => {
    assert.deepEqual(applyAdjustments(base, []), base);
  });
});

describe('adjustments flow through the month', () => {
  const settings: Settings = { weeklyOffs: [0], holidays: [], defaultRules: [] };
  const profile: StoredProfile = { userId: 'u1', monthlyPay: 26000, dayBasis: 'working', hoursPerDay: 8, monthlyHoursTarget: null, monthlyLeaveAllowance: 1, leavePlanId: null, deductionsApply: true, useDefaultRules: true, rules: [] };
  it('computeForPerson includes them', () => {
    const c = computeForPerson({ month: '2026-09', today: '2026-10-05', settings, profile, attendance: [], leaves: [], adjustments: [adj()] });
    assert.equal(c.result.net, 31000);
  });
  it('buildSheet picks them up per person', () => {
    const rows = buildSheet({ month: '2026-09', today: '2026-10-05', settings, people: [{ id: 'u1', name: 'Asha', role: 'team' }], profiles: new Map([['u1', profile]]), attendance: new Map(), leaves: new Map(), runs: new Map(), adjustments: new Map([['u1', [adj()]]]) });
    assert.equal(rows[0].result?.net, 31000);
  });
});

describe('adjustmentSchema', () => {
  const ok = { userId: '11111111-1111-4111-8111-111111111111', month: '2026-09', label: 'Bonus', kind: 'addition', amount: 500, note: '' };
  it('accepts a normal adjustment', () => assert.ok(adjustmentSchema.safeParse(ok).success));
  it('rejects zero, negative and absurd amounts and a missing label', () => {
    for (const bad of [{ amount: 0 }, { amount: -5 }, { amount: 1e9 }, { label: '  ' }, { kind: 'gift' }, { month: '2026-13' }]) assert.equal(adjustmentSchema.safeParse({ ...ok, ...bad }).success, false);
  });
});
