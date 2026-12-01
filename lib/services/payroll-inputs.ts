// Turns a month of attendance and approved leave into the numbers the payroll rules read. Pure.
import type { Metrics } from '@/lib/services/payroll-rules';

export interface AttendanceRow { date: string; status: string | null; checkIn: string | null; checkOut: string | null }
export interface LeaveRow { from: string; to: string; type: string }

export interface MetricsInput {
  /** 'YYYY-MM' */
  month: string;
  /** Today in IST as 'YYYY-MM-DD'. Days from today onwards are not counted. */
  today: string;
  person: { leaveAllowance: number; hoursPerDay: number; hoursTarget: number | null };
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

function expand(from: string, to: string): string[] {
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
  const counted = new Set(dates.filter((d) => d < today));
  const workingCounted = working.filter((d) => counted.has(d));
  const warnings: string[] = [];
  if (counted.size > 0 && counted.size < dates.length) warnings.push(`This month is in progress: only days before ${today} are counted.`);

  // Leave: approved requests first, then attendance rows marked as leave that no request covers.
  const leaveByDate = new Map<string, string>();
  for (const l of input.leaves) for (const d of expand(l.from, l.to)) if (d.startsWith(month) && isWorking(d) && counted.has(d)) leaveByDate.set(d, l.type);
  for (const a of input.attendance) {
    if (a.status === 'leave' && a.date.startsWith(month) && isWorking(a.date) && counted.has(a.date) && !leaveByDate.has(a.date)) leaveByDate.set(a.date, 'other');
  }
  const leaveDays = leaveByDate.size;
  const compDays = [...leaveByDate.values()].filter((t) => t === 'comp').length;
  const leavesTaken = leaveDays - compDays;

  const presentDates = new Set<string>();
  let worked = 0;
  let noCheckout = 0;
  for (const a of input.attendance) {
    if (!a.date.startsWith(month) || !counted.has(a.date)) continue;
    if (a.status !== 'present' && a.status !== 'work_from_home') continue;
    if (isWorking(a.date)) presentDates.add(a.date);
    if (a.checkIn && a.checkOut) {
      const h = (new Date(a.checkOut).getTime() - new Date(a.checkIn).getTime()) / 3_600_000;
      worked += Number.isFinite(h) ? Math.min(24, Math.max(0, h)) : 0;
    } else {
      worked += person.hoursPerDay; // no usable times: count a full day rather than punish a missed tap
      if (a.checkIn && !a.checkOut) noCheckout += 1;
    }
  }
  if (noCheckout > 0) warnings.push(`${noCheckout} day(s) have a check-in and no check-out. They are counted as full days.`);

  const absent = workingCounted.filter((d) => !presentDates.has(d) && !leaveByDate.has(d)).length;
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
    days_present: presentDates.size,
    absent_days: absent,
    leaves_taken: leavesTaken,
    leaves_allowed: person.leaveAllowance,
    leaves_excess: Math.max(0, round2(leavesTaken - person.leaveAllowance)),
    leave_days_comp: compDays,
    hours_target: targetR,
    hours_worked: workedR,
    hours_shortfall: Math.max(0, round2(targetR - workedR)),
    hours_overtime: Math.max(0, round2(workedR - targetR)),
  };
  return { metrics, warnings };
}
