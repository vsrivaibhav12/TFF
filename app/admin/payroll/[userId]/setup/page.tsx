import { notFound } from 'next/navigation';
import { requireRole } from '@/lib/auth/require-role';
import * as repo from '@/lib/repositories/payroll';
import { lastFullMonth, type StoredProfile } from '@/lib/services/payroll-sheet';
import { monthSchema } from '@/lib/validation/payroll';
import { todayIST } from '@/lib/utils';
import { PageHeader } from '@/components/ui/page-header';
import { PayrollNav } from '@/components/payroll/PayrollNav';
import { ProfileForm } from '@/components/payroll/PayrollForms';

export const dynamic = 'force-dynamic';

export default async function PayrollSetupPage({ params: paramsPromise, searchParams: searchParamsPromise }: { params: Promise<{ userId: string }>; searchParams: Promise<{ month?: string }> }) {
  const params = await paramsPromise;
  const searchParams = await searchParamsPromise;
  const me = await requireRole('admin');
  if (me.is_prime_admin !== true) notFound();
  const parsed = monthSchema.safeParse(searchParams.month);
  const month = parsed.success ? parsed.data : lastFullMonth(todayIST());

  const [people, profile, settings, plans] = await Promise.all([repo.listPeople(), repo.loadProfile(params.userId), repo.loadSettings(), repo.loadPlans()]);
  const person = people.find((p) => p.id === params.userId);
  if (!person) notFound();
  const initial: StoredProfile = profile ?? {
    userId: person.id, monthlyPay: 0, dayBasis: 'working', hoursPerDay: 8, monthlyHoursTarget: null, monthlyLeaveAllowance: 0, leavePlanId: null, deductionsApply: true, useDefaultRules: true, rules: [],
  };
  return (
    <div className="space-y-4">
      <PayrollNav current="person" month={month} back={{ href: `/admin/payroll/${person.id}?month=${month}`, label: 'Back to payslip' }} />
      <PageHeader title={`Pay setup: ${person.name}`} subtitle="Pay, leave allowance, hours expected and the rules that apply to this person." />
      <ProfileForm initial={initial} defaultRules={settings.defaultRules} plans={plans} />
    </div>
  );
}
