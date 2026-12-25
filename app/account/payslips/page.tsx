import Link from 'next/link';
import { requireRole } from '@/lib/auth/require-role';
import * as repo from '@/lib/repositories/payroll';
import { monthLabel } from '@/lib/services/payroll-sheet';
import { DataList } from '@/components/list/DataList';
import { PageHeader } from '@/components/ui/page-header';

export const dynamic = 'force-dynamic';

// Each person sees only their own finalised payslips. The database enforces it: a person can read only their own rows.
export default async function MyPayslipsPage() {
  const me = await requireRole(['admin', 'team']);
  const runs = await repo.loadOwnRuns(me.id);
  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title="My payslips" subtitle="Your pay for each month, once it has been finalised." />
      {runs.length === 0 ? (
        <p className="tff-card p-6 text-sm text-slate-500">No payslip has been finalised for you yet.</p>
      ) : (
        <DataList id="my-payslips" label="My payslips" noun={{ one: 'payslip', many: 'payslips' }} start={{ density: 'comfortable' }}
          columns={[
            { id: 'month', label: 'Month', kind: 'text', width: 200, fixed: true, grow: true, group: false },
            { id: 'finalised', label: 'Finalised', kind: 'date', width: 130 },
            { id: 'net', label: 'Net pay', kind: 'amount', width: 150, money: true, total: true },
          ]}
          rows={runs.map((r) => ({
            id: r.month, href: `/account/payslips/${r.month}`, values: { month: monthLabel(r.month), finalised: r.finalisedAt.slice(0, 10), net: r.net }, sorts: { month: r.month },
            cells: { month: <Link href={`/account/payslips/${r.month}`} className="font-medium text-slate-900 hover:text-teal-700">{monthLabel(r.month)}</Link> },
          }))} />
      )}
    </div>
  );
}
