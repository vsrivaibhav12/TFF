import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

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
    <div className="space-y-3">
      {current !== 'overview' && (
        <Link href={base} className="inline-flex items-center gap-1.5 text-sm text-zinc-500 hover:text-teal-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to billing
        </Link>
      )}
      {visible.length > 1 && (
        <nav className="flex flex-wrap items-center gap-1 border-b border-zinc-200" aria-label="Billing areas">
          {visible.map((s) => (
            <Link key={s.id} href={`${base}${s.path}`} aria-current={current === s.id ? 'page' : undefined}
              className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${current === s.id ? 'border-teal-600 text-teal-700' : 'border-transparent text-zinc-500 hover:text-zinc-900'}`}>{s.label}</Link>
          ))}
        </nav>
      )}
    </div>
  );
}
