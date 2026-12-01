import { AlertTriangle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { formatCurrencyINR } from '@/lib/utils';
import type { PayrollResult } from '@/lib/services/payroll-rules';

/** The payslip itself: pay lines and how the month was counted. Used by the super admin's view and by a person reading their own. */
export function PayslipView({ result, warnings, final }: { result: PayrollResult; warnings: string[]; final: boolean }) {
  const m = result.metrics;
  const facts: Array<[string, string]> = [
    ['Working days', String(m.working_days)], ['Days present', String(m.days_present)], ['Absent without leave', String(m.absent_days)],
    ['Leave taken', `${m.leaves_taken} of ${m.leaves_allowed} allowed`], ['Leave beyond allowance', String(m.leaves_excess)], ['Comp-off taken', String(m.leave_days_comp)],
    ['Hours expected', String(m.hours_target)], ['Hours worked', String(m.hours_worked)], ['Hours short', String(m.hours_shortfall)], ['Hours above target', String(m.hours_overtime)],
  ];
  return (
    <>
      {warnings.length > 0 && (
        <div className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          {warnings.map((w) => <p key={w} className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{w}</p>)}
        </div>
      )}

      <section className="rounded-xl border border-zinc-200">
        <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3">
          <h2 className="text-sm font-medium text-zinc-900">Pay</h2>
          <Badge variant={final ? 'success' : 'default'}>{final ? 'Final' : 'Draft'}</Badge>
        </div>
        <dl className="divide-y divide-zinc-100 text-sm">
          <div className="flex justify-between gap-4 px-4 py-2.5"><dt className="text-zinc-700">Monthly pay</dt><dd className="tabular-nums">{formatCurrencyINR(result.gross)}</dd></div>
          {result.lines.map((l, i) => (
            <div key={`${l.ruleId}-${i}`} className={`flex justify-between gap-4 px-4 py-2.5 ${l.skipped ? 'text-zinc-400' : ''}`}>
              <dt><span className={l.skipped ? 'line-through' : 'text-zinc-700'}>{l.label}</span><br /><span className="text-xs text-zinc-500">{l.detail}</span></dt>
              <dd className={`tabular-nums ${l.kind === 'deduction' && !l.skipped ? 'text-red-600' : l.kind === 'addition' ? 'text-green-700' : ''}`}>
                {l.kind === 'leave' ? '' : `${l.kind === 'deduction' ? '-' : '+'}${formatCurrencyINR(l.amount)}`}
              </dd>
            </div>
          ))}
          {result.lines.length === 0 && <div className="px-4 py-2.5 text-zinc-500">Nothing was added or deducted this month.</div>}
          <div className="flex justify-between gap-4 bg-zinc-50 px-4 py-3 font-medium text-zinc-900"><dt>Net pay</dt><dd className="tabular-nums">{formatCurrencyINR(result.net)}</dd></div>
        </dl>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-medium text-zinc-900">How the month was counted</h2>
        <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {facts.map(([k, v]) => <div key={k} className="rounded-lg border border-zinc-200 p-3"><dt className="text-xs text-zinc-500">{k}</dt><dd className="mt-0.5 text-sm font-medium tabular-nums text-zinc-900">{v}</dd></div>)}
        </dl>
        <p className="text-xs text-zinc-500">A day of pay is {formatCurrencyINR(result.rates.day)} and an hour is {formatCurrencyINR(result.rates.hour)}.</p>
      </section>
    </>
  );
}
