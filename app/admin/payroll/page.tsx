import { DataList } from '@/components/list/DataList';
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
import { PayrollNav } from '@/components/payroll/PayrollNav';
import { FinaliseAllButton } from '@/components/payroll/PayrollForms';
import { Wallet, TrendingDown, UserCheck, Lock } from 'lucide-react';
import ExportButton from '@/components/sophistication/export-button';

export const dynamic = 'force-dynamic';

const STATUS: Record<SheetRow['status'], { label: string; variant: 'default' | 'success' | 'warning' }> = {
  not_set_up: { label: 'Not set up', variant: 'warning' }, draft: { label: 'Draft', variant: 'default' }, final: { label: 'Final', variant: 'success' },
};

export default async function PayrollPage({ searchParams: searchParamsPromise }: { searchParams: Promise<{ month?: string }> }) {
  const searchParams = await searchParamsPromise;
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
          <div className="flex flex-wrap items-center gap-2">
            <Link href={href(shiftMonth(month, -1))} aria-label="Previous month" className="rounded-lg border border-slate-200 p-1.5 hover:border-slate-300"><ChevronLeft className="h-4 w-4" /></Link>
            <span className="min-w-[8.5rem] text-center text-sm font-medium text-slate-900">{monthLabel(month)}</span>
            <Link href={href(shiftMonth(month, 1))} aria-label="Next month" className="rounded-lg border border-slate-200 p-1.5 hover:border-slate-300"><ChevronRight className="h-4 w-4" /></Link>
            <ExportButton data={exportData} filename={`payroll-${month}`} format="csv" disabled={exportData.length === 0} />
            {ended && <FinaliseAllButton month={month} count={toFinalise} />}
          </div>
        }
      />

      {!ended && <p className="tff-note tff-pill-warn">{monthLabel(month)} has not ended. The figures use the days so far and change as attendance comes in. A month can be finalised once it has ended.</p>}

      {issues.length > 0 && (
        <div className="tff-note tff-pill-warn">
          <p className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><span>{issues.length} {issues.length === 1 ? 'person has' : 'people have'} days with no check-out, counted as full days. Fix them before finalising: {issues.map((r, i) => <span key={r.person.id}>{i > 0 && ', '}<Link href={`/admin/payroll/${r.person.id}/attendance?month=${month}`} className="font-medium underline">{r.person.name}</Link></span>)}.</span></p>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Net payable" value={formatCurrencyINR(net)} icon={<Wallet className="h-4 w-4" />} />
        <StatCard label="Deductions" value={formatCurrencyINR(deductions)} icon={<TrendingDown className="h-4 w-4" />} tone="amber" />
        <StatCard label="People set up" value={`${rows.filter((r) => r.status !== 'not_set_up').length} of ${rows.length}`} icon={<UserCheck className="h-4 w-4" />} />
        <StatCard label="Finalised" value={`${rows.filter((r) => r.status === 'final').length} of ${rows.length}`} icon={<Lock className="h-4 w-4" />} />
      </div>

      <DataList id="payroll" label="Payroll" noun={{ one: 'person', many: 'people' }} start={{ density: 'comfortable' }}
        columns={[
          { id: 'person', label: 'Person', kind: 'text', width: 190, fixed: true, grow: true, group: false },
          { id: 'pay', label: 'Monthly pay', kind: 'amount', width: 115, money: true, total: true },
          { id: 'present', label: 'Present', kind: 'amount', width: 85 },
          { id: 'leave', label: 'Leave', kind: 'amount', width: 125 },
          { id: 'short', label: 'Hours short', kind: 'amount', width: 100 },
          { id: 'less', label: 'Deductions', kind: 'amount', width: 110, money: true, total: true },
          { id: 'more', label: 'Additions', kind: 'amount', width: 110, money: true, total: true },
          { id: 'net', label: 'Net pay', kind: 'amount', width: 115, money: true, total: true },
          { id: 'status', label: 'Status', kind: 'text', width: 180 },
        ]}
        rows={rows.map((r) => {
          const m = r.result?.metrics;
          const href = `/admin/payroll/${r.person.id}${r.status === 'not_set_up' ? '/setup' : ''}?month=${month}`;
          return {
            id: r.person.id, href,
            values: { person: r.person.name, pay: r.profile?.monthlyPay ?? null, present: m?.days_present ?? null, leave: m?.leaves_taken ?? null, short: m?.hours_shortfall || null, less: r.result?.deductions || null, more: r.result?.additions || null, net: r.result?.net ?? null, status: STATUS[r.status].label },
            cells: {
              person: <span className="flex items-center"><Link href={href} className="truncate font-medium text-slate-900 hover:text-teal-700">{r.person.name}</Link>{r.warnings.length > 0 && <span title={r.warnings.join(' ')} className="ml-2 inline-flex shrink-0 text-amber-600"><AlertTriangle className="h-3.5 w-3.5" aria-label="Has warnings" /></span>}</span>,
              ...(m && m.leaves_excess > 0 ? { leave: <span>{m.leaves_taken} ({m.leaves_excess} over)</span> } : {}),
              ...(r.result && r.result.deductions > 0 ? { less: <span className="text-red-600">{formatCurrencyINR(r.result.deductions)}</span> } : {}),
              ...(r.result && r.result.additions > 0 ? { more: <span className="text-green-700">{formatCurrencyINR(r.result.additions)}</span> } : {}),
              status: <span><Badge variant={STATUS[r.status].variant}>{STATUS[r.status].label}</Badge>{r.finalisedAt && <span className="ml-2 text-xs text-slate-400">{formatDateIST(r.finalisedAt.slice(0, 10))}</span>}</span>,
            },
          };
        })} />
      <p className="text-xs text-slate-500">Comp-off does not use the leave allowance. Sundays and listed holidays are paid days off and never count as absence. Rules, holidays and leave plans are under their tabs above.</p>
    </div>
  );
}
