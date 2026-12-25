import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { requireRole } from '@/lib/auth/require-role';
import * as repo from '@/lib/repositories/payroll';
import { financialYearOf, yearSummary } from '@/lib/services/payroll-year';
import { lastFullMonth, monthLabel } from '@/lib/services/payroll-sheet';
import { formatCurrencyINR, todayIST } from '@/lib/utils';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { DataList } from '@/components/list/DataList';
import { PayrollNav } from '@/components/payroll/PayrollNav';
import { PrintButton } from '@/components/payroll/PrintButton';
import { Wallet, TrendingDown, CalendarOff, Plus } from 'lucide-react';

export const dynamic = 'force-dynamic';

export default async function PayrollYearPage({ params: paramsPromise, searchParams: searchParamsPromise }: { params: Promise<{ userId: string }>; searchParams: Promise<{ fy?: string }> }) {
  const params = await paramsPromise;
  const searchParams = await searchParamsPromise;
  const me = await requireRole('admin');
  if (me.is_prime_admin !== true) notFound();

  const today = todayIST();
  const fy = /^\d{4}$/.test(searchParams.fy ?? '') ? Number(searchParams.fy) : financialYearOf(lastFullMonth(today));
  const people = await repo.listPeople();
  const person = people.find((p) => p.id === params.userId);
  if (!person) notFound();
  const runs = await repo.loadUserRuns(person.id, `${fy}-04`, `${fy + 1}-03`);
  const sum = yearSummary(fy, runs.map((r) => ({ month: r.month, result: r.run.result })));
  const href = (y: number) => `/admin/payroll/${person.id}/year?fy=${y}`;

  return (
    <div className="space-y-4">
      <PayrollNav current="person" back={{ href: `/admin/payroll/${person.id}`, label: 'Back to payslip' }} />
      <PageHeader
        title={`Year summary: ${person.name}`}
        subtitle={`April ${fy} to March ${fy + 1}. Finalised months only.`}
        actions={
          <div className="flex items-center gap-2">
            <Link href={href(fy - 1)} aria-label="Previous year" className="rounded-[10px] border border-[#DCDFE5] bg-white p-1.5 hover:bg-slate-50"><ChevronLeft className="h-4 w-4" /></Link>
            <span className="min-w-[7rem] text-center text-sm font-medium text-slate-900">FY {fy}-{String(fy + 1).slice(2)}</span>
            <Link href={href(fy + 1)} aria-label="Next year" className="rounded-[10px] border border-[#DCDFE5] bg-white p-1.5 hover:bg-slate-50"><ChevronRight className="h-4 w-4" /></Link>
            <PrintButton />
          </div>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Net paid" value={formatCurrencyINR(sum.net)} icon={<Wallet className="h-4 w-4" />} />
        <StatCard label="Deductions" value={formatCurrencyINR(sum.deductions)} icon={<TrendingDown className="h-4 w-4" />} tone="amber" />
        <StatCard label="Additions" value={formatCurrencyINR(sum.additions)} icon={<Plus className="h-4 w-4" />} />
        <StatCard label="Leave taken" value={`${sum.leavesTaken} day(s)`} hint={`${sum.leavesAllowed} allowed in total`} icon={<CalendarOff className="h-4 w-4" />} />
      </div>

      {sum.months.length === 0 ? (
        <p className="tff-card tff-card-pad text-sm text-slate-500">No month has been finalised in this year yet.</p>
      ) : (
        <>
        <div data-no-print>
          <DataList id="payroll-year" label="Year summary" noun={{ one: 'month', many: 'months' }} fileName="year-summary" start={{ density: 'comfortable' }}
            columns={[
              { id: 'month', label: 'Month', kind: 'text', width: 150, fixed: true, grow: true },
              { id: 'gross', label: 'Monthly pay', kind: 'amount', width: 130, money: true, total: true },
              { id: 'deductions', label: 'Deductions', kind: 'amount', width: 120, money: true, total: true },
              { id: 'additions', label: 'Additions', kind: 'amount', width: 120, money: true, total: true },
              { id: 'net', label: 'Net pay', kind: 'amount', width: 130, money: true, total: true },
              { id: 'leave', label: 'Leave taken', kind: 'amount', width: 110, hint: 'days', total: true },
              { id: 'short', label: 'Hours short', kind: 'amount', width: 110, hint: 'hours', total: true },
            ]}
            rows={sum.months.map((m) => ({
              id: m.month, href: `/admin/payroll/${person.id}?month=${m.month}`,
              values: { month: monthLabel(m.month), gross: m.gross, deductions: m.deductions || null, additions: m.additions || null, net: m.net, leave: m.leavesTaken, short: m.hoursShort || null },
              sorts: { month: m.month },
              cells: {
                month: <Link href={`/admin/payroll/${person.id}?month=${m.month}`} className="font-medium text-slate-900 hover:text-teal-700">{monthLabel(m.month)}</Link>,
                ...(m.deductions > 0 && { deductions: <span className="text-red-600">{formatCurrencyINR(m.deductions)}</span> }),
                ...(m.additions > 0 && { additions: <span className="text-green-700">{formatCurrencyINR(m.additions)}</span> }),
              },
            }))} />
        </div>
        {/* On paper: every month in a plain table, whatever is filtered on the screen. */}
        <div className="tff-card hidden overflow-x-auto print:block">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-[#E8EAEE] text-left">
              <th className="px-4 py-3 font-medium text-slate-700">Month</th>
              <th className="px-4 py-3 text-right font-medium text-slate-700">Monthly pay</th>
              <th className="px-4 py-3 text-right font-medium text-slate-700">Deductions</th>
              <th className="px-4 py-3 text-right font-medium text-slate-700">Additions</th>
              <th className="px-4 py-3 text-right font-medium text-slate-700">Net pay</th>
              <th className="px-4 py-3 text-right font-medium text-slate-700">Leave taken</th>
              <th className="px-4 py-3 text-right font-medium text-slate-700">Hours short</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {sum.months.map((m) => (
                <tr key={m.month} className="hover:bg-[#F8FBFB]">
                  <td className="px-4 py-3 font-medium text-slate-900"><Link href={`/admin/payroll/${person.id}?month=${m.month}`} className="hover:text-teal-700">{monthLabel(m.month)}</Link></td>
                  <td className="px-4 py-3 text-right tabular-nums text-slate-500">{formatCurrencyINR(m.gross)}</td>
                  <td className="px-4 py-3 text-right tabular-nums text-red-600">{m.deductions > 0 ? formatCurrencyINR(m.deductions) : ''}</td>
                  <td className="px-4 py-3 text-right tabular-nums text-green-700">{m.additions > 0 ? formatCurrencyINR(m.additions) : ''}</td>
                  <td className="px-4 py-3 text-right font-medium tabular-nums">{formatCurrencyINR(m.net)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{m.leavesTaken}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{m.hoursShort > 0 ? m.hoursShort : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
    </div>
  );
}
