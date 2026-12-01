// Leave plans: a named policy the firm drafts and gives to people. Pure.
// A plan sets the days of leave a person gets each month and whether unused days carry into the next month.
import type { RunSnapshot } from '@/lib/services/payroll-sheet';

export interface LeavePlan {
  id: string;
  name: string;
  /** Days of leave a person gets each month. */
  monthlyAllowance: number;
  /** Whether unused days carry into the next month (never across the start of a new leave year). */
  carryForward: boolean;
  /** The most days that can be carried in at once. Null means no limit. */
  carryCap: number | null;
  /** 1 to 12. The month in which the leave year starts and carried leave resets to nothing. */
  yearStartMonth: number;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Days carried into `month`: what was left unused in the month before, up to the cap. Counted from the finalised payslip of
 * the previous month, so a month that is not finalised yet carries nothing and says so.
 */
export function carryIn(plan: LeavePlan | null, month: string, prev: RunSnapshot | null): { days: number; warning?: string } {
  if (!plan || !plan.carryForward) return { days: 0 };
  const monthNo = Number(month.slice(5, 7));
  if (monthNo === plan.yearStartMonth) return { days: 0 };
  if (!prev) return { days: 0, warning: 'Leave carried forward is counted from the finalised payslip of the month before, which is not finalised yet. Nothing is carried in for now.' };
  const m = prev.result.metrics;
  const unused = Math.max(0, round2((m.leaves_allowed ?? 0) - (m.leaves_taken ?? 0)));
  const days = plan.carryCap === null ? unused : Math.min(plan.carryCap, unused);
  return { days: round2(days) };
}
