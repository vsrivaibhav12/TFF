import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

export type PayrollSection = 'month' | 'settings' | 'person';

/** Payroll section switcher. Every page below the month sheet gets a back link to it. */
export function PayrollNav({ current, month, backLabel }: { current: PayrollSection; month?: string; backLabel?: string }) {
  const sheet = month ? `/admin/payroll?month=${month}` : '/admin/payroll';
  return (
    <div className="space-y-3">
      {current !== 'month' && (
        <Link href={sheet} className="inline-flex items-center gap-1.5 text-sm text-zinc-500 hover:text-teal-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> {backLabel ?? 'Back to payroll'}
        </Link>
      )}
      <nav className="flex flex-wrap items-center gap-1 border-b border-zinc-200" aria-label="Payroll areas">
        {[{ id: 'month', label: 'Month sheet', href: sheet }, { id: 'settings', label: 'Rules and calendar', href: '/admin/payroll/settings' }].map((t) => (
          <Link key={t.id} href={t.href} aria-current={current === t.id ? 'page' : undefined}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${current === t.id ? 'border-teal-600 text-teal-700' : 'border-transparent text-zinc-500 hover:text-zinc-900'}`}>{t.label}</Link>
        ))}
      </nav>
    </div>
  );
}
