import Link from 'next/link';

/** The views of compliance work. */
export function ComplianceTabs({ active }: { active: 'overview' | 'grid' | 'recurring' }) {
  return (
    <nav className="tff-tabs" aria-label="Compliance views">
      <Link href="/admin/compliance" className="tff-tab" aria-current={active === 'overview' ? 'page' : undefined}>Overview</Link>
      <Link href="/admin/compliance/grid" className="tff-tab" aria-current={active === 'grid' ? 'page' : undefined}>Period grid</Link>
      <Link href="/admin/compliance/recurring" className="tff-tab" aria-current={active === 'recurring' ? 'page' : undefined}>Recurring tasks</Link>
    </nav>
  );
}
