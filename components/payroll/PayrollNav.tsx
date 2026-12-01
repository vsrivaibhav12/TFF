import Link from 'next/link';
import BackButton from '@/components/sophistication/back-button';

export type PayrollSection = 'month' | 'rules' | 'holidays' | 'plans' | 'person';

/**
 * Top of every payroll page: a back button to the screen the person came from, and the section tabs.
 * Every page passes its own `back` so the way out is always one step up, never a guess.
 */
export function PayrollNav({ current, month, back }: { current: PayrollSection; month?: string; back: { href: string; label: string } }) {
  const sheet = month ? `/admin/payroll?month=${month}` : '/admin/payroll';
  const tabs: Array<{ id: PayrollSection; label: string; href: string }> = [
    { id: 'month', label: 'Month sheet', href: sheet },
    { id: 'rules', label: 'Rules', href: '/admin/payroll/rules' },
    { id: 'holidays', label: 'Holidays', href: '/admin/payroll/holidays' },
    { id: 'plans', label: 'Leave plans', href: '/admin/payroll/leave-plans' },
  ];
  return (
    <div className="space-y-3">
      <BackButton href={back.href} label={back.label} />
      <nav className="-mt-2 flex flex-wrap items-center gap-1 border-b border-slate-200" aria-label="Payroll areas">
        {tabs.map((t) => (
          <Link key={t.id} href={t.href} aria-current={current === t.id ? 'page' : undefined}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${current === t.id ? 'border-teal-600 text-teal-700' : 'border-transparent text-slate-500 hover:text-slate-900'}`}>{t.label}</Link>
        ))}
      </nav>
    </div>
  );
}
