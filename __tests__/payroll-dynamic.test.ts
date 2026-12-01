import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePayroll, describeRule, unitsFor, type Metrics, type PayrollRule, type PayProfile } from '@/lib/services/payroll-rules';
import { computeMetrics } from '@/lib/services/payroll-inputs';
import { carryIn, type LeavePlan } from '@/lib/services/leave-plan';
import { computeForPerson, type Settings, type StoredProfile, type RunSnapshot } from '@/lib/services/payroll-sheet';
import { calendarSchema, leavePlanSchema, attendanceFixSchema, rulesSchema } from '@/lib/validation/payroll';

const metrics = (o: Partial<Metrics> = {}): Metrics => ({
  days_in_month: 30, working_days: 26, days_present: 24, absent_days: 0, leaves_taken: 0, leaves_allowed: 1, leaves_excess: 0, leave_days_comp: 0, leaves_carried_in: 0, holidays: 0,
  hours_target: 208, hours_worked: 208, hours_shortfall: 0, hours_overtime: 0, ...o,
});
const profile: PayProfile = { monthlyPay: 26000, dayBasis: 'working', hoursPerDay: 8, deductionsApply: true };
const rule = (o: Partial<PayrollRule> & Pick<PayrollRule, 'effect'>): PayrollRule => ({ id: 'r', label: 'Rule', enabled: true, when: [], stop: false, ...o });

describe('rules scale by blocks of hours or days', () => {
  it('counts only whole blocks: 9 hours short in blocks of 4 is 2 blocks', () => {
    assert.equal(unitsFor({ per: 'hours_shortfall', every: 4 }, metrics({ hours_shortfall: 9 })), 2);
    assert.equal(unitsFor({ per: 'hours_shortfall', every: 4 }, metrics({ hours_shortfall: 3.9 })), 0);
    assert.equal(unitsFor({ per: 'hours_shortfall', above: 2, every: 4 }, metrics({ hours_shortfall: 10 })), 2);
    assert.equal(unitsFor({ per: 'hours_shortfall' }, metrics({ hours_shortfall: 9 })), 9);
  });
  it('every 4 hours short counts as half a day of leave, and that leave is then deducted beyond the allowance', () => {
    const rules: PayrollRule[] = [
      rule({ id: 'a', label: 'Shortfall to leave', when: [{ metric: 'hours_shortfall', op: '>=', value: 4 }], effect: { type: 'add_leave_days', days: 0.5, per: 'hours_shortfall', every: 4 } }),
      rule({ id: 'b', label: 'Unpaid leave', when: [{ metric: 'leaves_excess', op: '>', value: 0 }], effect: { type: 'deduct', amount: 1, unit: 'days_of_pay', per: 'leaves_excess' } }),
    ];
    const r = evaluatePayroll(profile, metrics({ hours_shortfall: 9 }), rules);
    assert.equal(r.metrics.leaves_taken, 1);
    assert.equal(r.metrics.leaves_excess, 0);
    assert.equal(r.deductions, 0);
    const r2 = evaluatePayroll(profile, metrics({ hours_shortfall: 17 }), rules);
    assert.equal(r2.metrics.leaves_taken, 2);
    assert.equal(r2.metrics.leaves_excess, 1);
    assert.equal(r2.deductions, 1000);
  });
  it('a block rule that earns nothing leaves no line behind', () => {
    const r = evaluatePayroll(profile, metrics({ hours_shortfall: 3 }), [rule({ effect: { type: 'deduct', amount: 1, unit: 'hours_of_pay', per: 'hours_shortfall', every: 4 } })]);
    assert.equal(r.lines.length, 0);
    assert.equal(r.net, 26000);
  });
  it('describes block rules in plain words', () => {
    const text = describeRule(rule({ when: [{ metric: 'hours_shortfall', op: '>=', value: 4 }], effect: { type: 'add_leave_days', days: 0.5, per: 'hours_shortfall', every: 4 } }));
    assert.match(text, /count 0\.5 day\(s\) as leave for each full block of 4 hour\(s\)/);
  });
  it('the rule schema accepts blocks on both kinds of effect and rejects a zero block', () => {
    const ok = [rule({ effect: { type: 'add_leave_days', days: 0.5, per: 'hours_shortfall', every: 4 } }), rule({ id: 'q', effect: { type: 'deduct', amount: 1, unit: 'days_of_pay', per: 'absent_days', above: 1, every: 2 } })];
    assert.ok(rulesSchema.safeParse(ok).success);
    assert.equal(rulesSchema.safeParse([rule({ effect: { type: 'deduct', amount: 1, unit: 'rupees', per: 'absent_days', every: 0 } })]).success, false);
  });
});

describe('Sundays and holidays are paid days off', () => {
  const base = { month: '2026-09', today: '2026-10-05', person: { leaveAllowance: 1, hoursPerDay: 8, hoursTarget: null }, attendance: [], leaves: [] };
  it('with Sunday off, September 2026 has 26 working days', () => {
    assert.equal(computeMetrics({ ...base, weeklyOffs: [0], holidays: [] }).metrics.working_days, 26);
  });
  it('a holiday on a working day removes it and counts as a paid holiday, not an absence', () => {
    const { metrics: m } = computeMetrics({ ...base, weeklyOffs: [0], holidays: ['2026-09-14'] });
    assert.equal(m.working_days, 25);
    assert.equal(m.holidays, 1);
  });
  it('a holiday that falls on a Sunday is not counted twice', () => {
    const { metrics: m } = computeMetrics({ ...base, weeklyOffs: [0], holidays: ['2026-09-13'] });
    assert.equal(m.working_days, 26);
    assert.equal(m.holidays, 0);
  });
  it('Sunday is off even when the saved weekly offs leave it out', () => {
    const settings: Settings = { weeklyOffs: [], holidays: [{ date: '2026-09-14', name: 'Festival', kind: 'public' }], defaultRules: [] };
    const p: StoredProfile = { userId: 'u', monthlyPay: 26000, dayBasis: 'working', hoursPerDay: 8, monthlyHoursTarget: null, monthlyLeaveAllowance: 1, leavePlanId: null, deductionsApply: true, useDefaultRules: true, rules: [] };
    const c = computeForPerson({ month: '2026-09', today: '2026-10-05', settings, profile: p, attendance: [], leaves: [] });
    assert.equal(c.result.metrics.working_days, 25);
  });
  it('the calendar schema takes named public and office holidays and refuses Sunday as an extra off', () => {
    assert.ok(calendarSchema.safeParse({ weeklyOffs: [6], holidays: [{ date: '2026-10-02', name: 'Gandhi Jayanti', kind: 'public' }, { date: '2026-12-24', name: 'Office closed', kind: 'office' }] }).success);
    assert.equal(calendarSchema.safeParse({ weeklyOffs: [0], holidays: [] }).success, false);
    assert.equal(calendarSchema.safeParse({ weeklyOffs: [], holidays: [{ date: '2026-10-02', name: '  ', kind: 'public' }] }).success, false);
    assert.equal(calendarSchema.safeParse({ weeklyOffs: [], holidays: [{ date: '2026-10-02', name: 'x', kind: 'other' }] }).success, false);
  });
});

describe('leave plans', () => {
  const plan: LeavePlan = { id: 'p1', name: 'Standard', monthlyAllowance: 1.5, carryForward: true, carryCap: 3, yearStartMonth: 4 };
  const prev = (allowed: number, taken: number): RunSnapshot => ({ net: 0, warnings: [], finalisedAt: '2026-09-02T00:00:00Z', result: { gross: 0, deductions: 0, additions: 0, net: 0, lines: [], rates: { day: 0, hour: 0 }, metrics: metrics({ leaves_allowed: allowed, leaves_taken: taken }) } });
  it('carries unused days in from the finalised month before, up to the cap', () => {
    assert.equal(carryIn(plan, '2026-09', prev(1.5, 0.5)).days, 1);
    assert.equal(carryIn(plan, '2026-09', prev(4.5, 0)).days, 3);
    assert.equal(carryIn(plan, '2026-09', prev(1.5, 2)).days, 0);
  });
  it('carries nothing without carry forward, at the start of a new leave year, or without a finalised month before', () => {
    assert.equal(carryIn({ ...plan, carryForward: false }, '2026-09', prev(1.5, 0)).days, 0);
    assert.equal(carryIn(plan, '2026-04', prev(1.5, 0)).days, 0);
    const none = carryIn(plan, '2026-09', null);
    assert.equal(none.days, 0);
    assert.match(none.warning ?? '', /not finalised/);
  });
  it('has no cap when the cap is empty', () => assert.equal(carryIn({ ...plan, carryCap: null }, '2026-09', prev(9, 0)).days, 9));
  it('a plan sets the allowance and its carried days add to it', () => {
    const settings: Settings = { weeklyOffs: [], holidays: [], defaultRules: [] };
    const p: StoredProfile = { userId: 'u', monthlyPay: 26000, dayBasis: 'working', hoursPerDay: 8, monthlyHoursTarget: null, monthlyLeaveAllowance: 9, leavePlanId: 'p1', deductionsApply: true, useDefaultRules: true, rules: [] };
    const c = computeForPerson({ month: '2026-09', today: '2026-10-05', settings, profile: p, attendance: [], leaves: [], plan, prevRun: prev(1.5, 0.5) });
    assert.equal(c.result.metrics.leaves_allowed, 2.5);
    assert.equal(c.result.metrics.leaves_carried_in, 1);
  });
  it('without a plan the person own allowance applies', () => {
    const settings: Settings = { weeklyOffs: [], holidays: [], defaultRules: [] };
    const p: StoredProfile = { userId: 'u', monthlyPay: 26000, dayBasis: 'working', hoursPerDay: 8, monthlyHoursTarget: null, monthlyLeaveAllowance: 2, leavePlanId: null, deductionsApply: true, useDefaultRules: true, rules: [] };
    assert.equal(computeForPerson({ month: '2026-09', today: '2026-10-05', settings, profile: p, attendance: [], leaves: [], plan }).result.metrics.leaves_allowed, 2);
  });
  it('the plan schema needs a name and sensible numbers', () => {
    assert.ok(leavePlanSchema.safeParse({ name: 'Standard', monthlyAllowance: 1.5, carryForward: true, carryCap: 3, yearStartMonth: 4 }).success);
    for (const bad of [{ name: ' ' }, { monthlyAllowance: -1 }, { yearStartMonth: 13 }]) assert.equal(leavePlanSchema.safeParse({ name: 'S', monthlyAllowance: 1, carryForward: false, carryCap: null, yearStartMonth: 4, ...bad }).success, false);
  });
});

describe('attendance fix input', () => {
  const ok = { userId: '11111111-1111-4111-8111-111111111111', date: '2026-09-10', status: 'present', checkIn: '09:30', checkOut: '18:00', reason: 'Forgot to check out' };
  it('accepts a normal correction', () => assert.ok(attendanceFixSchema.safeParse(ok).success));
  it('needs a reason, a check-in before a check-out, and real times', () => {
    for (const bad of [{ reason: '' }, { reason: 'ab' }, { checkOut: '08:00' }, { checkIn: null }, { checkIn: '9:30' }, { status: 'holiday' }]) assert.equal(attendanceFixSchema.safeParse({ ...ok, ...bad }).success, false);
  });
  it('a missing check-out can be left empty and resolved later', () => assert.ok(attendanceFixSchema.safeParse({ ...ok, checkOut: null }).success));
});
