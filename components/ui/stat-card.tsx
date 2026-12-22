import Link from 'next/link';
import { cn } from '@/lib/utils';

export type StatTone = 'default' | 'zinc' | 'red' | 'amber' | 'warning';

const ICON_TONE: Record<StatTone, string> = {
  default: 'bg-[#E6F6F3] text-[#0B6B62]',
  zinc: 'bg-[#F1F3F6] text-[#475569]',
  red: 'bg-[#FDECEC] text-[#DC2626]',
  amber: 'bg-[#FDF3DC] text-[#A16207]',
  warning: 'bg-[#FDF3DC] text-[#A16207]',
};

/**
 * One stat card for dashboards and list headers. A warning tone only shows
 * when there is something to warn about: a zero is never drawn in amber or red.
 */
export function StatCard({
  label,
  value,
  icon,
  href,
  tone = 'default',
  hint,
}: {
  label: string;
  value: number | string;
  icon: React.ReactNode;
  href?: string;
  tone?: StatTone;
  /** Short context line under the figure, e.g. "of 1,184 clients". */
  hint?: string;
}) {
  const isZero = value === 0 || value === '0' || value === '₹0';
  const effective: StatTone = isZero ? 'zinc' : tone;
  const valueColor =
    effective === 'red' ? 'text-red-600' : effective === 'amber' || effective === 'warning' ? 'text-[#A16207]' : 'text-slate-900';
  // Rupee totals can be long; they step down a size rather than wrap or spill.
  const size = String(value).length > 7 ? 'text-xl md:text-[1.375rem]' : 'text-[1.625rem] md:text-[1.9375rem]';
  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <span className="pt-1 text-[13px] font-medium leading-snug text-slate-600">{label}</span>
        <span className={cn('tff-icon', ICON_TONE[effective])}>{icon}</span>
      </div>
      <div className={cn('mt-1.5 font-semibold tabular-nums leading-none tracking-[-0.035em]', size, valueColor)}>{typeof value === 'number' ? value.toLocaleString('en-IN') : value}</div>
      {hint && <div className="mt-2.5 text-xs text-slate-500 tabular-nums">{hint}</div>}
    </>
  );
  const cls = 'tff-card block px-4 py-3.5 md:px-5 md:py-4';
  return href ? <Link href={href} className={cn(cls, 'hover:-translate-y-0.5')}>{body}</Link> : <div className={cls}>{body}</div>;
}
