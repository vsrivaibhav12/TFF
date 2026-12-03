import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePayroll, unitRates, describeRule, type PayrollRule, type Metrics, type PayProfile } from '@/lib/services/payroll-rules';
import { EXAMPLE_RULES } from './fixtures/payroll-rules';

const metrics = (o: Partial<Metrics> = {}): Metrics => ({
  days_in_month: 30, working_days: 26, days_present: 24, absent_days: 0, leaves_taken: 2, leaves_allowed: 2, leaves_excess: 0, leave_days_comp: 0, leaves_carried_in: 0, holidays: 0,
  hours_target: 208, hours_worked: 208, hours_shortfall: 0, hours_overtime: 0, ...o,
});
const profile = (o: Partial<PayProfile> = {}): PayProfile => ({ monthlyPay: 26000, dayBasis: 'working', hoursPerDay: 8, deductionsApply: true, ...o });
const rule = (o: Partial<PayrollRule> & Pick<PayrollRule, 'effect'>): PayrollRule => ({ id: 'r', label: 'Rule', enabled: true, when: [], stop: false, ...o });

describe('unitRates', () => {
  it('a day of pay is monthly pay over working days plus paid holidays, for everyone', () => {
    assert.deepEqual(unitRates(profile(), metrics({ working_days: 24, holidays: 2 })), { day: 1000, hour: 125 });
    // The stored basis is ignored: no one is priced over 30 or 31 calendar days.
    for (const dayBasis of ['calendar', 'working', 'fixed30'] as const) {
      assert.deepEqual(unitRates(profile({ dayBasis }), metrics({ days_in_month: 31, working_days: 24, holidays: 2 })), { day: 1000, hour: 125 });
    }
  });
  it('never divides by zero', () => {
    assert.deepEqual(unitRates(profile({ hoursPerDay: 0 }), metrics({ working_days: 0 })), { day: 0, hour: 0 });
  });
});

describe('evaluatePayroll', () => {
  it('pays the full amount when no rule matches', () => {
    const r = evaluatePayroll(profile(), metrics(), EXAMPLE_RULES.map((s) => ({ ...s, enabled: true })));
    assert.equal(r.net, 26000);
    assert.equal(r.lines.length, 0);
  });
  it('deducts days of pay for leave beyond the allowance', () => {
    const r = evaluatePayroll(profile(), metrics({ leaves_taken: 4, leaves_excess: 2 }), [
      rule({ id: 'x', label: 'Excess leave', when: [{ metric: 'leaves_excess', op: '>', value: 0 }], effect: { type: 'deduct', amount: 1, unit: 'days_of_pay', per: 'leaves_excess' } }),
    ]);
    assert.equal(r.deductions, 2000);
    assert.equal(r.net, 24000);
    assert.equal(r.lines[0].label, 'Excess leave');
  });
  it('a shortfall of four hours counts as half a day of leave, and that can then be deducted', () => {
    const rules: PayrollRule[] = [
      rule({ id: 'half', label: 'Half day', when: [{ metric: 'hours_shortfall', op: '>=', value: 4 }], effect: { type: 'add_leave_days', days: 0.5 } }),
      rule({ id: 'ex', label: 'Excess leave', when: [{ metric: 'leaves_excess', op: '>', value: 0 }], effect: { type: 'deduct', amount: 1, unit: 'days_of_pay', per: 'leaves_excess' } }),
    ];
    const r = evaluatePayroll(profile(), metrics({ hours_shortfall: 4 }), rules);
    assert.equal(r.metrics.leaves_taken, 2.5);
    assert.equal(r.metrics.leaves_excess, 0.5);
    assert.equal(r.deductions, 500);
    assert.deepEqual(r.lines.map((l) => l.kind), ['leave', 'deduction']);
    const within = evaluatePayroll(profile(), metrics({ hours_shortfall: 4, leaves_taken: 1, leaves_excess: 0 }), rules);
    assert.equal(within.deductions, 0, 'the half day fits inside the allowance');
  });
  it('deducts hourly pay for each hour above a threshold', () => {
    const r = evaluatePayroll(profile(), metrics({ hours_shortfall: 7.5 }), [
      rule({ when: [{ metric: 'hours_shortfall', op: '>', value: 3 }], effect: { type: 'deduct', amount: 1, unit: 'hours_of_pay', per: 'hours_shortfall', above: 3 } }),
    ]);
    assert.equal(r.deductions, 4.5 * 125);
  });
  it('adds overtime at a multiple of the hour rate', () => {
    const r = evaluatePayroll(profile(), metrics({ hours_overtime: 10 }), [
      rule({ label: 'Overtime', when: [{ metric: 'hours_overtime', op: '>', value: 0 }], effect: { type: 'add', amount: 1.5, unit: 'hours_of_pay', per: 'hours_overtime' } }),
    ]);
    assert.equal(r.additions, 1875);
    assert.equal(r.net, 27875);
  });
  it('supports rupees and percent of pay, with all conditions needing to hold', () => {
    const rules = [
      rule({ id: 'a', when: [{ metric: 'absent_days', op: '>=', value: 1 }, { metric: 'days_present', op: '<', value: 20 }], effect: { type: 'deduct', amount: 10, unit: 'percent_of_pay' } }),
      rule({ id: 'b', when: [], effect: { type: 'add', amount: 500, unit: 'rupees' } }),
    ];
    assert.equal(evaluatePayroll(profile(), metrics({ absent_days: 1, days_present: 19 }), rules).deductions, 2600);
    assert.equal(evaluatePayroll(profile(), metrics({ absent_days: 1, days_present: 25 }), rules).deductions, 0);
    assert.equal(evaluatePayroll(profile(), metrics(), rules).additions, 500);
  });
  it('stop ends the rule list once a rule matches, so rules read as if, else if', () => {
    const rules = [
      rule({ id: 'a', when: [{ metric: 'absent_days', op: '>=', value: 3 }], stop: true, effect: { type: 'deduct', amount: 50, unit: 'percent_of_pay' } }),
      rule({ id: 'b', when: [{ metric: 'absent_days', op: '>=', value: 1 }], effect: { type: 'deduct', amount: 1, unit: 'days_of_pay', per: 'absent_days' } }),
    ];
    assert.equal(evaluatePayroll(profile(), metrics({ absent_days: 3 }), rules).deductions, 13000);
    assert.equal(evaluatePayroll(profile(), metrics({ absent_days: 2 }), rules).deductions, 2000);
  });
  it('ignores disabled rules', () => {
    const r = evaluatePayroll(profile(), metrics(), [rule({ enabled: false, effect: { type: 'deduct', amount: 100, unit: 'rupees' } })]);
    assert.equal(r.deductions, 0);
  });
  it('a person with no salary deductions keeps additions and leave counting but loses deductions', () => {
    const rules = [
      rule({ id: 'h', when: [{ metric: 'hours_shortfall', op: '>=', value: 4 }], effect: { type: 'add_leave_days', days: 0.5 } }),
      rule({ id: 'd', label: 'Excess leave', when: [{ metric: 'leaves_excess', op: '>', value: 0 }], effect: { type: 'deduct', amount: 1, unit: 'days_of_pay', per: 'leaves_excess' } }),
      rule({ id: 'o', label: 'Bonus', effect: { type: 'add', amount: 1000, unit: 'rupees' } }),
    ];
    const r = evaluatePayroll(profile({ deductionsApply: false }), metrics({ hours_shortfall: 5, leaves_taken: 3, leaves_excess: 1 }), rules);
    assert.equal(r.deductions, 0);
    assert.equal(r.additions, 1000);
    assert.equal(r.net, 27000);
    assert.equal(r.metrics.leaves_taken, 3.5);
    assert.ok(r.lines.some((l) => l.skipped && l.label === 'Excess leave'), 'the skipped deduction is still shown, so the sheet explains itself');
  });
  it('deductions can never push pay below zero', () => {
    const r = evaluatePayroll(profile({ monthlyPay: 1000 }), metrics(), [rule({ effect: { type: 'deduct', amount: 5000, unit: 'rupees' } })]);
    assert.equal(r.deductions, 1000);
    assert.equal(r.net, 0);
  });
  it('rounds money to two places', () => {
    const r = evaluatePayroll(profile({ monthlyPay: 10000 }), metrics({ working_days: 27, holidays: 0, absent_days: 1 }), [
      rule({ when: [{ metric: 'absent_days', op: '>', value: 0 }], effect: { type: 'deduct', amount: 1, unit: 'days_of_pay', per: 'absent_days' } }),
    ]);
    assert.equal(r.deductions, 370.37);
    assert.equal(r.net, 9629.63);
  });
});

describe('starter rules', () => {
  it('ship disabled and in a sensible order, so the admin switches on what the firm uses', () => {
    assert.ok(EXAMPLE_RULES.length >= 3);
    assert.ok(EXAMPLE_RULES.every((r) => r.enabled === false));
    const ids = EXAMPLE_RULES.map((r) => r.id);
    assert.ok(ids.indexOf('shortfall_half_day') < ids.indexOf('excess_leave'));
  });
});

describe('describeRule', () => {
  it('reads a rule as a sentence', () => {
    const half = EXAMPLE_RULES.find((r) => r.id === 'shortfall_half_day')!;
    assert.equal(describeRule(half), 'When hours short of the target is at least 4, count 0.5 day(s) as leave.');
    const hourly = EXAMPLE_RULES.find((r) => r.id === 'hourly_shortfall')!;
    assert.equal(describeRule(hourly), 'When hours short of the target is more than 4, deduct 1 hour(s) of pay for each hour in hours short of the target, after the first 4.');
    assert.equal(describeRule({ ...hourly, when: [], stop: true, effect: { type: 'add', amount: 500, unit: 'rupees' } }), 'Every month, add 500 rupees. Then stop checking further rules.');
  });
});
