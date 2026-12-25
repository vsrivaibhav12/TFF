import Link from 'next/link';
import { cn } from '@/lib/utils';

export interface BeamPart { key: string; label: string; /** Sets the width. */ value: number; text: string; note?: string; colour: string; href: string; active?: boolean }

/** Late work on the left, work still to come on the right, resting on today. Each part's width is its share, and opens it. */
export function Beam({ title, hint, late, ahead, className }: { title: string; hint?: string; /** Oldest first. */ late: BeamPart[]; ahead: BeamPart[]; className?: string }) {
  const parts = [...late, ...ahead];
  const total = parts.reduce((s, p) => s + p.value, 0);
  const chosen = parts.some((p) => p.active);
  return (
    <section aria-label={title} className={cn('tff-card px-4 pb-3 pt-3', className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="text-sm font-medium text-slate-900">{title}</h2>
        {hint && <p className="text-xs text-slate-500">{hint}</p>}
      </div>
      <div className="mt-1 flex gap-0.5 overflow-x-auto pt-2 [scrollbar-width:none]">
        {parts.map((p, i) => (
          <Link key={p.key} href={p.href} scroll={false} aria-current={p.active ? 'true' : undefined}
            className="group relative min-w-[92px] rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
            style={{ flex: `${total > 0 ? Math.max(p.value / total, 0.02) : 1} 1 0` }}>
            <span aria-hidden="true" style={{ background: p.colour }}
              className={cn('block h-3.5 transition-[transform,opacity] group-hover:scale-y-125 motion-reduce:transition-none', i === 0 && 'rounded-l-md', i === parts.length - 1 && 'rounded-r-md', chosen && !p.active && 'opacity-30', p.value === 0 && 'opacity-25')} />
            {i === late.length && <span aria-hidden="true" title="Today" className="absolute left-[-8px] top-4 h-0 w-0 border-x-[7px] border-b-[10px] border-x-transparent border-b-slate-700" />}
            <span className={cn('mt-3.5 block truncate text-[15px] font-semibold tabular-nums text-slate-900', i === late.length && 'pl-2')}>{p.text}</span>
            <span className={cn('block truncate text-xs text-slate-500', i === late.length && 'pl-2')}>{p.label}</span>
            {p.note && <span className={cn('block truncate text-xs text-slate-500', i === late.length && 'pl-2')}>{p.note}</span>}
          </Link>
        ))}
      </div>
    </section>
  );
}
