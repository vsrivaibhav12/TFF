// One month of payroll: who is set up, what each person earns this month, and which months are final. Pure.
import { evaluatePayroll, type PayrollResult, type PayrollRule } from '@/lib/services/payroll-rules';
import { computeMetrics, type AttendanceRow, type LeaveRow } from '@/lib/services/payroll-inputs';
import { applyAdjustments, type Adjustment } from '@/lib/services/payroll-adjustments';
import { carryIn, type LeavePlan } from '@/lib/services/leave-plan';

export interface Holiday { date: string; name: string; kind: 'public' | 'office' }
/** `weeklyOffs` are days off besides Sunday: Sunday is always a paid holiday and is added automatically. */
export interface Settings { weeklyOffs: number[]; holidays: Holiday[]; defaultRules: PayrollRule[] }

export interface StoredProfile {
  userId: string;
  monthlyPay: number;
  /** Stored for old records. Not used: every day of pay is monthly pay over working days plus paid holidays. */
  dayBasis: 'calendar' | 'working' | 'fixed30';
  hoursPerDay: number;
  monthlyHoursTarget: number | null;
  monthlyLeaveAllowance: number;
  /** A leave plan, when set, decides the allowance instead of `monthlyLeaveAllowance`. */
  leavePlanId: string | null;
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

export function computeForPerson(input: { month: string; today: string; settings: Settings; profile: StoredProfile; attendance: AttendanceRow[]; leaves: LeaveRow[]; adjustments?: Adjustment[]; plan?: LeavePlan | null; prevRun?: RunSnapshot | null }): Computed {
  const { profile, settings } = input;
  const plan = profile.leavePlanId ? input.plan ?? null : null;
  const carry = carryIn(plan, input.month, input.prevRun ?? null);
  const { metrics, warnings } = computeMetrics({
    month: input.month, today: input.today,
    person: { leaveAllowance: plan ? plan.monthlyAllowance : profile.monthlyLeaveAllowance, hoursPerDay: profile.hoursPerDay, hoursTarget: profile.monthlyHoursTarget, leaveCarriedIn: carry.days },
    weeklyOffs: [...new Set([0, ...settings.weeklyOffs])], holidays: settings.holidays.map((h) => h.date), attendance: input.attendance, leaves: input.leaves,
  });
  if (carry.warning) warnings.push(carry.warning);
  const rules = effectiveRules(profile, settings);
  const result = applyAdjustments(evaluatePayroll({ monthlyPay: profile.monthlyPay, hoursPerDay: profile.hoursPerDay, deductionsApply: profile.deductionsApply }, metrics, rules), input.adjustments ?? []);
  return { result, warnings, rules };
}

export type RowStatus = 'not_set_up' | 'draft' | 'final';
export interface SheetRow { person: Person; profile: StoredProfile | null; status: RowStatus; result: PayrollResult | null; warnings: string[]; finalisedAt: string | null }

export function buildSheet(input: {
  month: string; today: string; settings: Settings; people: Person[];
  profiles: Map<string, StoredProfile>; attendance: Map<string, AttendanceRow[]>; leaves: Map<string, LeaveRow[]>; runs: Map<string, RunSnapshot>; adjustments?: Map<string, Adjustment[]>; plans?: Map<string, LeavePlan>; prevRuns?: Map<string, RunSnapshot>;
}): SheetRow[] {
  return [...input.people].sort((a, b) => a.name.localeCompare(b.name)).map((person) => {
    const profile = input.profiles.get(person.id) ?? null;
    const run = input.runs.get(person.id);
    if (run) return { person, profile, status: 'final' as const, result: run.result, warnings: run.warnings, finalisedAt: run.finalisedAt };
    if (!profile) return { person, profile: null, status: 'not_set_up' as const, result: null, warnings: [], finalisedAt: null };
    const c = computeForPerson({ month: input.month, today: input.today, settings: input.settings, profile, attendance: input.attendance.get(person.id) ?? [], leaves: input.leaves.get(person.id) ?? [], adjustments: input.adjustments?.get(person.id) ?? [], plan: profile.leavePlanId ? input.plans?.get(profile.leavePlanId) ?? null : null, prevRun: input.prevRuns?.get(person.id) ?? null });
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

/** One person's computed month from everything loaded for it. Null when the person has no pay setup. */
export function computeFromContext(ctx: { settings: Settings; profiles: Map<string, StoredProfile>; attendance: Map<string, AttendanceRow[]>; leaves: Map<string, LeaveRow[]>; adjustments: Map<string, Adjustment[]>; plans: Map<string, LeavePlan>; prevRuns: Map<string, RunSnapshot> }, month: string, today: string, userId: string): Computed | null {
  const profile = ctx.profiles.get(userId);
  if (!profile) return null;
  return computeForPerson({
    month, today, settings: ctx.settings, profile, attendance: ctx.attendance.get(userId) ?? [], leaves: ctx.leaves.get(userId) ?? [],
    adjustments: ctx.adjustments.get(userId) ?? [], plan: profile.leavePlanId ? ctx.plans.get(profile.leavePlanId) ?? null : null, prevRun: ctx.prevRuns.get(userId) ?? null,
  });
}
