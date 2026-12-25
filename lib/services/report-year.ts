import { fyStartYear } from '@/lib/periods';

/** The financial year a report shows, by the year it starts in: the one asked for, else the one today falls in. */
export function reportYear(asked: string | undefined, today: string): number {
  if (/^20\d\d$/.test(asked ?? '')) return Number(asked);
  return fyStartYear(Number(today.slice(0, 4)), Number(today.slice(5, 7)));
}
