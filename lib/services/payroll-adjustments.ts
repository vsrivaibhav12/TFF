// One-off pay adjustments for a month: a bonus, an advance recovery, a reimbursement. Pure.
// They sit outside the rules. A deduction here is an explicit decision, so it applies even to a person
// whose salary is never cut by rules. Net pay never goes below zero.
import type { PayLine, PayrollResult } from '@/lib/services/payroll-rules';

export interface Adjustment { id: string; label: string; kind: 'addition' | 'deduction'; amount: number; note: string }

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function applyAdjustments(result: PayrollResult, adjustments: Adjustment[]): PayrollResult {
  if (adjustments.length === 0) return result;
  const lines: PayLine[] = [...result.lines];
  let add = 0;
  let ded = 0;
  for (const a of adjustments) {
    const amount = round2(a.amount);
    if (a.kind === 'addition') add += amount; else ded += amount;
    lines.push({ ruleId: `adjustment:${a.id}`, label: a.label, kind: a.kind, amount, detail: a.note.trim() || 'One-off adjustment' });
  }
  return {
    ...result,
    additions: round2(result.additions + add),
    deductions: round2(result.deductions + ded),
    net: Math.max(0, round2(result.net + add - ded)),
    lines,
  };
}
