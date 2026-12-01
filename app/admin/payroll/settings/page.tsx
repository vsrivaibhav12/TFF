import { notFound } from 'next/navigation';
import { requireRole } from '@/lib/auth/require-role';
import * as repo from '@/lib/repositories/payroll';
import { PageHeader } from '@/components/ui/page-header';
import { PayrollNav } from '@/components/payroll/PayrollNav';
import { SettingsForm } from '@/components/payroll/PayrollForms';

export const dynamic = 'force-dynamic';

export default async function PayrollSettingsPage() {
  const me = await requireRole('admin');
  if (me.is_prime_admin !== true) notFound();
  const settings = await repo.loadSettings();
  return (
    <div className="max-w-4xl space-y-6">
      <PayrollNav current="settings" />
      <PageHeader title="Rules and calendar" subtitle="The working calendar and the rules that decide pay. Each person can follow these or have rules of their own." />
      <SettingsForm initial={settings} />
    </div>
  );
}
