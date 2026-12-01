import { notFound } from 'next/navigation';
import { requireRole } from '@/lib/auth/require-role';
import * as repo from '@/lib/repositories/payroll';
import { PageHeader } from '@/components/ui/page-header';
import { PayrollNav } from '@/components/payroll/PayrollNav';
import { RulesForm } from '@/components/payroll/PayrollForms';

export const dynamic = 'force-dynamic';

export default async function PayrollRulesPage() {
  const me = await requireRole('admin');
  if (me.is_prime_admin !== true) notFound();
  const settings = await repo.loadSettings();
  return (
    <div className="space-y-4">
      <PayrollNav current="rules" back={{ href: '/admin/payroll', label: 'Back to payroll' }} />
      <PageHeader title="Pay rules" subtitle="The rules that decide pay, written by you. Each person follows these or has rules of their own. Rules run from the top, so put a rule that turns shortfall into leave above the rule that deducts for leave." />
      <RulesForm initial={settings.defaultRules} />
    </div>
  );
}
