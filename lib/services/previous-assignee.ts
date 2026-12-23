// Who to suggest for a repeating task: whoever had it last period, else the client's default person. Pure.
import { formatPeriodColumns } from '@/lib/periods';
import { clientOfKey } from '@/lib/services/gst-registrations';

export interface PreviousAssignee { userId: string; periodKey: string }
/** The person for a filing row; a registration that is new falls back to whoever did the client's main one. */
export const previousFor = (all: Record<string, PreviousAssignee>, key: string): PreviousAssignee | null => all[key] ?? all[clientOfKey(key)] ?? null;
export interface Suggestion { userId: string; reason: string }

export function suggestAssignee(input: { previous: PreviousAssignee | null | undefined; defaultId: string | null; activeIds: ReadonlySet<string> }): Suggestion | null {
  const { previous, defaultId, activeIds } = input;
  if (previous && activeIds.has(previous.userId)) {
    return { userId: previous.userId, reason: `Did this for ${formatPeriodColumns({ period_key: previous.periodKey })}` };
  }
  if (defaultId && activeIds.has(defaultId)) return { userId: defaultId, reason: 'Default for this client' };
  return null;
}
