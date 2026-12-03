// Turns a month of attendance and approved leave into the numbers the payroll rules read. Pure.
import type { Metrics } from '@/lib/services/payroll-rules';

export interface AttendanceRow { date: string; status: string | null; checkIn: string | null; checkOut: string | null }
export interface LeaveRow { from: string; to: string; type: string; /** A half-day request: counts as half a day of leave. Only meaningful for a single date. */ half?: boolean }

export interface MetricsInput {
  /** 'YYYY-MM' */
  month: string;
  /** Today in IST as 'YYYY-MM-DD'. Days from today onwards are not counted. */
  today: string;
  person: { leaveAllowance: number; hoursPerDay: number; hoursTarget: number | null; /** Days of leave brought forward from earlier months by the person's leave plan. */ leaveCarriedIn?: number };
  weeklyOffs: number[];
  holidays: string[];
  attendance: AttendanceRow[];
  /** Approved leave only. */
  leaves: LeaveRow[];
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function monthDates(month: string): string[] {
  const [y, m] = month.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

const dayOfWeek = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

export function expand(from: string, to: string): string[] {
  const out: string[] = [];
  const end = new Date(`${to}T00:00:00Z`).getTime();
  for (let t = new Date(`${from}T00:00:00Z`).getTime(); t <= end && out.length < 400; t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

export function computeMetrics(input: MetricsInput): { metrics: Metrics; warnings: string[] } {
  const { month, today, person } = input;
  const dates = monthDates(month);
  const off = new Set(input.weeklyOffs);
  const holidays = new Set(input.holidays);
  const isWorking = (d: string) => !off.has(dayOfWeek(d)) && !holidays.has(d);
  const working = dates.filter(isWorking);
  // Paid holidays: listed holidays that are not already a weekly off. Sundays are always off, so they never count here.
  const paidHolidays = dates.filter((d) => holidays.has(d) && !off.has(dayOfWeek(d))).length;
  const allowed = round2(person.leaveAllowance + (person.leaveCarriedIn ?? 0));
  const counted = new Set(dates.filter((d) => d < today));
  const workingCounted = working.filter((d) => counted.has(d));
  const warnings: string[] = [];
  if (counted.size > 0 && counted.size < dates.length) warnings.push(`This month is in progress: only days before ${today} are counted.`);

  // Leave: approved requests first, then attendance rows marked as leave that no request covers.
  const leaveByDate = new Map<string, { type: string; w: number }>();
  for (const l of input.leaves) for (const d of expand(l.from, l.to)) if (d.startsWith(month) && isWorking(d) && counted.has(d)) leaveByDate.set(d, { type: l.type, w: l.half && l.from === l.to ? 0.5 : 1 });
  for (const a of input.attendance) {
    if (!a.date.startsWith(month) || !isWorking(a.date) || !counted.has(a.date) || leaveByDate.has(a.date)) continue;
    if (a.status === 'leave') leaveByDate.set(a.date, { type: 'other', w: 1 });
    // A half day marked in attendance is half a day of leave, with the other half worked.
    else if (a.status === 'half_day') leaveByDate.set(a.date, { type: 'other', w: 0.5 });
  }
  const leaveDays = round2([...leaveByDate.values()].reduce((n, v) => n + v.w, 0));
  const compDays = round2([...leaveByDate.values()].filter((v) => v.type === 'comp').reduce((n, v) => n + v.w, 0));
  const leavesTaken = round2(leaveDays - compDays);

  // How much of each working day was worked: 1 for a full day, 0.5 for a half day marked in attendance.
  const presentWeight = new Map<string, number>();
  let worked = 0;
  let noCheckout = 0;
  for (const a of input.attendance) {
    if (!a.date.startsWith(month) || !counted.has(a.date)) continue;
    if (a.status !== 'present' && a.status !== 'work_from_home' && a.status !== 'half_day') continue;
    if (isWorking(a.date)) presentWeight.set(a.date, a.status === 'half_day' ? 0.5 : 1);
    if (a.checkIn && a.checkOut) {
      const h = (new Date(a.checkOut).getTime() - new Date(a.checkIn).getTime()) / 3_600_000;
      worked += Number.isFinite(h) ? Math.min(24, Math.max(0, h)) : 0;
    } else {
      worked += person.hoursPerDay; // no usable times: count a full day rather than punish a missed tap
      if (a.checkIn && !a.checkOut) noCheckout += 1;
    }
  }
  if (noCheckout > 0) warnings.push(`${noCheckout} day(s) have a check-in and no check-out. They are counted as full days.`);

  // What is neither worked nor covered by leave is absence: a half day of leave with no attendance is half a day absent.
  const absent = round2(workingCounted.reduce((n, d) => n + Math.max(0, 1 - (presentWeight.get(d) ?? 0) - (leaveByDate.get(d)?.w ?? 0)), 0));
  const workingTotal = working.length;
  const workingNet = Math.max(0, workingCounted.length - leaveDays);
  const target = person.hoursTarget !== null && workingTotal > 0
    ? (person.hoursTarget * workingNet) / workingTotal
    : workingNet * person.hoursPerDay;
  const workedR = round2(worked);
  const targetR = round2(target);

  const metrics: Metrics = {
    days_in_month: dates.length,
    working_days: workingTotal,
    days_present: round2([...presentWeight.values()].reduce((n, v) => n + v, 0)),
    absent_days: absent,
    leaves_taken: leavesTaken,
    leaves_allowed: allowed,
    leaves_excess: Math.max(0, round2(leavesTaken - allowed)),
    leave_days_comp: compDays,
    leaves_carried_in: round2(person.leaveCarriedIn ?? 0),
    holidays: paidHolidays,
    hours_target: targetR,
    hours_worked: workedR,
    hours_shortfall: Math.max(0, round2(targetR - workedR)),
    hours_overtime: Math.max(0, round2(workedR - targetR)),
  };
  return { metrics, warnings };
}
