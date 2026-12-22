import { cn } from '@/lib/utils';

/** A due date as a small calendar leaf. The month band is amber while something is still open for it. */
export function DateTile({ iso, soon = false }: { iso: string; soon?: boolean }) {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  return (
    <span className="w-11 shrink-0 overflow-hidden rounded-[10px] bg-white text-center shadow-[0_0_0_1px_#E8EAEE,0_1px_2px_rgba(15,42,46,0.06)]">
      <span className={cn('block py-0.5 text-[10.5px] font-semibold leading-tight', soon ? 'bg-[#FDF3DC] text-[#A16207]' : 'bg-[#E6F6F3] text-[#0B6B62]')}>{d.toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' })}</span>
      <span className="block py-1 text-[15px] font-semibold leading-tight tabular-nums text-slate-900">{d.getUTCDate()}</span>
    </span>
  );
}
