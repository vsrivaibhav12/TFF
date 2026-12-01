// One month of payroll: who is set up, what each person earns this month, and which months are final. Pure.
import { evaluatePayroll, type PayrollResult, type PayrollRule } from '@/lib/services/payroll-rules';
import { computeMetrics, type AttendanceRow, type LeaveRow } from '@/lib/services/payroll-inputs';
import { applyAdjustments, type Adjustment } from '@/lib/services/payroll-adjustments';

export interface Settings { weeklyOffs: number[]; holidays: string[]; defaultRules: PayrollRule[] }

export interface StoredProfile {
  userId: string;
  monthlyPay: number;
  dayBasis: 'calendar' | 'working' | 'fixed30';
  hoursPerDay: number;
  monthlyHoursTarget: number | null;
  monthlyLeaveAllowance: number;
  deductionsApply: boolean;
  useDefaultRules: boolean;
  rules: PayrollRule[];
}

export interface RunSnapshot { net: number; result: PayrollResult; warnings: string[]; finalisedAt: string }
export interface Person { id: string; name: string; role: string }

export interface Computed { result: PayrollResult; warnings: string[]; rules: PayrollRule[] }

export function effectiveRules(profile: StoredProfile, settings: Settings): PayrollRule[] {
  return profile.useDefaultRules ? settings.defaultRules : profile.rules;
}

export function computeForPerson(input: { month: string; today: string; settings: Settings; profile: StoredProfile; attendance: AttendanceRow[]; leaves: LeaveRow[]; adjustments?: Adjustment[] }): Computed {
  const { profile, settings } = input;
  const { metrics, warnings } = computeMetrics({
    month: input.month, today: input.today,
    person: { leaveAllowance: profile.monthlyLeaveAllowance, hoursPerDay: profile.hoursPerDay, hoursTarget: profile.monthlyHoursTarget },
    weeklyOffs: settings.weeklyOffs, holidays: settings.holidays, attendance: input.attendance, leaves: input.leaves,
  });
  const rules = effectiveRules(profile, settings);
  const result = applyAdjustments(evaluatePayroll({ monthlyPay: profile.monthlyPay, dayBasis: profile.dayBasis, hoursPerDay: profile.hoursPerDay, deductionsApply: profile.deductionsApply }, metrics, rules), input.adjustments ?? []);
  return { result, warnings, rules };
}

export type RowStatus = 'not_set_up' | 'draft' | 'final';
export interface SheetRow { person: Person; profile: StoredProfile | null; status: RowStatus; result: PayrollResult | null; warnings: string[]; finalisedAt: string | null }

export function buildSheet(input: {
  month: string; today: string; settings: Settings; people: Person[];
  profiles: Map<string, StoredProfile>; attendance: Map<string, AttendanceRow[]>; leaves: Map<string, LeaveRow[]>; runs: Map<string, RunSnapshot>; adjustments?: Map<string, Adjustment[]>;
}): SheetRow[] {
  return [...input.people].sort((a, b) => a.name.localeCompare(b.name)).map((person) => {
    const profile = input.profiles.get(person.id) ?? null;
    const run = input.runs.get(person.id);
    if (run) return { person, profile, status: 'final' as const, result: run.result, warnings: run.warnings, finalisedAt: run.finalisedAt };
    if (!profile) return { person, profile: null, status: 'not_set_up' as const, result: null, warnings: [], finalisedAt: null };
    const c = computeForPerson({ month: input.month, today: input.today, settings: input.settings, profile, attendance: input.attendance.get(person.id) ?? [], leaves: input.leaves.get(person.id) ?? [], adjustments: input.adjustments?.get(person.id) ?? [] });
    return { person, profile, status: 'draft' as const, result: c.result, warnings: c.warnings, finalisedAt: null };
  });
}

/** 'YYYY-MM' moved by whole months. */
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** The month before the one that contains `today`: the one payroll is normally run for. */
export const lastFullMonth = (today: string) => shiftMonth(today.slice(0, 7), -1);

export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}
