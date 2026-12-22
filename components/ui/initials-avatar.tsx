import { cn } from '@/lib/utils';

const TONES = ['bg-indigo-100 text-indigo-800', 'bg-pink-100 text-pink-800', 'bg-amber-100 text-amber-800', 'bg-emerald-100 text-emerald-800', 'bg-sky-100 text-sky-800'];

export function initialsOf(name: string | null | undefined): string {
  return (name ?? '').split(/\s+/).filter(Boolean).map((n) => n[0]).join('').toUpperCase().slice(0, 2) || '?';
}

/** A person's initials, always in the same colour for the same name. */
export function InitialsAvatar({ name, size = 'sm', className }: { name: string | null | undefined; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  let h = 0;
  for (const c of name ?? '') h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const box = size === 'lg' ? 'h-14 w-14 text-lg' : size === 'md' ? 'h-9 w-9 text-xs' : 'h-[26px] w-[26px] text-[11px]';
  return <span aria-hidden="true" className={cn('inline-flex shrink-0 items-center justify-center rounded-full font-semibold ring-2 ring-white', box, TONES[h % TONES.length], className)}>{initialsOf(name)}</span>;
}
