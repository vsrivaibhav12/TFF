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

export default async function PayrollSetupPage({ params, searchParams }: { params: { userId: string }; searchParams: { month?: string } }) {
  const me = await requireRole('admin');
  if (me.is_prime_admin !== true) notFound();
  const parsed = monthSchema.safeParse(searchParams.month);
  const month = parsed.success ? parsed.data : lastFullMonth(todayIST());

  const [people, profile, settings] = await Promise.all([repo.listPeople(), repo.loadProfile(params.userId), repo.loadSettings()]);
  const person = people.find((p) => p.id === params.userId);
  if (!person) notFound();
  const initial: StoredProfile = profile ?? {
    userId: person.id, monthlyPay: 0, dayBasis: 'calendar', hoursPerDay: 8, monthlyHoursTarget: null, monthlyLeaveAllowance: 0, deductionsApply: true, useDefaultRules: true, rules: [],
  };
  return (
    <div className="max-w-4xl space-y-6">
      <PayrollNav current="person" month={month} />
      <PageHeader title={`Pay setup: ${person.name}`} subtitle="Pay, leave allowance, hours expected and the rules that apply to this person." />
      <ProfileForm initial={initial} defaultRules={settings.defaultRules} />
    </div>
  );
}
