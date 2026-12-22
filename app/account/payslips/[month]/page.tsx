import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronLeft } from 'lucide-react';
import { requireRole } from '@/lib/auth/require-role';
import * as repo from '@/lib/repositories/payroll';
import { monthLabel } from '@/lib/services/payroll-sheet';
import { monthSchema } from '@/lib/validation/payroll';
import { formatDateIST } from '@/lib/utils';
import { PageHeader } from '@/components/ui/page-header';
import { PayslipView } from '@/components/payroll/PayslipView';
import { PrintButton } from '@/components/payroll/PrintButton';

export const dynamic = 'force-dynamic';

// A person's own finalised payslip. The query is for the signed-in person only, and row level security allows nothing else.
export default async function MyPayslipPage({ params: paramsPromise }: { params: Promise<{ month: string }> }) {
  const params = await paramsPromise;
  const me = await requireRole(['admin', 'team']);
  const parsed = monthSchema.safeParse(params.month);
  if (!parsed.success) notFound();
  const run = await repo.loadOwnRun(me.id, parsed.data);
  if (!run) notFound();
  return (
    <div className="max-w-4xl space-y-6">
      <Link data-no-print href="/account/payslips" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ChevronLeft className="h-4 w-4" aria-hidden="true" />Back to my payslips</Link>
      <div data-no-print><PageHeader title={`Payslip for ${monthLabel(parsed.data)}`} subtitle={`Finalised on ${formatDateIST(run.finalisedAt.slice(0, 10))}.`} actions={<PrintButton />} /></div>
      <PayslipView result={run.result} warnings={run.warnings} final employee={{ name: me.full_name || me.email || 'Employee', email: me.email, designation: me.role === 'admin' ? 'Admin' : 'Team member' }} monthLabel={monthLabel(parsed.data)} finalisedOn={formatDateIST(run.finalisedAt.slice(0, 10))} />
    </div>
  );
}
