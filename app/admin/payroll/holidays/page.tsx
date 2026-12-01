import { notFound } from 'next/navigation';
import { requireRole } from '@/lib/auth/require-role';
import * as repo from '@/lib/repositories/payroll';
import { PageHeader } from '@/components/ui/page-header';
import { PayrollNav } from '@/components/payroll/PayrollNav';
import { CalendarForm } from '@/components/payroll/PayrollForms';

export const dynamic = 'force-dynamic';

export default async function PayrollHolidaysPage() {
  const me = await requireRole('admin');
  if (me.is_prime_admin !== true) notFound();
  const settings = await repo.loadSettings();
  return (
    <div className="space-y-4">
      <PayrollNav current="holidays" back={{ href: '/admin/payroll', label: 'Back to payroll' }} />
      <PageHeader title="Holidays" subtitle="Sundays, public holidays and the holidays the office gives. All of them are paid days off." />
      <CalendarForm initial={{ weeklyOffs: settings.weeklyOffs, holidays: settings.holidays }} />
    </div>
  );
}
