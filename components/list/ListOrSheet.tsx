import Link from 'next/link';
import { LayoutList, Table2 } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Two ways to work on the same rows: the list, and the sheet to type and paste in. Sheets need a computer. */
export function ListOrSheet({ base, now }: { base: string; now: 'list' | 'sheet' }) {
  return (
    <nav aria-label="List or sheet" className="flex items-center rounded-lg bg-slate-100 p-0.5 max-md:hidden">
      {([['list', 'List', base, LayoutList], ['sheet', 'Sheet', `${base}/sheet`, Table2]] as const).map(([key, label, href, Icon]) => (
        <Link key={key} href={href} aria-current={now === key ? 'page' : undefined} className={cn('flex h-7 items-center gap-1.5 rounded-md px-3 text-xs font-medium', now === key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700')}><Icon className="h-3.5 w-3.5" aria-hidden="true" />{label}</Link>
      ))}
    </nav>
  );
}
