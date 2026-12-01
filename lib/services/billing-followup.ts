// When to chase a bill next, and who to tell this morning. Pure.
import { daysBetween } from '@/lib/services/collections-math';

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const skipSunday = (iso: string) => (new Date(`${iso}T00:00:00Z`).getUTCDay() === 0 ? addDays(iso, 1) : iso);

/** Gap before the next chase: 3 days after the first, 7 after the second, 14 from then on. */
export function followUpGapDays(followUpsSoFar: number): number {
  return followUpsSoFar <= 0 ? 3 : followUpsSoFar === 1 ? 7 : 14;
}

/**
 * The date to suggest for the next follow-up. Before the first chase it is the due date plus the client's typical
 * delay (never in the past); afterwards it widens with each attempt. Sundays move to Monday.
 */
export function suggestNextFollowUp(input: { today: string; dueDate: string; followUpsSoFar: number; typicalDelayDays: number | null }): string {
  if (input.followUpsSoFar <= 0) {
    const first = addDays(input.dueDate, Math.max(0, Math.round(input.typicalDelayDays ?? 0)));
    return skipSunday(daysBetween(input.today, first) < 0 ? input.today : first);
  }
  return skipSunday(addDays(input.today, followUpGapDays(input.followUpsSoFar)));
}

export interface DueRow { assignedTo: string | null; nextFollowUpDate: string | null; status: 'open' | 'cleared' }

/** Assignees with bills to chase today or overdue, and how many each. Unassigned bills are counted separately. */
export function followUpsDueByAssignee(rows: DueRow[], today: string): { byAssignee: Map<string, number>; unassigned: number } {
  const byAssignee = new Map<string, number>();
  let unassigned = 0;
  for (const r of rows) {
    if (r.status !== 'open' || !r.nextFollowUpDate || daysBetween(today, r.nextFollowUpDate) > 0) continue;
    if (!r.assignedTo) { unassigned += 1; continue; }
    byAssignee.set(r.assignedTo, (byAssignee.get(r.assignedTo) ?? 0) + 1);
  }
  return { byAssignee, unassigned };
}
