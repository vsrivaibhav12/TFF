// A person's finalised months across an Indian financial year (April to March). Pure.
import type { PayrollResult } from '@/lib/services/payroll-rules';

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** The year a financial year starts in: 2026-03 belongs to FY 2025, 2026-04 to FY 2026. */
export function financialYearOf(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return m >= 4 ? y : y - 1;
}

export interface YearMonth { month: string; gross: number; deductions: number; additions: number; net: number; leavesTaken: number; leavesAllowed: number; hoursShort: number }
export interface YearSummary { months: YearMonth[]; gross: number; deductions: number; additions: number; net: number; leavesTaken: number; leavesAllowed: number }

/** Totals for the months of one financial year, oldest first. Months outside the year are ignored. */
export function yearSummary(fy: number, runs: Array<{ month: string; result: PayrollResult }>): YearSummary {
  const months = runs
    .filter((r) => financialYearOf(r.month) === fy)
    .sort((a, b) => a.month.localeCompare(b.month))
    .map<YearMonth>((r) => ({
      month: r.month, gross: r.result.gross, deductions: r.result.deductions, additions: r.result.additions, net: r.result.net,
      leavesTaken: r.result.metrics.leaves_taken ?? 0,
      // What the month itself granted, without days carried in from earlier months (those were already counted).
      leavesAllowed: round2((r.result.metrics.leaves_allowed ?? 0) - (r.result.metrics.leaves_carried_in ?? 0)),
      hoursShort: r.result.metrics.hours_shortfall ?? 0,
    }));
  const sum = (k: keyof YearMonth) => round2(months.reduce((n, m) => n + (m[k] as number), 0));
  return { months, gross: sum('gross'), deductions: sum('deductions'), additions: sum('additions'), net: sum('net'), leavesTaken: sum('leavesTaken'), leavesAllowed: sum('leavesAllowed') };
}
