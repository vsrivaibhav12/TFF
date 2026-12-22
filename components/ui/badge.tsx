import * as React from 'react';
import { cn } from '@/lib/utils';
import { Pill, type PillTone } from './pill';

type Variant = 'default' | 'teal' | 'success' | 'warning' | 'danger' | 'destructive' | 'info' | 'outline' | 'ghost';
const TONE: Record<Exclude<Variant, 'outline' | 'ghost'>, PillTone> = { default: 'mute', teal: 'accent', success: 'good', warning: 'warn', danger: 'bad', destructive: 'bad', info: 'info' };

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> { variant?: Variant | null }

/** Kept for its variant names; it draws the shared `Pill`, so there is one badge style everywhere. */
export function Badge({ className, variant, children, ...props }: BadgeProps) {
  if (variant === 'outline' || variant === 'ghost') return <span className={cn('tff-pill', variant === 'outline' ? 'tff-pill-outline' : 'text-slate-500', className)} {...props}>{children}</span>;
  return <Pill tone={TONE[variant ?? 'default']} className={className} {...props}>{children}</Pill>;
}
