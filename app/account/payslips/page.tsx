import Link from 'next/link';
import { requireRole } from '@/lib/auth/require-role';
import * as repo from '@/lib/repositories/payroll';
import { monthLabel } from '@/lib/services/payroll-sheet';
import { formatCurrencyINR, formatDateIST } from '@/lib/utils';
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
        <ul className="divide-y divide-slate-100 tff-card">
          {runs.map((r) => (
            <li key={r.month}>
              <Link href={`/account/payslips/${r.month}`} className="flex items-center justify-between gap-4 px-4 py-3 text-sm hover:bg-slate-50">
                <span><span className="font-medium text-slate-900">{monthLabel(r.month)}</span><span className="ml-2 text-xs text-slate-400">Finalised {formatDateIST(r.finalisedAt.slice(0, 10))}</span></span>
                <span className="tabular-nums text-slate-900">{formatCurrencyINR(r.net)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
