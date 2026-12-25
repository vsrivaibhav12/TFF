import Link from 'next/link';
import type { ReactNode } from 'react';

/** A sheet needs a computer's width. On a phone, point to the ordinary list instead. */
export function OnComputer({ href, label, children }: { href: string; label: string; children: ReactNode }) {
  return (
    <>
      <div className="tff-card tff-card-pad space-y-2 md:hidden">
        <p className="text-sm text-slate-900">The sheet is made for a computer.</p>
        <Link href={href} className="text-sm font-medium text-teal-700">{label}</Link>
      </div>
      <div className="max-md:hidden">{children}</div>
    </>
  );
}
