import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { fetchAll } from '@/lib/supabase/fetch-all';
import { parseStoredRules } from '@/lib/validation/payroll';
import { monthDates, type AttendanceRow, type LeaveRow } from '@/lib/services/payroll-inputs';
import type { Adjustment } from '@/lib/services/payroll-adjustments';
import type { Person, RunSnapshot, Settings, StoredProfile } from '@/lib/services/payroll-sheet';

// Database access for payroll. Super admin only: row level security on all three tables returns nothing to anyone else.

export async function loadSettings(): Promise<Settings> {
  const { data, error } = await createClient().from('payroll_settings').select('weekly_offs, holidays, default_rules').eq('id', true).maybeSingle();
  if (error) throw error;
  return {
    weeklyOffs: (data?.weekly_offs as number[] | undefined) ?? [0],
    holidays: ((data?.holidays as string[] | undefined) ?? []).slice().sort(),
    defaultRules: parseStoredRules(data?.default_rules),
  };
}

export async function saveSettings(s: Settings, by: string): Promise<void> {
  const { data, error } = await createClient().from('payroll_settings')
    .update({ weekly_offs: s.weeklyOffs, holidays: s.holidays, default_rules: s.defaultRules, updated_at: new Date().toISOString(), updated_by: by })
    .eq('id', true).select('id');
  if (error) throw error;
  if (!data || data.length === 0) throw new Error('Payroll settings were not saved');
}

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
    monthly_leave_allowance: p.monthlyLeaveAllowance, deductions_apply: p.deductionsApply, use_default_rules: p.useDefaultRules, rules: p.rules,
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
    fetchAll<any>(() => sb.from('leave_requests').select('id, user_id, leave_type, from_date, to_date').eq('status', 'approved').lte('from_date', last).gte('to_date', first)),
  ]);
  const attendance = new Map<string, AttendanceRow[]>();
  for (const r of att) attendance.set(r.user_id, [...(attendance.get(r.user_id) ?? []), { date: r.attendance_date, status: r.status, checkIn: r.check_in_time, checkOut: r.check_out_time }]);
  const leaves = new Map<string, LeaveRow[]>();
  for (const r of lv) leaves.set(r.user_id, [...(leaves.get(r.user_id) ?? []), { from: r.from_date, to: r.to_date, type: r.leave_type }]);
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
