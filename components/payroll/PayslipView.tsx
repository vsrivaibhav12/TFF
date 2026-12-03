import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { formatCurrencyINR } from '@/lib/utils';
import type { PayrollResult } from '@/lib/services/payroll-rules';
import { amountInWords } from '@/lib/services/amount-words';

/** The payslip itself: pay lines and how the month was counted. Used by the super admin's view and by a person reading their own. */
export interface PayslipEmployee { name: string; email?: string | null; designation?: string | null }

export const FIRM = { name: 'The Fiscal Fulcrum', tagline: 'Chartered Accountants and Company Secretaries', place: 'Coimbatore, Tamil Nadu' };

const fmtDays = (n: number) => String(Math.round(n * 100) / 100);

/** The formal payslip, laid out to print on one A4 page. */
function PayslipDocument({ result, final, employee, monthLabel, finalisedOn }: { result: PayrollResult; final: boolean; employee: PayslipEmployee; monthLabel: string; finalisedOn?: string | null }) {
  const m = result.metrics;
  const earnings = [{ label: 'Monthly pay', amount: result.gross }, ...result.lines.filter((l) => l.kind === 'addition').map((l) => ({ label: l.label, amount: l.amount }))];
  const deductions = result.lines.filter((l) => l.kind === 'deduction' && !l.skipped).map((l) => ({ label: l.label, amount: l.amount }));
  const totalEarn = result.gross + result.additions;
  const rows = Math.max(earnings.length, deductions.length);
  const payable = (m.working_days ?? 0) + (m.holidays ?? 0);
  const info: Array<[string, string]> = [
    ['Days payable', fmtDays(payable)], ['Working days', fmtDays(m.working_days)], ['Paid holidays', fmtDays(m.holidays ?? 0)], ['Days present', fmtDays(m.days_present)],
    ['Leave taken', `${fmtDays(m.leaves_taken)} of ${fmtDays(m.leaves_allowed)} allowed`], ['Absent without leave', fmtDays(m.absent_days)], ['Hours worked', fmtDays(m.hours_worked)], ['Hours expected', fmtDays(m.hours_target)],
  ];
  const notes = result.lines.filter((l) => l.kind === 'leave');
  return (
    <section className="payslip-doc mx-auto w-full max-w-3xl border border-slate-300 bg-white text-sm text-slate-900">
      <div className="flex items-start justify-between gap-4 border-b border-slate-300 px-6 py-5">
        <div>
          <p className="text-xl font-semibold tracking-tight">{FIRM.name}</p>
          <p className="text-xs text-slate-600">{FIRM.tagline}</p>
          <p className="text-xs text-slate-600">{FIRM.place}</p>
        </div>
        <div className="text-right">
          <p className="text-base font-semibold uppercase tracking-wide">Payslip</p>
          <p className="text-xs text-slate-600">For the month of {monthLabel}</p>
          <p className="mt-1 text-xs text-slate-600">{final ? `Finalised${finalisedOn ? ` on ${finalisedOn}` : ''}` : 'Draft: not final'}</p>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-1 border-b border-slate-300 px-6 py-4">
        <div className="flex gap-2"><dt className="w-28 shrink-0 text-slate-500">Employee</dt><dd className="font-medium">{employee.name}</dd></div>
        <div className="flex gap-2"><dt className="w-28 shrink-0 text-slate-500">Pay period</dt><dd className="font-medium">{monthLabel}</dd></div>
        <div className="flex gap-2"><dt className="w-28 shrink-0 text-slate-500">Designation</dt><dd>{employee.designation ?? '-'}</dd></div>
        <div className="flex gap-2"><dt className="w-28 shrink-0 text-slate-500">Day rate</dt><dd className="tabular-nums">{formatCurrencyINR(result.rates.day)} ({formatCurrencyINR(result.gross)} over {fmtDays(payable)} days)</dd></div>
        {employee.email && <div className="flex gap-2"><dt className="w-28 shrink-0 text-slate-500">Email</dt><dd>{employee.email}</dd></div>}
      </dl>

      <dl className="grid grid-cols-2 gap-px border-b border-slate-300 bg-slate-200 sm:grid-cols-4">
        {info.map(([k, v]) => <div key={k} className="bg-white px-4 py-2"><dt className="text-[11px] text-slate-500">{k}</dt><dd className="font-medium tabular-nums">{v}</dd></div>)}
      </dl>

      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b border-slate-300 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-600">
            <th className="px-6 py-2 font-medium">Earnings</th><th className="px-2 py-2 text-right font-medium">Amount</th>
            <th className="border-l border-slate-300 px-6 py-2 font-medium">Deductions</th><th className="px-6 py-2 text-right font-medium">Amount</th>
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: rows }, (_, i) => (
            <tr key={i} className="align-top">
              <td className="px-6 py-1.5">{earnings[i]?.label ?? ''}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">{earnings[i] ? formatCurrencyINR(earnings[i].amount) : ''}</td>
              <td className="border-l border-slate-300 px-6 py-1.5">{deductions[i]?.label ?? ''}</td>
              <td className="px-6 py-1.5 text-right tabular-nums">{deductions[i] ? formatCurrencyINR(deductions[i].amount) : ''}</td>
            </tr>
          ))}
          {deductions.length === 0 && <tr><td /><td /><td className="border-l border-slate-300 px-6 pb-1.5 text-slate-500">No deductions</td><td /></tr>}
        </tbody>
        <tfoot>
          <tr className="border-t border-slate-300 font-semibold">
            <td className="px-6 py-2">Total earnings</td><td className="px-2 py-2 text-right tabular-nums">{formatCurrencyINR(totalEarn)}</td>
            <td className="border-l border-slate-300 px-6 py-2">Total deductions</td><td className="px-6 py-2 text-right tabular-nums">{formatCurrencyINR(result.deductions)}</td>
          </tr>
        </tfoot>
      </table>

      <div className="flex items-center justify-between gap-4 border-t border-slate-300 bg-slate-50 px-6 py-4">
        <div>
          <p className="text-xs uppercase tracking-wide text-slate-600">Net pay</p>
          <p className="text-xs text-slate-600">{amountInWords(result.net)}</p>
        </div>
        <p className="text-2xl font-semibold tabular-nums">{formatCurrencyINR(result.net)}</p>
      </div>

      {notes.length > 0 && (
        <div className="border-t border-slate-300 px-6 py-3 text-xs text-slate-600">
          {notes.map((l, i) => <p key={`${l.ruleId}-${i}`}>{l.label}: {l.detail}</p>)}
        </div>
      )}

      <div className="flex items-end justify-between gap-4 border-t border-slate-300 px-6 py-4 text-xs text-slate-500">
        <p>This is a computer-generated payslip and needs no signature.</p>
        <p className="border-t border-slate-400 pt-1 text-slate-600">Authorised signatory</p>
      </div>
    </section>
  );
}

/** The payslip itself, and below it how the month was counted. Used by the super admin's view and by a person reading their own. */
export function PayslipView({ result, warnings, final, fixHref, employee, monthLabel, finalisedOn }: { result: PayrollResult; warnings: string[]; final: boolean; /** Where a super admin can correct attendance. Omitted for a person reading their own payslip. */ fixHref?: string; employee: PayslipEmployee; monthLabel: string; finalisedOn?: string | null }) {
  const m = result.metrics;
  const facts: Array<[string, string]> = [
    ['Working days', String(m.working_days)], ['Days present', String(m.days_present)], ['Absent without leave', String(m.absent_days)],
    ['Leave taken', `${m.leaves_taken} of ${m.leaves_allowed} allowed`], ['Leave beyond allowance', String(m.leaves_excess)], ['Comp-off taken', String(m.leave_days_comp)], ['Leave carried in', String(m.leaves_carried_in ?? 0)], ['Paid holidays', String(m.holidays ?? 0)],
    ['Hours expected', String(m.hours_target)], ['Hours worked', String(m.hours_worked)], ['Hours short', String(m.hours_shortfall)], ['Hours above target', String(m.hours_overtime)],
  ];
  return (
    <>
      <PayslipDocument result={result} final={final} employee={employee} monthLabel={monthLabel} finalisedOn={finalisedOn} />

      <div data-no-print className="space-y-6">
      {warnings.length > 0 && (
        <div className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          {warnings.map((w) => <p key={w} className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><span>{w}{fixHref && /check-out|attendance/i.test(w) && <> <Link href={fixHref} className="font-medium underline">Fix attendance</Link></>}</span></p>)}
        </div>
      )}

      <section className="tff-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <h2 className="tff-section-title">Pay in detail</h2>
          <Badge variant={final ? 'success' : 'default'}>{final ? 'Final' : 'Draft'}</Badge>
        </div>
        <dl className="divide-y divide-slate-100 text-sm">
          <div className="flex justify-between gap-4 px-4 py-2.5"><dt className="text-slate-700">Monthly pay</dt><dd className="tabular-nums">{formatCurrencyINR(result.gross)}</dd></div>
          {result.lines.map((l, i) => (
            <div key={`${l.ruleId}-${i}`} className={`flex justify-between gap-4 px-4 py-2.5 ${l.skipped ? 'text-slate-400' : ''}`}>
              <dt><span className={l.skipped ? 'line-through' : 'text-slate-700'}>{l.label}</span><br /><span className="text-xs text-slate-500">{l.detail}</span></dt>
              <dd className={`tabular-nums ${l.kind === 'deduction' && !l.skipped ? 'text-red-600' : l.kind === 'addition' ? 'text-green-700' : ''}`}>
                {l.kind === 'leave' ? '' : `${l.kind === 'deduction' ? '-' : '+'}${formatCurrencyINR(l.amount)}`}
              </dd>
            </div>
          ))}
          {result.lines.length === 0 && <div className="px-4 py-2.5 text-slate-500">Nothing was added or deducted this month.</div>}
          <div className="flex justify-between gap-4 bg-slate-50 px-4 py-3 font-medium text-slate-900"><dt>Net pay</dt><dd className="tabular-nums">{formatCurrencyINR(result.net)}</dd></div>
        </dl>
      </section>

      <section className="space-y-2">
        <h2 className="tff-section-title">How the month was counted</h2>
        <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
          {facts.map(([k, v]) => <div key={k} className="rounded-lg border border-slate-200 p-3"><dt className="text-xs text-slate-500">{k}</dt><dd className="mt-0.5 text-sm font-medium tabular-nums text-slate-900">{v}</dd></div>)}
        </dl>
        <p className="text-xs text-slate-500">A day of pay is {formatCurrencyINR(result.rates.day)} (monthly pay over working days plus paid holidays) and an hour is {formatCurrencyINR(result.rates.hour)}.</p>
      </section>
      </div>
    </>
  );
}
