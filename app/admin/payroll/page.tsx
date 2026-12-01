import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronLeft, ChevronRight, AlertTriangle } from 'lucide-react';
import { requireRole } from '@/lib/auth/require-role';
import * as repo from '@/lib/repositories/payroll';
import { buildSheet, lastFullMonth, monthLabel, shiftMonth, type SheetRow } from '@/lib/services/payroll-sheet';
import { monthSchema } from '@/lib/validation/payroll';
import { formatCurrencyINR, formatDateIST, todayIST } from '@/lib/utils';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { PayrollNav } from '@/components/payroll/PayrollNav';
import { FinaliseAllButton } from '@/components/payroll/PayrollForms';
import { Wallet, TrendingDown, UserCheck, Lock } from 'lucide-react';
import ExportButton from '@/components/sophistication/export-button';

export const dynamic = 'force-dynamic';

const STATUS: Record<SheetRow['status'], { label: string; variant: 'default' | 'success' | 'warning' }> = {
  not_set_up: { label: 'Not set up', variant: 'warning' }, draft: { label: 'Draft', variant: 'default' }, final: { label: 'Final', variant: 'success' },
};

export default async function PayrollPage({ searchParams }: { searchParams: { month?: string } }) {
  const me = await requireRole('admin');
  // Pay is for the super admin only. Anyone else sees a plain 404.
  if (me.is_prime_admin !== true) notFound();

  const today = todayIST();
  const parsed = monthSchema.safeParse(searchParams.month);
  const month = parsed.success ? parsed.data : lastFullMonth(today);
  const ended = month < today.slice(0, 7);

  const ctx = await repo.loadContext(month, shiftMonth(month, -1));
  const rows = buildSheet({ month, today, ...ctx });

  const live = rows.filter((r) => r.result);
  const net = live.reduce((s, r) => s + (r.result?.net ?? 0), 0);
  const deductions = live.reduce((s, r) => s + (r.result?.deductions ?? 0), 0);
  const toFinalise = rows.filter((r) => r.status === 'draft').length;
  const href = (m: string) => `/admin/payroll?month=${m}`;
  const issues = rows.filter((r) => r.status !== 'final' && r.warnings.some((w) => /check-out/.test(w)));
  // One line per person for the bank or accounts: what to pay for the month.
  const exportData = live.map((r) => ({ person: r.person.name, month, status: STATUS[r.status].label, monthly_pay: r.result?.gross ?? 0, deductions: r.result?.deductions ?? 0, additions: r.result?.additions ?? 0, net_pay: r.result?.net ?? 0 }));

  return (
    <div className="space-y-4">
      <PayrollNav current="month" month={month} back={{ href: '/admin', label: 'Back to dashboard' }} />
      <PageHeader
        title="Payroll"
        subtitle="Pay for each person, worked out from attendance and approved leave by the rules you set."
        actions={
          <div className="flex items-center gap-2">
            <Link href={href(shiftMonth(month, -1))} aria-label="Previous month" className="rounded-lg border border-slate-200 p-1.5 hover:border-slate-300"><ChevronLeft className="h-4 w-4" /></Link>
            <span className="min-w-[8.5rem] text-center text-sm font-medium text-slate-900">{monthLabel(month)}</span>
            <Link href={href(shiftMonth(month, 1))} aria-label="Next month" className="rounded-lg border border-slate-200 p-1.5 hover:border-slate-300"><ChevronRight className="h-4 w-4" /></Link>
            <ExportButton data={exportData} filename={`payroll-${month}`} format="csv" disabled={exportData.length === 0} />
            {ended && <FinaliseAllButton month={month} count={toFinalise} />}
          </div>
        }
      />

      {!ended && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">{monthLabel(month)} has not ended. The figures use the days so far and change as attendance comes in. A month can be finalised once it has ended.</p>}

      {issues.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          <p className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><span>{issues.length} {issues.length === 1 ? 'person has' : 'people have'} days with no check-out, counted as full days. Fix them before finalising: {issues.map((r, i) => <span key={r.person.id}>{i > 0 && ', '}<Link href={`/admin/payroll/${r.person.id}/attendance?month=${month}`} className="font-medium underline">{r.person.name}</Link></span>)}.</span></p>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Net payable" value={formatCurrencyINR(net)} icon={<Wallet className="h-4 w-4" />} />
        <StatCard label="Deductions" value={formatCurrencyINR(deductions)} icon={<TrendingDown className="h-4 w-4" />} tone="amber" />
        <StatCard label="People set up" value={`${rows.filter((r) => r.status !== 'not_set_up').length} of ${rows.length}`} icon={<UserCheck className="h-4 w-4" />} />
        <StatCard label="Finalised" value={`${rows.filter((r) => r.status === 'final').length} of ${rows.length}`} icon={<Lock className="h-4 w-4" />} />
      </div>

      <div className="tff-card overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Person</TableHead>
              <TableHead className="text-right">Monthly pay</TableHead>
              <TableHead className="text-right">Present</TableHead>
              <TableHead className="text-right">Leave</TableHead>
              <TableHead className="text-right">Hours short</TableHead>
              <TableHead className="text-right">Deductions</TableHead>
              <TableHead className="text-right">Additions</TableHead>
              <TableHead className="text-right">Net pay</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => {
              const m = r.result?.metrics;
              return (
                <TableRow key={r.person.id}>
                  <TableCell className="font-medium text-slate-900">
                    <Link href={r.status === 'not_set_up' ? `/admin/payroll/${r.person.id}/setup?month=${month}` : `/admin/payroll/${r.person.id}?month=${month}`} className="hover:text-teal-700">{r.person.name}</Link>
                    {r.warnings.length > 0 && <span title={r.warnings.join(' ')} className="ml-2 inline-flex align-middle text-amber-600"><AlertTriangle className="h-3.5 w-3.5" aria-label="Has warnings" /></span>}
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-slate-500">{r.profile ? formatCurrencyINR(r.profile.monthlyPay) : ''}</TableCell>
                  <TableCell className="text-right tabular-nums">{m ? m.days_present : ''}</TableCell>
                  <TableCell className="text-right tabular-nums">{m ? `${m.leaves_taken}${m.leaves_excess > 0 ? ` (${m.leaves_excess} over)` : ''}` : ''}</TableCell>
                  <TableCell className="text-right tabular-nums">{m && m.hours_shortfall > 0 ? m.hours_shortfall : ''}</TableCell>
                  <TableCell className="text-right tabular-nums text-red-600">{r.result && r.result.deductions > 0 ? formatCurrencyINR(r.result.deductions) : ''}</TableCell>
                  <TableCell className="text-right tabular-nums text-green-700">{r.result && r.result.additions > 0 ? formatCurrencyINR(r.result.additions) : ''}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{r.result ? formatCurrencyINR(r.result.net) : ''}</TableCell>
                  <TableCell>
                    <Badge variant={STATUS[r.status].variant}>{STATUS[r.status].label}</Badge>
                    {r.finalisedAt && <span className="ml-2 text-xs text-slate-400">{formatDateIST(r.finalisedAt.slice(0, 10))}</span>}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-slate-500">Comp-off does not use the leave allowance. Sundays and listed holidays are paid days off and never count as absence. Rules, holidays and leave plans are under their tabs above.</p>
    </div>
  );
}
