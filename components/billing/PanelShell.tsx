'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { X } from 'lucide-react';

/** A panel that slides over the right of the page. Escape or a click outside closes it (the URL drops the id). */
export function PanelShell({ closeHref, title, subtitle, children }: { closeHref: string; title: string; subtitle?: string; children: React.ReactNode }) {
  const router = useRouter();
  const ref = React.useRef<HTMLElement>(null);

  React.useEffect(() => {
    // An Escape already used to close a dropdown or a pop-up inside the panel leaves the panel open.
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) router.push(closeHref); };
    window.addEventListener('keydown', onKey);
    ref.current?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [closeHref, router]);

  return (
    <div className="fixed inset-0 z-40 !mt-0">
      <Link href={closeHref} className="absolute inset-0 bg-black/20" aria-label="Close panel" scroll={false} />
      <aside
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="tff-side-panel absolute right-0 top-0 h-full w-full max-w-xl overflow-y-auto border-l border-slate-200 bg-white p-5 shadow-xl outline-none"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-slate-900">{title}</h2>
            {subtitle && <p className="text-sm text-slate-500">{subtitle}</p>}
          </div>
          <Link href={closeHref} scroll={false} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900" aria-label="Close">
            <X className="h-5 w-5" />
          </Link>
        </div>
        {children}
      </aside>
    </div>
  );
}
