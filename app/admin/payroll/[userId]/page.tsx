import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { requireRole } from '@/lib/auth/require-role';
import * as repo from '@/lib/repositories/payroll';
import { computeForPerson, lastFullMonth, monthLabel, shiftMonth } from '@/lib/services/payroll-sheet';
import { describeRule } from '@/lib/services/payroll-rules';
import { monthSchema } from '@/lib/validation/payroll';
import { formatDateIST, todayIST } from '@/lib/utils';
import { PageHeader } from '@/components/ui/page-header';
import { PayrollNav } from '@/components/payroll/PayrollNav';
import { FinaliseButton } from '@/components/payroll/PayrollForms';
import { PayslipView } from '@/components/payroll/PayslipView';
import { AdjustmentsPanel } from '@/components/payroll/AdjustmentsPanel';

export const dynamic = 'force-dynamic';

export default async function PayslipPage({ params, searchParams }: { params: { userId: string }; searchParams: { month?: string } }) {
  const me = await requireRole('admin');
  if (me.is_prime_admin !== true) notFound();

  const today = todayIST();
  const parsed = monthSchema.safeParse(searchParams.month);
  const month = parsed.success ? parsed.data : lastFullMonth(today);
  const ended = month < today.slice(0, 7);

  const [people, profile, settings, run, data, allAdjustments] = await Promise.all([repo.listPeople(), repo.loadProfile(params.userId), repo.loadSettings(), repo.loadRun(params.userId, month), repo.loadMonthData(month), repo.loadAdjustments(month)]);
  const person = people.find((p) => p.id === params.userId);
  if (!person) notFound();
  if (!profile && !run) redirect(`/admin/payroll/${person.id}/setup?month=${month}`);

  const adjustments = allAdjustments.get(person.id) ?? [];
  const live = profile ? computeForPerson({ month, today, settings, profile, attendance: data.attendance.get(person.id) ?? [], leaves: data.leaves.get(person.id) ?? [], adjustments }) : null;
  const result = run ? run.result : live!.result;
  const warnings = run ? run.warnings : live!.warnings;
  const rules = live?.rules ?? [];
  const href = (mo: string) => `/admin/payroll/${person.id}?month=${mo}`;

  return (
    <div className="max-w-4xl space-y-6">
      <PayrollNav current="person" month={month} />
      <PageHeader
        title={person.name}
        subtitle={`Payslip for ${monthLabel(month)}. ${run ? `Finalised on ${formatDateIST(run.finalisedAt.slice(0, 10))}.` : 'Draft: it changes as attendance and leave change.'}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link href={href(shiftMonth(month, -1))} aria-label="Previous month" className="rounded-lg border border-zinc-200 p-1.5 hover:border-zinc-300"><ChevronLeft className="h-4 w-4" /></Link>
            <Link href={href(shiftMonth(month, 1))} aria-label="Next month" className="rounded-lg border border-zinc-200 p-1.5 hover:border-zinc-300"><ChevronRight className="h-4 w-4" /></Link>
            <Link href={`/admin/payroll/${person.id}/setup?month=${month}`} className="h-9 rounded-lg border border-zinc-200 px-3 text-sm leading-9 hover:border-zinc-300">Edit pay setup</Link>
            {profile && <FinaliseButton userId={person.id} month={month} final={!!run} canFinalise={ended} />}
          </div>
        }
      />

      <PayslipView result={result} warnings={warnings} final={!!run} />

      {profile && <AdjustmentsPanel userId={person.id} month={month} items={adjustments} locked={!!run} />}

      {!run && rules.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium text-zinc-900">Rules in effect {profile?.useDefaultRules ? '(firm default)' : '(this person)'}</h2>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-zinc-600">
            {rules.map((r) => <li key={r.id} className={r.enabled ? '' : 'text-zinc-400 line-through'}><span className="font-medium text-zinc-800">{r.label}.</span> {describeRule(r)}</li>)}
          </ol>
        </section>
      )}
    </div>
  );
}
