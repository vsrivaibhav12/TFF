import { notFound } from 'next/navigation';
import { requireRole } from '@/lib/auth/require-role';
import * as repo from '@/lib/repositories/payroll';
import { PageHeader } from '@/components/ui/page-header';
import { PayrollNav } from '@/components/payroll/PayrollNav';
import { LeavePlans } from '@/components/payroll/LeavePlans';

export const dynamic = 'force-dynamic';

export default async function PayrollLeavePlansPage() {
  const me = await requireRole('admin');
  if (me.is_prime_admin !== true) notFound();
  const [plans, usage] = await Promise.all([repo.loadPlans(), repo.planUsage()]);
  return (
    <div className="space-y-4">
      <PayrollNav current="plans" back={{ href: '/admin/payroll', label: 'Back to payroll' }} />
      <PageHeader title="Leave plans" subtitle="Draft the leave policies you give your people: days each month and whether unused days carry forward." />
      <LeavePlans plans={plans} usage={Object.fromEntries(usage)} />
    </div>
  );
}
