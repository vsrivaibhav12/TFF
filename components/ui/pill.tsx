import * as React from 'react';
import { Ban, Check, CircleAlert, Clock, Hourglass, IndianRupee, Minus, Pause, Play, Send, ShieldCheck, Sparkles, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export type PillTone = 'good' | 'warn' | 'bad' | 'info' | 'accent' | 'mute';

/** One icon per meaning, matched on the words themselves so every screen shows the same one. */
const ICON_FOR: Array<[RegExp, LucideIcon]> = [
  [/^stuck|^on hold|\bstuck$/i, Pause],
  [/^not sent|^not started|^pending|^no task|^draft|^inactive|^to do/i, Minus],
  [/^waiting|with client|^submitted|awaiting/i, Hourglass],
  [/^rejected|^cancelled|^blocked$|^revoked|^absent/i, Ban],
  [/overdue|\blate\b|expired|missed|^critical|^failed|mismatch|not in tally|not matched/i, CircleAlert],
  [/due|today|expir|follow-?up|^late\b|half day/i, Clock],
  [/in progress|^started|^open$|^running/i, Play],
  [/verified/i, ShieldCheck],
  [/paid|payment|received/i, IndianRupee],
  [/^(bill )?sent/i, Send],
  [/^\d* ?new\b/i, Sparkles],
  [/^complete|^done|^approved|^filed|^present|^active|^up to date|on track|^final|^confirmed|^cleared|matched|^checked/i, Check],
];

export function pillIcon(label: string): LucideIcon | null {
  return ICON_FOR.find(([re]) => re.test(label.trim()))?.[1] ?? null;
}

const textOf = (n: React.ReactNode): string =>
  typeof n === 'string' || typeof n === 'number' ? String(n) : Array.isArray(n) ? n.map(textOf).join('') : '';

/**
 * The one status chip. Colours carry the meaning (red late, amber due, indigo stuck, teal moving, green done)
 * and the icon repeats it for anyone who cannot rely on colour. `icon={false}` is for plain counts.
 */
export function Pill({ tone = 'mute', icon, className, children, ...props }: Omit<React.HTMLAttributes<HTMLSpanElement>, 'color'> & { tone?: PillTone; icon?: LucideIcon | false }) {
  const Icon = icon === false ? null : icon ?? pillIcon(textOf(children));
  return (
    <span className={cn('tff-pill', !className?.includes('tff-pill-') && `tff-pill-${tone}`, className)} {...props}>
      {Icon && <Icon className="tff-pill-icon" aria-hidden="true" />}
      {children}
    </span>
  );
}
