import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { fetchAll } from '@/lib/supabase/fetch-all';
import { z } from 'zod';
import { holidaySchema, parseStoredRules } from '@/lib/validation/payroll';
import { monthDates, type AttendanceRow, type LeaveRow } from '@/lib/services/payroll-inputs';
import type { Adjustment } from '@/lib/services/payroll-adjustments';
import type { Holiday, Person, RunSnapshot, Settings, StoredProfile } from '@/lib/services/payroll-sheet';
import type { LeavePlan } from '@/lib/services/leave-plan';
import type { PayrollRule } from '@/lib/services/payroll-rules';

// Database access for payroll. Super admin only: row level security on all three tables returns nothing to anyone else.

function parseHolidays(raw: unknown): Holiday[] {
  const r = z.array(holidaySchema).safeParse(raw);
  if (r.success) return r.data.slice().sort((a, b) => a.date.localeCompare(b.date));
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((x) => { const p = holidaySchema.safeParse(x); return p.success ? [p.data] : []; }).sort((a, b) => a.date.localeCompare(b.date));
}

export async function loadSettings(): Promise<Settings> {
  const { data, error } = await createClient().from('payroll_settings').select('weekly_offs, holiday_list, default_rules').eq('id', true).maybeSingle();
  if (error) throw error;
  return {
    // Sunday is always off and handled in code, so only the extra weekly offs are kept here.
    weeklyOffs: ((data?.weekly_offs as number[] | undefined) ?? []).filter((d) => d !== 0),
    holidays: parseHolidays(data?.holiday_list),
    defaultRules: parseStoredRules(data?.default_rules),
  };
}

async function updateSettings(patch: Record<string, unknown>, by: string): Promise<void> {
  const { data, error } = await createClient().from('payroll_settings').update({ ...patch, updated_at: new Date().toISOString(), updated_by: by }).eq('id', true).select('id');
  if (error) throw error;
  if (!data || data.length === 0) throw new Error('Payroll settings were not saved');
}

export const saveCalendar = (c: { weeklyOffs: number[]; holidays: Holiday[] }, by: string) =>
  updateSettings({ weekly_offs: c.weeklyOffs, holiday_list: c.holidays, holidays: [...new Set(c.holidays.map((h) => h.date))].sort() }, by);
export const saveDefaultRules = (rules: PayrollRule[], by: string) => updateSettings({ default_rules: rules }, by);

export async function listPeople(): Promise<Person[]> {
  const { data, error } = await createClient().from('users_profile').select('id, full_name, email, role').eq('is_active', true).in('role', ['admin', 'team']).order('full_name');
  if (error) throw error;
  return (data ?? []).map((u: any) => ({ id: u.id, name: u.full_name || u.email || 'Unnamed', role: u.role }));
}

const toProfile = (r: any): StoredProfile => ({
  userId: r.user_id,
  monthlyPay: Number(r.monthly_pay),
  dayBasis: r.day_basis,
  hoursPerDay: Number(r.hours_per_day),
  monthlyHoursTarget: r.monthly_hours_target === null ? null : Number(r.monthly_hours_target),
  monthlyLeaveAllowance: Number(r.monthly_leave_allowance),
  leavePlanId: r.leave_plan_id ?? null,
  deductionsApply: !!r.deductions_apply,
  useDefaultRules: !!r.use_default_rules,
  rules: parseStoredRules(r.rules),
});

export async function loadProfiles(): Promise<Map<string, StoredProfile>> {
  const rows = await fetchAll<any>(() => createClient().from('payroll_profiles').select('*'), 5000, 1000, 'user_id');
  return new Map(rows.map((r) => [r.user_id as string, toProfile(r)]));
}

export async function loadProfile(userId: string): Promise<StoredProfile | null> {
  const { data, error } = await createClient().from('payroll_profiles').select('*').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return data ? toProfile(data) : null;
}

export async function saveProfile(p: StoredProfile, by: string): Promise<void> {
  const { data, error } = await createClient().from('payroll_profiles').upsert({
    user_id: p.userId, monthly_pay: p.monthlyPay, day_basis: p.dayBasis, hours_per_day: p.hoursPerDay, monthly_hours_target: p.monthlyHoursTarget,
    monthly_leave_allowance: p.monthlyLeaveAllowance, leave_plan_id: p.leavePlanId, deductions_apply: p.deductionsApply, use_default_rules: p.useDefaultRules, rules: p.rules,
    updated_at: new Date().toISOString(), updated_by: by,
  }, { onConflict: 'user_id' }).select('user_id');
  if (error) throw error;
  if (!data || data.length === 0) throw new Error('The pay setup was not saved');
}

/** Attendance and approved leave for everyone in a month, grouped by person. Paged: a month of a whole firm can pass 1,000 rows. */
export async function loadMonthData(month: string): Promise<{ attendance: Map<string, AttendanceRow[]>; leaves: Map<string, LeaveRow[]> }> {
  const dates = monthDates(month);
  const first = dates[0];
  const last = dates[dates.length - 1];
  const sb = createClient();
  const [att, lv] = await Promise.all([
    fetchAll<any>(() => sb.from('attendance_logs').select('id, user_id, attendance_date, status, check_in_time, check_out_time').gte('attendance_date', first).lte('attendance_date', last)),
    fetchAll<any>(() => sb.from('leave_requests').select('id, user_id, leave_type, from_date, to_date, half_day').eq('status', 'approved').lte('from_date', last).gte('to_date', first)),
  ]);
  const attendance = new Map<string, AttendanceRow[]>();
  for (const r of att) attendance.set(r.user_id, [...(attendance.get(r.user_id) ?? []), { date: r.attendance_date, status: r.status, checkIn: r.check_in_time, checkOut: r.check_out_time }]);
  const leaves = new Map<string, LeaveRow[]>();
  for (const r of lv) leaves.set(r.user_id, [...(leaves.get(r.user_id) ?? []), { from: r.from_date, to: r.to_date, type: r.leave_type, half: !!r.half_day }]);
  return { attendance, leaves };
}

const toRun = (r: any): RunSnapshot => ({ net: Number(r.net), result: r.snapshot.result, warnings: r.snapshot.warnings ?? [], finalisedAt: r.finalised_at });

export async function loadRuns(month: string): Promise<Map<string, RunSnapshot>> {
  const rows = await fetchAll<any>(() => createClient().from('payroll_runs').select('user_id, net, snapshot, finalised_at').eq('month', month), 5000, 1000, 'user_id');
  return new Map(rows.map((r) => [r.user_id as string, toRun(r)]));
}

export async function loadRun(userId: string, month: string): Promise<RunSnapshot | null> {
  const { data, error } = await createClient().from('payroll_runs').select('user_id, net, snapshot, finalised_at').eq('user_id', userId).eq('month', month).maybeSingle();
  if (error) throw error;
  return data ? toRun(data) : null;
}

export async function saveRun(userId: string, month: string, snap: Omit<RunSnapshot, 'finalisedAt'>, by: string): Promise<void> {
  const { data, error } = await createClient().from('payroll_runs').upsert(
    { user_id: userId, month, net: snap.net, snapshot: { result: snap.result, warnings: snap.warnings }, finalised_by: by, finalised_at: new Date().toISOString() },
    { onConflict: 'user_id,month' },
  ).select('id');
  if (error) throw error;
  if (!data || data.length === 0) throw new Error('The month was not finalised');
}

export async function deleteRun(userId: string, month: string): Promise<void> {
  const { data, error } = await createClient().from('payroll_runs').delete().eq('user_id', userId).eq('month', month).select('id');
  if (error) throw error;
  if (!data || data.length === 0) throw new Error('There was no finalised month to reopen');
}

// ---- One-off adjustments (super admin only) ----

export interface StoredAdjustment extends Adjustment { userId: string; month: string }
const toAdjustment = (r: any): StoredAdjustment => ({ id: r.id, userId: r.user_id, month: r.month, label: r.label, kind: r.kind, amount: Number(r.amount), note: r.note ?? '' });

export async function loadAdjustments(month: string): Promise<Map<string, Adjustment[]>> {
  const rows = await fetchAll<any>(() => createClient().from('payroll_adjustments').select('id, user_id, month, label, kind, amount, note').eq('month', month), 5000, 1000, 'id');
  const out = new Map<string, Adjustment[]>();
  for (const r of rows) out.set(r.user_id, [...(out.get(r.user_id) ?? []), toAdjustment(r)]);
  return out;
}

export async function loadAdjustment(id: string): Promise<StoredAdjustment | null> {
  const { data, error } = await createClient().from('payroll_adjustments').select('id, user_id, month, label, kind, amount, note').eq('id', id).maybeSingle();
  if (error) throw error;
  return data ? toAdjustment(data) : null;
}

export async function addAdjustment(a: { userId: string; month: string; label: string; kind: 'addition' | 'deduction'; amount: number; note: string }, by: string): Promise<void> {
  const { data, error } = await createClient().from('payroll_adjustments')
    .insert({ user_id: a.userId, month: a.month, label: a.label, kind: a.kind, amount: a.amount, note: a.note, created_by: by }).select('id');
  if (error) throw error;
  if (!data || data.length === 0) throw new Error('The adjustment was not saved');
}

export async function deleteAdjustment(id: string): Promise<void> {
  const { data, error } = await createClient().from('payroll_adjustments').delete().eq('id', id).select('id');
  if (error) throw error;
  if (!data || data.length === 0) throw new Error('The adjustment was not removed');
}

// ---- A person's own finalised payslips (row level security lets a person read only their own rows) ----

export async function loadOwnRuns(userId: string): Promise<Array<{ month: string; net: number; finalisedAt: string }>> {
  const { data, error } = await createClient().from('payroll_runs').select('month, net, finalised_at').eq('user_id', userId).order('month', { ascending: false }).limit(60);
  if (error) throw error;
  return (data ?? []).map((r: any) => ({ month: r.month, net: Number(r.net), finalisedAt: r.finalised_at }));
}

export async function loadOwnRun(userId: string, month: string): Promise<RunSnapshot | null> {
  return loadRun(userId, month);
}

// ---- Leave plans (super admin only) ----

const toPlan = (r: any): LeavePlan => ({ id: r.id, name: r.name, monthlyAllowance: Number(r.monthly_allowance), carryForward: !!r.carry_forward, carryCap: r.carry_cap === null ? null : Number(r.carry_cap), yearStartMonth: Number(r.year_start_month) });

export async function loadPlans(): Promise<LeavePlan[]> {
  const { data, error } = await createClient().from('payroll_leave_plans').select('*').order('name').limit(500);
  if (error) throw error;
  return (data ?? []).map(toPlan);
}

export async function savePlan(p: Omit<LeavePlan, 'id'> & { id?: string }, by: string): Promise<void> {
  const row = { name: p.name, monthly_allowance: p.monthlyAllowance, carry_forward: p.carryForward, carry_cap: p.carryForward ? p.carryCap : null, year_start_month: p.yearStartMonth, updated_at: new Date().toISOString(), updated_by: by };
  const q = p.id ? createClient().from('payroll_leave_plans').update(row).eq('id', p.id) : createClient().from('payroll_leave_plans').insert(row);
  const { data, error } = await q.select('id');
  if (error) {
    if ((error as { code?: string }).code === '23505') throw new Error('A leave plan with this name already exists');
    throw error;
  }
  if (!data || data.length === 0) throw new Error('The leave plan was not saved');
}

export async function deletePlan(id: string): Promise<void> {
  const { data, error } = await createClient().from('payroll_leave_plans').delete().eq('id', id).select('id');
  if (error) throw error;
  if (!data || data.length === 0) throw new Error('The leave plan was not removed');
}

/** How many people follow each plan. */
export async function planUsage(): Promise<Map<string, number>> {
  const rows = await fetchAll<any>(() => createClient().from('payroll_profiles').select('user_id, leave_plan_id'), 5000, 1000, 'user_id');
  const out = new Map<string, number>();
  for (const r of rows) if (r.leave_plan_id) out.set(r.leave_plan_id, (out.get(r.leave_plan_id) ?? 0) + 1);
  return out;
}

// ---- Attendance corrections (super admin only: checked in the action; admins can write attendance by row level security) ----

export interface DayRecord { id: string; date: string; status: string; checkIn: string | null; checkOut: string | null; reason: string | null; manual: boolean }

export async function loadPersonAttendance(userId: string, month: string): Promise<DayRecord[]> {
  const dates = monthDates(month);
  const rows = await fetchAll<any>(() => createClient().from('attendance_logs').select('id, attendance_date, status, check_in_time, check_out_time, override_reason, is_manually_created').eq('user_id', userId).gte('attendance_date', dates[0]).lte('attendance_date', dates[dates.length - 1]));
  return rows.map((r) => ({ id: r.id, date: r.attendance_date, status: r.status, checkIn: r.check_in_time, checkOut: r.check_out_time, reason: r.override_reason, manual: !!r.is_manually_created }));
}

export async function upsertAttendance(a: { userId: string; date: string; status: string; checkIn: string | null; checkOut: string | null; reason: string }, by: string): Promise<void> {
  const { data, error } = await createClient().from('attendance_logs').upsert({
    user_id: a.userId, attendance_date: a.date, status: a.status, check_in_time: a.checkIn, check_out_time: a.checkOut,
    is_manually_created: true, override_reason: a.reason, overridden_by: by,
  }, { onConflict: 'user_id,attendance_date' }).select('id');
  if (error) throw error;
  if (!data || data.length === 0) throw new Error('The attendance record was not saved');
}

/** Everything one month of payroll needs, loaded together. */
export async function loadContext(month: string, previous: string) {
  const [settings, people, profiles, runs, prevRuns, plans, adjustments, data] = await Promise.all([
    loadSettings(), listPeople(), loadProfiles(), loadRuns(month), loadRuns(previous), loadPlans(), loadAdjustments(month), loadMonthData(month),
  ]);
  return { settings, people, profiles, runs, prevRuns, plans: new Map(plans.map((p) => [p.id, p])), adjustments, attendance: data.attendance, leaves: data.leaves };
}
export type PayrollContext = Awaited<ReturnType<typeof loadContext>>;

/** A person's finalised payslips between two months (inclusive), oldest first. */
export async function loadUserRuns(userId: string, from: string, to: string): Promise<Array<{ month: string; run: RunSnapshot }>> {
  const { data, error } = await createClient().from('payroll_runs').select('month, net, snapshot, finalised_at').eq('user_id', userId).gte('month', from).lte('month', to).order('month').limit(24);
  if (error) throw error;
  return (data ?? []).map((r: any) => ({ month: r.month, run: toRun(r) }));
}
