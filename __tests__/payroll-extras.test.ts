import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { computeMetrics } from '@/lib/services/payroll-inputs';
import { financialYearOf, yearSummary } from '@/lib/services/payroll-year';
import { isReminderDay, peopleToRemind } from '@/lib/services/checkout-reminder';
import type { PayrollResult } from '@/lib/services/payroll-rules';

const read = (f: string) => readFileSync(join(process.cwd(), f), 'utf-8');
const day = (date: string) => ({ date, status: 'present', checkIn: `${date}T09:00:00+05:30`, checkOut: `${date}T17:00:00+05:30` });
const base = { month: '2026-09', today: '2026-10-05', person: { leaveAllowance: 2, hoursPerDay: 8, hoursTarget: null }, weeklyOffs: [0], holidays: [] as string[] };

describe('half-day attendance', () => {
  it('a half day marked in attendance is half present and half leave, nobody absent', () => {
    const half = { date: '2026-09-08', status: 'half_day', checkIn: '2026-09-08T09:00:00+05:30', checkOut: '2026-09-08T13:00:00+05:30' };
    const { metrics: m } = computeMetrics({ ...base, today: '2026-09-09', attendance: [half], leaves: [] });
    assert.equal(m.leaves_taken, 0.5);
    assert.equal(m.days_present, 0.5);
    const none = computeMetrics({ ...base, today: '2026-09-09', attendance: [], leaves: [] }).metrics;
    assert.equal(none.absent_days - m.absent_days, 1, 'the day is fully accounted for: no absence is charged for it');
  });
});

describe('half-day leave', () => {
  it('a half-day request counts as half a day of leave, not a whole one', () => {
    const { metrics: m } = computeMetrics({ ...base, attendance: [], leaves: [{ from: '2026-09-08', to: '2026-09-08', type: 'paid', half: true }] });
    assert.equal(m.leaves_taken, 0.5);
  });
  it('a half day with the person present leaves nobody absent for it', () => {
    const attendance = [day('2026-09-08')];
    const { metrics: m } = computeMetrics({ ...base, attendance, leaves: [{ from: '2026-09-08', to: '2026-09-08', type: 'paid', half: true }] });
    assert.equal(m.leaves_taken, 0.5);
    assert.equal(m.days_present, 1);
  });
  it('a half day with no attendance counts as half a day absent', () => {
    const only = computeMetrics({ ...base, today: '2026-09-09', attendance: [], leaves: [{ from: '2026-09-08', to: '2026-09-08', type: 'paid', half: true }] }).metrics;
    const none = computeMetrics({ ...base, today: '2026-09-09', attendance: [], leaves: [] }).metrics;
    assert.equal(none.absent_days - only.absent_days, 0.5);
  });
  it('half only applies to a single date; a multi-day request stays whole days', () => {
    const { metrics: m } = computeMetrics({ ...base, attendance: [], leaves: [{ from: '2026-09-08', to: '2026-09-10', type: 'paid', half: true }] });
    assert.equal(m.leaves_taken, 3);
  });
  it('ordinary whole-day leave is unchanged', () => {
    const { metrics: m } = computeMetrics({ ...base, attendance: [], leaves: [{ from: '2026-09-08', to: '2026-09-09', type: 'paid' }, { from: '2026-09-10', to: '2026-09-10', type: 'comp' }] });
    assert.equal(m.leaves_taken, 2);
    assert.equal(m.leave_days_comp, 1);
  });
  it('the request action and form carry the half-day choice, and the migration adds the column', () => {
    assert.match(read('lib/actions/leave.ts'), /half_day: half/);
    assert.match(read('lib/actions/leave.ts'), /A half day is a single date/);
    assert.match(read('app/team/leave/leave-form.tsx'), /Half day/);
    assert.match(read('db/migrations/2026-12-06-half-day-leave.sql'), /add column if not exists half_day boolean not null default false/);
    assert.match(read('lib/repositories/payroll.ts'), /half_day/);
  });
});

describe('year summary', () => {
  const run = (month: string, net: number, taken: number, allowed: number, carried = 0): { month: string; result: PayrollResult } => ({
    month,
    result: { gross: 30000, deductions: 30000 - net > 0 ? 30000 - net : 0, additions: net > 30000 ? net - 30000 : 0, net, lines: [], rates: { day: 0, hour: 0 },
      metrics: { leaves_taken: taken, leaves_allowed: allowed, leaves_carried_in: carried, hours_shortfall: 0 } as never },
  });
  it('a financial year runs April to March', () => {
    assert.equal(financialYearOf('2026-03'), 2025);
    assert.equal(financialYearOf('2026-04'), 2026);
    assert.equal(financialYearOf('2026-12'), 2026);
  });
  it('totals the finalised months of the year only, oldest first', () => {
    const s = yearSummary(2026, [run('2026-06', 29000, 1, 1.5), run('2026-05', 30000, 0, 1.5), run('2027-03', 28000, 2, 1.5), run('2026-03', 1, 9, 9), run('2027-04', 1, 9, 9)]);
    assert.deepEqual(s.months.map((m) => m.month), ['2026-05', '2026-06', '2027-03']);
    assert.equal(s.net, 87000);
    assert.equal(s.leavesTaken, 3);
  });
  it('does not count carried-in days as new leave granted', () => {
    const s = yearSummary(2026, [run('2026-05', 30000, 0, 1.5), run('2026-06', 30000, 0, 2.5, 1)]);
    assert.equal(s.leavesAllowed, 3);
  });
  it('an empty year is all zeros', () => assert.equal(yearSummary(2026, []).net, 0));
});

describe('check-out reminders', () => {
  it('no reminders on Sundays, weekly offs or holidays', () => {
    assert.equal(isReminderDay('2026-09-13', [], []), false);
    assert.equal(isReminderDay('2026-09-12', [], [6]), false);
    assert.equal(isReminderDay('2026-09-14', ['2026-09-14'], []), false);
    assert.equal(isReminderDay('2026-09-14', [], []), true);
    assert.equal(isReminderDay('2026-09-12', [], []), true);
  });
  it('reminds only people who are in with no check-out', () => {
    const ids = peopleToRemind([
      { userId: 'a', status: 'present', checkIn: 't', checkOut: null },
      { userId: 'b', status: 'present', checkIn: 't', checkOut: 't2' },
      { userId: 'c', status: 'leave', checkIn: null, checkOut: null },
      { userId: 'd', status: 'work_from_home', checkIn: 't', checkOut: null },
      { userId: 'a', status: 'present', checkIn: 't', checkOut: null },
    ]);
    assert.deepEqual(ids.sort(), ['a', 'd']);
  });
  it('the cron is authorised, uses the service client, has a duration limit and is scheduled', () => {
    const src = read('app/api/cron/checkout-reminders/route.ts');
    assert.match(src, /isAuthorizedCron\(request\)/);
    assert.match(src, /createServiceClient\(\)/);
    assert.match(src, /maxDuration = 60/);
    assert.match(read('vercel.json'), /\/api\/cron\/checkout-reminders/);
  });
});

describe('print, export and attention banner', () => {
  it('the month sheet exports a CSV and warns about missing check-outs', () => {
    const src = read('app/admin/payroll/page.tsx');
    assert.match(src, /<ExportButton /);
    assert.match(src, /no check-out/);
  });
  it('payslips can be printed, and printing drops the app chrome', () => {
    assert.match(read('app/admin/payroll/[userId]/page.tsx'), /<PrintButton /);
    assert.match(read('app/account/payslips/[month]/page.tsx'), /<PrintButton /);
    assert.match(read('app/globals.css'), /@media print[\s\S]*aside, header, nav/);
  });
  it('the year summary is super admin only and has a way back', () => {
    const src = read('app/admin/payroll/[userId]/year/page.tsx');
    assert.match(src, /requireRole\('admin'\)/);
    assert.match(src, /is_prime_admin !== true\) notFound\(\)/);
    assert.match(src, /<PayrollNav [^>]*back=\{\{/);
  });
});
