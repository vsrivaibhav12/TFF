import Link from 'next/link';
import BackButton from '@/components/sophistication/back-button';

export type BillingSection = 'overview' | 'analytics' | 'cashflow' | 'unbilled';

const SECTIONS: Array<{ id: BillingSection; label: string; path: string; superOnly: boolean }> = [
  { id: 'overview', label: 'Outstanding', path: '', superOnly: false },
  { id: 'analytics', label: 'Analytics', path: '/analytics', superOnly: true },
  { id: 'cashflow', label: 'Cash flow', path: '/cashflow', superOnly: true },
  { id: 'unbilled', label: 'Unbilled work', path: '/unbilled', superOnly: true },
];

/** The Billing section switcher. Sub-pages also get a back link to the outstanding list. */
export function BillingNav({ rolePrefix, current, superAdmin }: { rolePrefix: string; current: BillingSection; superAdmin: boolean }) {
  const base = `${rolePrefix}/billing`;
  const visible = SECTIONS.filter((s) => !s.superOnly || superAdmin);
  return (
    <div className="space-y-1">
      <BackButton href={current === 'overview' ? rolePrefix : base} label={current === 'overview' ? 'Back to dashboard' : 'Back to billing'} />
      {visible.length > 1 && (
        <nav className="flex flex-wrap items-center gap-1 border-b border-slate-200" aria-label="Billing areas">
          {visible.map((s) => (
            <Link key={s.id} href={`${base}${s.path}`} aria-current={current === s.id ? 'page' : undefined}
              className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${current === s.id ? 'border-teal-600 text-teal-700' : 'border-transparent text-slate-500 hover:text-slate-900'}`}>{s.label}</Link>
          ))}
        </nav>
      )}
    </div>
  );
}
