import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeMetrics, monthDates, type AttendanceRow, type LeaveRow } from '@/lib/services/payroll-inputs';

const cfg = { weeklyOffs: [0], holidays: [] as string[] };
const person = { leaveAllowance: 2, hoursPerDay: 8, hoursTarget: null as number | null };
const present = (date: string, inH = 9, outH = 17): AttendanceRow => ({ date, status: 'present', checkIn: `${date}T${String(inH).padStart(2, '0')}:00:00+05:30`, checkOut: `${date}T${String(outH).padStart(2, '0')}:00:00+05:30` });

describe('monthDates', () => {
  it('lists every date of the month', () => {
    assert.equal(monthDates('2026-02').length, 28);
    assert.equal(monthDates('2026-10')[0], '2026-10-01');
    assert.equal(monthDates('2026-10').at(-1), '2026-10-31');
  });
});

describe('computeMetrics', () => {
  // September 2026: 30 days, Sundays on 6, 13, 20, 27, so 26 working days.
  const sept = '2026-09';
  const today = '2026-10-05';
  const workdays = monthDates(sept).filter((d) => new Date(`${d}T00:00:00Z`).getUTCDay() !== 0);

  it('counts working days from the weekly offs and the holidays', () => {
    assert.equal(computeMetrics({ month: sept, today, person, ...cfg, attendance: [], leaves: [] }).metrics.working_days, 26);
    assert.equal(computeMetrics({ month: sept, today, person, weeklyOffs: [0], holidays: ['2026-09-15'], attendance: [], leaves: [] }).metrics.working_days, 25);
  });
  it('a full month of 8 hour days has no shortfall and no absence', () => {
    const r = computeMetrics({ month: sept, today, person, ...cfg, attendance: workdays.map((d) => present(d)), leaves: [] });
    assert.equal(r.metrics.days_present, 26);
    assert.equal(r.metrics.hours_worked, 208);
    assert.equal(r.metrics.hours_target, 208);
    assert.equal(r.metrics.hours_shortfall, 0);
    assert.equal(r.metrics.absent_days, 0);
  });
  it('a missing day is an absence, a day inside approved leave is not', () => {
    const logs = workdays.filter((d) => d !== '2026-09-10' && d !== '2026-09-11').map((d) => present(d));
    const r = computeMetrics({ month: sept, today, person, ...cfg, attendance: logs, leaves: [{ from: '2026-09-11', to: '2026-09-11', type: 'casual' }] });
    assert.equal(r.metrics.absent_days, 1);
    assert.equal(r.metrics.leaves_taken, 1);
    assert.equal(r.metrics.days_present, 24);
  });
  it('leave across a Sunday and a month boundary only counts working days inside the month', () => {
    const r = computeMetrics({ month: sept, today, person, ...cfg, attendance: [], leaves: [{ from: '2026-08-28', to: '2026-09-07', type: 'paid' }] });
    // 1 to 5 Sep are Tue to Sat (5 days), 6 Sep is a Sunday, 7 Sep is a Monday.
    assert.equal(r.metrics.leaves_taken, 6);
  });
  it('comp-off is leave in the records but does not use the allowance', () => {
    const r = computeMetrics({ month: sept, today, person, ...cfg, attendance: [], leaves: [{ from: '2026-09-08', to: '2026-09-09', type: 'comp' }, { from: '2026-09-10', to: '2026-09-10', type: 'paid' }] });
    assert.equal(r.metrics.leave_days_comp, 2);
    assert.equal(r.metrics.leaves_taken, 1);
  });
  it('excess is the leave taken beyond the allowance', () => {
    const r = computeMetrics({ month: sept, today, person, ...cfg, attendance: [], leaves: [{ from: '2026-09-08', to: '2026-09-11', type: 'paid' }] });
    assert.equal(r.metrics.leaves_allowed, 2);
    assert.equal(r.metrics.leaves_excess, 2);
  });
  it('hours short of the target, and the target falls with leave taken', () => {
    const logs = workdays.slice(0, 20).map((d) => present(d, 9, 16)); // 7 hour days
    const r = computeMetrics({ month: sept, today, person, ...cfg, attendance: logs, leaves: [{ from: '2026-09-28', to: '2026-09-29', type: 'paid' }] });
    // 26 working days less 2 of leave = 24 days of 8 hours.
    assert.equal(r.metrics.hours_target, 192);
    assert.equal(r.metrics.hours_worked, 140);
    assert.equal(r.metrics.hours_shortfall, 52);
  });
  it('an explicit monthly hours target is reduced in proportion to leave', () => {
    const r = computeMetrics({ month: sept, today, person: { ...person, hoursTarget: 200 }, ...cfg, attendance: [], leaves: [{ from: '2026-09-08', to: '2026-09-09', type: 'paid' }] });
    assert.equal(r.metrics.hours_target, 184.62);
  });
  it('overtime is hours above the target', () => {
    const logs = workdays.map((d) => present(d, 9, 18));
    assert.equal(computeMetrics({ month: sept, today, person, ...cfg, attendance: logs, leaves: [] }).metrics.hours_overtime, 26);
  });
  it('a day with a check-in and no check-out counts as a full day and is flagged, not punished', () => {
    const logs = workdays.map((d, i) => (i === 0 ? { date: d, status: 'present', checkIn: `${d}T09:00:00+05:30`, checkOut: null } : present(d)));
    const r = computeMetrics({ month: sept, today, person, ...cfg, attendance: logs, leaves: [] });
    assert.equal(r.metrics.hours_worked, 208);
    assert.ok(r.warnings.some((w) => /no check-out/i.test(w)));
  });
  it('a work from home day counts as present', () => {
    const r = computeMetrics({ month: sept, today, person, ...cfg, attendance: [{ date: '2026-09-02', status: 'work_from_home', checkIn: null, checkOut: null }], leaves: [] });
    assert.equal(r.metrics.days_present, 1);
  });
  it('a month still in progress only counts days before today, and says so', () => {
    const r = computeMetrics({ month: '2026-10', today: '2026-10-08', person, ...cfg, attendance: [], leaves: [] });
    // 1 to 7 October: Thursday to Wednesday, with one Sunday on the 4th.
    assert.equal(r.metrics.absent_days, 6);
    assert.ok(r.warnings.some((w) => /in progress/i.test(w)));
  });
  it('a future month has nothing to count', () => {
    const r = computeMetrics({ month: '2026-12', today: '2026-10-08', person, ...cfg, attendance: [], leaves: [] });
    assert.equal(r.metrics.absent_days, 0);
    assert.equal(r.metrics.hours_shortfall, 0);
  });
  it('attendance marked as leave counts once even when a leave request covers the same day', () => {
    const r = computeMetrics({ month: sept, today, person, ...cfg, attendance: [{ date: '2026-09-08', status: 'leave', checkIn: null, checkOut: null }], leaves: [{ from: '2026-09-08', to: '2026-09-08', type: 'paid' }] });
    assert.equal(r.metrics.leaves_taken, 1);
  });
});
