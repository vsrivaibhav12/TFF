import Link from 'next/link';
import BackButton from '@/components/sophistication/back-button';

export type BillingSection = 'overview' | 'sheet' | 'analytics' | 'cashflow' | 'unbilled' | 'profit';

const SECTIONS: Array<{ id: BillingSection; label: string; path: string; superOnly: boolean }> = [
  { id: 'overview', label: 'Outstanding', path: '', superOnly: false },
  { id: 'sheet', label: 'Sheet', path: '/sheet', superOnly: false },
  { id: 'analytics', label: 'Analytics', path: '/analytics', superOnly: true },
  { id: 'cashflow', label: 'Cash flow', path: '/cashflow', superOnly: true },
  { id: 'unbilled', label: 'Unbilled work', path: '/unbilled', superOnly: true },
  { id: 'profit', label: 'Profit by client', path: '/profit', superOnly: true },
];

/** The Billing section switcher. Sub-pages also get a back link to the outstanding list. */
export function BillingNav({ rolePrefix, current, superAdmin }: { rolePrefix: string; current: BillingSection; superAdmin: boolean }) {
  const base = `${rolePrefix}/billing`;
  const visible = SECTIONS.filter((s) => !s.superOnly || superAdmin);
  return (
    <div className="space-y-1">
      <BackButton href={current === 'overview' ? rolePrefix : base} label={current === 'overview' ? 'Back to dashboard' : 'Back to billing'} />
      {visible.length > 1 && (
        <nav className="tff-tabs flex-wrap" aria-label="Billing areas">
          {visible.map((s) => (
            <Link key={s.id} href={`${base}${s.path}`} aria-current={current === s.id ? 'page' : undefined}
              className="tff-tab">{s.label}</Link>
          ))}
        </nav>
      )}
    </div>
  );
}
