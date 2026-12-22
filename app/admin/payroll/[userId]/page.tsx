import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { requireRole } from '@/lib/auth/require-role';
import * as repo from '@/lib/repositories/payroll';
import { computeFromContext, lastFullMonth, monthLabel, shiftMonth } from '@/lib/services/payroll-sheet';
import { describeRule } from '@/lib/services/payroll-rules';
import { monthSchema } from '@/lib/validation/payroll';
import { formatDateIST, todayIST } from '@/lib/utils';
import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { PayrollNav } from '@/components/payroll/PayrollNav';
import { FinaliseButton } from '@/components/payroll/PayrollForms';
import { PrintButton } from '@/components/payroll/PrintButton';
import { PayslipView } from '@/components/payroll/PayslipView';
import { AdjustmentsPanel } from '@/components/payroll/AdjustmentsPanel';

export const dynamic = 'force-dynamic';

export default async function PayslipPage({ params: paramsPromise, searchParams: searchParamsPromise }: { params: Promise<{ userId: string }>; searchParams: Promise<{ month?: string }> }) {
  const params = await paramsPromise;
  const searchParams = await searchParamsPromise;
  const me = await requireRole('admin');
  if (me.is_prime_admin !== true) notFound();

  const today = todayIST();
  const parsed = monthSchema.safeParse(searchParams.month);
  const month = parsed.success ? parsed.data : lastFullMonth(today);
  const ended = month < today.slice(0, 7);

  const [people, profile, run, ctx] = await Promise.all([repo.listPeople(), repo.loadProfile(params.userId), repo.loadRun(params.userId, month), repo.loadContext(month, shiftMonth(month, -1))]);
  const person = people.find((p) => p.id === params.userId);
  if (!person) notFound();
  if (!profile && !run) redirect(`/admin/payroll/${person.id}/setup?month=${month}`);

  const adjustments = ctx.adjustments.get(person.id) ?? [];
  const live = profile ? computeFromContext(ctx, month, today, person.id) : null;
  const result = run ? run.result : live!.result;
  const warnings = run ? run.warnings : live!.warnings;
  const rules = live?.rules ?? [];
  const href = (mo: string) => `/admin/payroll/${person.id}?month=${mo}`;

  return (
    <div className="space-y-4">
      <div data-no-print><PayrollNav current="person" month={month} back={{ href: `/admin/payroll?month=${month}`, label: 'Back to payroll' }} /></div>
      <div data-no-print><PageHeader
        title={person.name}
        subtitle={`Payslip for ${monthLabel(month)}. ${run ? `Finalised on ${formatDateIST(run.finalisedAt.slice(0, 10))}.` : 'Draft: it changes as attendance and leave change.'}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link href={href(shiftMonth(month, -1))} aria-label="Previous month" className="rounded-[10px] border border-[#DCDFE5] bg-white p-1.5 hover:bg-slate-50"><ChevronLeft className="h-4 w-4" /></Link>
            <Link href={href(shiftMonth(month, 1))} aria-label="Next month" className="rounded-[10px] border border-[#DCDFE5] bg-white p-1.5 hover:bg-slate-50"><ChevronRight className="h-4 w-4" /></Link>
            <PrintButton label="Print" />
            <Button variant="outline" size="sm" asChild><Link href={`/admin/payroll/${person.id}/year`}>Year summary</Link></Button>
            <Button variant="outline" size="sm" asChild><Link href={`/admin/payroll/${person.id}/attendance?month=${month}`}>Fix attendance</Link></Button>
            <Button variant="outline" size="sm" asChild><Link href={`/admin/payroll/${person.id}/setup?month=${month}`}>Edit pay setup</Link></Button>
            {profile && <FinaliseButton userId={person.id} month={month} final={!!run} canFinalise={ended} />}
          </div>
        }
      /></div>

      <PayslipView result={result} warnings={warnings} final={!!run} employee={{ name: person.name, designation: person.role === 'admin' ? 'Admin' : 'Team member' }} monthLabel={monthLabel(month)} finalisedOn={run ? formatDateIST(run.finalisedAt.slice(0, 10)) : null} fixHref={`/admin/payroll/${person.id}/attendance?month=${month}`} />

      {profile && <div data-no-print><AdjustmentsPanel userId={person.id} month={month} items={adjustments} locked={!!run} /></div>}

      {!run && rules.length > 0 && (
        <section data-no-print className="space-y-2">
          <h2 className="text-sm font-medium text-slate-900">Rules in effect {profile?.useDefaultRules ? '(firm default)' : '(this person)'}</h2>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600">
            {rules.map((r) => <li key={r.id} className={r.enabled ? '' : 'text-slate-400 line-through'}><span className="font-medium text-slate-800">{r.label}.</span> {describeRule(r)}</li>)}
          </ol>
        </section>
      )}
    </div>
  );
}
