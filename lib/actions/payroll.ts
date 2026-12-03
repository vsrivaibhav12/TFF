'use server';
import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/auth/require-role';
import { ok, fail, ServiceError, type ActionResult } from '@/lib/actions/result';
import { writeAudit } from '@/lib/services/audit-service';
import { computeFromContext, shiftMonth } from '@/lib/services/payroll-sheet';
import { todayIST } from '@/lib/utils';
import { calendarSchema, defaultRulesSchema, leavePlanSchema, leavePlanRemoveSchema, attendanceFixSchema, profileSchema, finaliseSchema, monthSchema, adjustmentSchema, adjustmentRemoveSchema } from '@/lib/validation/payroll';
import type { PayrollRule } from '@/lib/services/payroll-rules';
import * as repo from '@/lib/repositories/payroll';

// Payroll is for the super admin only. The role gate comes first, then the super admin check; the database refuses everyone else as well.
// Admins pass every capability check, so no capability is involved.

async function superAdmin() {
  const me = await requireRole(['admin']);
  if (!me.is_prime_admin) throw new ServiceError('Only a super admin can use payroll', 'FORBIDDEN');
  return me;
}

async function guarded<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    const data = await fn();
    revalidatePath('/admin/payroll', 'layout');
    return ok(data);
  } catch (e: unknown) {
    if (e instanceof ServiceError) return fail(e.message, e.code);
    console.error('[payroll]', e);
    return fail('Could not save. Try again.', 'DB');
  }
}

function parse<T>(schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false; error: { errors: Array<{ message: string }> } } }, input: unknown): T {
  const r = schema.safeParse(input);
  if (!r.success) throw new ServiceError(r.error.errors[0]?.message ?? 'Check the values and try again', 'VALIDATION');
  return r.data;
}

export async function savePayrollCalendarAction(input: unknown): Promise<ActionResult<void>> {
  return guarded(async () => {
    const me = await superAdmin();
    const c = parse(calendarSchema, input);
    const seen = new Set<string>();
    for (const h of c.holidays) { if (seen.has(h.date)) throw new ServiceError('A date is listed twice in the holidays', 'VALIDATION'); seen.add(h.date); }
    await repo.saveCalendar({ weeklyOffs: [...new Set(c.weeklyOffs)].sort(), holidays: [...c.holidays].sort((a, b) => a.date.localeCompare(b.date)) }, me.id);
    await writeAudit({ action: 'payroll.calendar_save', entity_type: 'payroll', performed_by: me.id, details: { holidays: c.holidays.length } });
  });
}

export async function savePayrollRulesAction(input: unknown): Promise<ActionResult<void>> {
  return guarded(async () => {
    const me = await superAdmin();
    const s = parse(defaultRulesSchema, input);
    await repo.saveDefaultRules(s.defaultRules as PayrollRule[], me.id);
    await writeAudit({ action: 'payroll.rules_save', entity_type: 'payroll', performed_by: me.id, details: { rules: s.defaultRules.length } });
  });
}

export async function savePayrollProfileAction(input: unknown): Promise<ActionResult<void>> {
  return guarded(async () => {
    const me = await superAdmin();
    const p = parse(profileSchema, input);
    const existing = await repo.loadProfile(p.userId);
    await repo.saveProfile({ ...p, rules: p.rules as PayrollRule[] }, me.id);
    // The audit entry says what kind of change it was, never the pay itself.
    await writeAudit({ action: 'payroll.profile_save', entity_type: 'user', entity_id: p.userId, performed_by: me.id, details: { created: !existing, payChanged: !existing || existing.monthlyPay !== p.monthlyPay, rules: p.rules.length } });
  });
}

/** Freeze a person's month. The payslip is recomputed here from the database, never taken from the browser. */
export async function finalisePayrollAction(input: unknown): Promise<ActionResult<{ net: number }>> {
  return guarded(async () => {
    const me = await superAdmin();
    const { userId, month } = parse(finaliseSchema, input);
    const today = todayIST();
    if (month >= today.slice(0, 7)) throw new ServiceError('A month can be finalised only after it has ended', 'MONTH_OPEN');
    const ctx = await repo.loadContext(month, shiftMonth(month, -1));
    const c = computeFromContext(ctx, month, today, userId);
    if (!c) throw new ServiceError('Set up this person pay first', 'NOT_SET_UP');
    await repo.saveRun(userId, month, { net: c.result.net, result: c.result, warnings: c.warnings }, me.id);
    await writeAudit({ action: 'payroll.finalise', entity_type: 'user', entity_id: userId, performed_by: me.id, details: { month } });
    return { net: c.result.net };
  });
}

export async function reopenPayrollAction(input: unknown): Promise<ActionResult<void>> {
  return guarded(async () => {
    const me = await superAdmin();
    const { userId, month } = parse(finaliseSchema, input);
    await repo.deleteRun(userId, month);
    await writeAudit({ action: 'payroll.reopen', entity_type: 'user', entity_id: userId, performed_by: me.id, details: { month } });
  });
}

/** Finalise every set-up person who has no finalised month yet. */
export async function finaliseAllPayrollAction(input: unknown): Promise<ActionResult<{ count: number }>> {
  return guarded(async () => {
    const me = await superAdmin();
    const month = parse(monthSchema as never, (input as { month?: unknown } | null)?.month) as string;
    const today = todayIST();
    if (month >= today.slice(0, 7)) throw new ServiceError('A month can be finalised only after it has ended', 'MONTH_OPEN');
    const ctx = await repo.loadContext(month, shiftMonth(month, -1));
    const active = new Set(ctx.people.map((p) => p.id));
    let count = 0;
    for (const userId of ctx.profiles.keys()) {
      if (ctx.runs.has(userId) || !active.has(userId)) continue;
      const c = computeFromContext(ctx, month, today, userId);
      if (!c) continue;
      await repo.saveRun(userId, month, { net: c.result.net, result: c.result, warnings: c.warnings }, me.id);
      count += 1;
    }
    await writeAudit({ action: 'payroll.finalise_all', entity_type: 'payroll', performed_by: me.id, details: { month, count } });
    return { count };
  });
}

/** Add a one-off bonus or deduction to a person's month. Not allowed once the month is finalised: reopen it first. */
export async function addPayrollAdjustmentAction(input: unknown): Promise<ActionResult<void>> {
  return guarded(async () => {
    const me = await superAdmin();
    const a = parse(adjustmentSchema, input);
    if (await repo.loadRun(a.userId, a.month)) throw new ServiceError('This month is finalised. Reopen it to change adjustments', 'MONTH_FINAL');
    await repo.addAdjustment(a, me.id);
    // The audit entry names the kind of change, never the amount.
    await writeAudit({ action: 'payroll.adjustment_add', entity_type: 'user', entity_id: a.userId, performed_by: me.id, details: { month: a.month, kind: a.kind } });
  });
}

export async function removePayrollAdjustmentAction(input: unknown): Promise<ActionResult<void>> {
  return guarded(async () => {
    const me = await superAdmin();
    const { id } = parse(adjustmentRemoveSchema, input);
    const a = await repo.loadAdjustment(id);
    if (!a) throw new ServiceError('That adjustment no longer exists', 'NOT_FOUND');
    if (await repo.loadRun(a.userId, a.month)) throw new ServiceError('This month is finalised. Reopen it to change adjustments', 'MONTH_FINAL');
    await repo.deleteAdjustment(id);
    await writeAudit({ action: 'payroll.adjustment_remove', entity_type: 'user', entity_id: a.userId, performed_by: me.id, details: { month: a.month, kind: a.kind } });
  });
}

export async function saveLeavePlanAction(input: unknown): Promise<ActionResult<void>> {
  return guarded(async () => {
    const me = await superAdmin();
    const p = parse(leavePlanSchema, input);
    try {
      await repo.savePlan({ ...p, carryCap: p.carryForward ? p.carryCap : null }, me.id);
    } catch (e) {
      if (e instanceof Error && e.message.includes('already exists')) throw new ServiceError(e.message, 'DUPLICATE');
      throw e;
    }
    await writeAudit({ action: 'payroll.leave_plan_save', entity_type: 'payroll', performed_by: me.id, details: { name: p.name, created: !p.id } });
  });
}

export async function removeLeavePlanAction(input: unknown): Promise<ActionResult<void>> {
  return guarded(async () => {
    const me = await superAdmin();
    const { id } = parse(leavePlanRemoveSchema, input);
    await repo.deletePlan(id);
    await writeAudit({ action: 'payroll.leave_plan_remove', entity_type: 'payroll', performed_by: me.id, details: { id } });
  });
}

const toTimestamp = (date: string, hhmm: string | null) => (hhmm ? `${date}T${hhmm}:00+05:30` : null);

/**
 * Correct one person's attendance for one day: status and times, with a reason. Fixes a missing check-out or a wrong mark.
 * A super admin only. The change is audited with the reason, never with pay.
 */
export async function fixAttendanceAction(input: unknown): Promise<ActionResult<void>> {
  return guarded(async () => {
    const me = await superAdmin();
    const a = parse(attendanceFixSchema, input);
    if (a.date >= todayIST()) throw new ServiceError('Attendance can be corrected for days before today', 'VALIDATION');
    const times = a.status === 'present' || a.status === 'work_from_home' || a.status === 'half_day';
    await repo.upsertAttendance({ userId: a.userId, date: a.date, status: a.status, checkIn: times ? toTimestamp(a.date, a.checkIn) : null, checkOut: times ? toTimestamp(a.date, a.checkOut) : null, reason: a.reason }, me.id);
    await writeAudit({ action: 'attendance.override', entity_type: 'attendance', entity_id: a.userId, performed_by: me.id, details: { date: a.date, status: a.status, reason: a.reason, source: 'payroll' } });
  });
}
