import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeForPerson, buildSheet, type StoredProfile, type Settings, type RunSnapshot } from '@/lib/services/payroll-sheet';
import { monthDates } from '@/lib/services/payroll-inputs';
import { EXAMPLE_RULES } from './fixtures/payroll-rules';

const settings: Settings = { weeklyOffs: [0], holidays: [], defaultRules: EXAMPLE_RULES.map((r) => ({ ...r, enabled: r.id === 'excess_leave' })) };
const profile = (o: Partial<StoredProfile> = {}): StoredProfile => ({
  userId: 'u1', monthlyPay: 26000, dayBasis: 'working', hoursPerDay: 8, monthlyHoursTarget: null, monthlyLeaveAllowance: 1, leavePlanId: null, deductionsApply: true, useDefaultRules: true, rules: [], ...o,
});
const month = '2026-09';
const today = '2026-10-05';
const logs = monthDates(month).filter((d) => new Date(`${d}T00:00:00Z`).getUTCDay() !== 0).map((date) => ({ date, status: 'present', checkIn: `${date}T09:00:00+05:30`, checkOut: `${date}T17:00:00+05:30` }));

describe('computeForPerson', () => {
  it('uses the firm default rules unless the person has their own', () => {
    const leaves = [{ from: '2026-09-08', to: '2026-09-10', type: 'paid' }];
    const own = computeForPerson({ month, today, settings, profile: profile({ useDefaultRules: false, rules: [] }), attendance: logs, leaves });
    assert.equal(own.result.deductions, 0);
    const dflt = computeForPerson({ month, today, settings, profile: profile(), attendance: logs.filter((l) => !['2026-09-08', '2026-09-09', '2026-09-10'].includes(l.date)), leaves });
    assert.equal(dflt.result.metrics.leaves_excess, 2);
    assert.equal(dflt.result.deductions, 2000);
  });
  it('a person who is never deducted from keeps full pay', () => {
    const r = computeForPerson({ month, today, settings, profile: profile({ deductionsApply: false }), attendance: [], leaves: [{ from: '2026-09-08', to: '2026-09-12', type: 'paid' }] });
    assert.equal(r.result.net, 26000);
  });
});

describe('buildSheet', () => {
  const people = [{ id: 'u1', name: 'Asha', role: 'team' }, { id: 'u2', name: 'Bala', role: 'team' }, { id: 'u3', name: 'Chitra', role: 'team' }];
  const snap: RunSnapshot = { net: 1234, result: { gross: 1500, deductions: 266, additions: 0, net: 1234, lines: [], metrics: {} as never, rates: { day: 0, hour: 0 } }, warnings: [], finalisedAt: '2026-10-02T00:00:00Z' };
  it('marks people without a profile as not set up, drafts as draft and finalised runs as final, using the saved payslip', () => {
    const rows = buildSheet({
      month, today, settings, people,
      profiles: new Map([['u1', profile()], ['u3', profile({ userId: 'u3' })]]),
      attendance: new Map([['u1', logs]]), leaves: new Map(), runs: new Map([['u3', snap]]),
    });
    assert.deepEqual(rows.map((r) => [r.person.id, r.status]), [['u1', 'draft'], ['u2', 'not_set_up'], ['u3', 'final']]);
    assert.equal(rows[2].result?.net, 1234);
    assert.equal(rows[1].result, null);
  });
  it('lists people alphabetically', () => {
    const rows = buildSheet({ month, today, settings, people: [...people].reverse(), profiles: new Map(), attendance: new Map(), leaves: new Map(), runs: new Map() });
    assert.deepEqual(rows.map((r) => r.person.name), ['Asha', 'Bala', 'Chitra']);
  });
});

describe('month helpers', () => {
  it('moves across year ends and names the month', async () => {
    const { shiftMonth, lastFullMonth, monthLabel } = await import('@/lib/services/payroll-sheet');
    assert.equal(shiftMonth('2026-01', -1), '2025-12');
    assert.equal(shiftMonth('2026-12', 1), '2027-01');
    assert.equal(lastFullMonth('2026-12-01'), '2026-11');
    assert.equal(monthLabel('2026-11'), 'November 2026');
  });
});
