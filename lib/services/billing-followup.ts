// When to chase a bill next, and who to tell this morning. Pure.
import { daysBetween } from '@/lib/services/collections-math';
import { formatCurrencyINR } from '@/lib/utils';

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

/** The follow-up after a bill is sent or chased with one click: a week later unless the firm chose another gap. Sundays move to Monday. */
export const chaseAfter = (iso: string, days = 7): string => skipSunday(addDays(iso, days));

/** The follow-up date a one-click update sets: the firm's gap on, unless the client has promised a date that is still to come. */
export function quickNextFollowUp(today: string, t: { nextFollowUpDate: string | null; promiseDate: string | null } | null, days = 7): string {
  if (t?.promiseDate && daysBetween(today, t.promiseDate) >= 0) return t.nextFollowUpDate ?? t.promiseDate;
  return chaseAfter(today, days);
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

export interface FollowUpRow extends DueRow { billId: string; clientName: string; reference: string; amount: number }
export interface FollowUpNotice { userId: string; title: string; message: string; entityType: 'bill' | 'billing'; billId: string | null }

/** Up to this many, each bill gets its own notification, so it can be marked as followed up from there. */
export const NAMED_BILLS = 3;

/** This morning's notifications: one per bill when a person has a few, one summary when they have many. Admins hear about bills nobody holds. */
export function followUpNotices(rows: FollowUpRow[], adminIds: string[], today: string): FollowUpNotice[] {
  const { byAssignee, unassigned } = followUpsDueByAssignee(rows, today);
  const out: FollowUpNotice[] = [];
  for (const [userId, n] of byAssignee) {
    if (n > NAMED_BILLS) {
      out.push({ userId, title: 'Bill follow-ups due', message: `${n} bills are due for a follow-up today or earlier.`, entityType: 'billing', billId: null });
      continue;
    }
    for (const r of rows) {
      if (r.assignedTo !== userId || followUpsDueByAssignee([r], today).byAssignee.size === 0) continue;
      out.push({ userId, title: `Follow up: ${r.clientName}`, message: `Bill ${r.reference}, ${formatCurrencyINR(r.amount)} outstanding.`, entityType: 'bill', billId: r.billId });
    }
  }
  if (unassigned > 0) {
    for (const userId of adminIds) {
      out.push({ userId, title: 'Bills with no one assigned', message: `${unassigned} ${unassigned === 1 ? 'bill is' : 'bills are'} due for a follow-up and nobody holds ${unassigned === 1 ? 'it' : 'them'}.`, entityType: 'billing', billId: null });
    }
  }
  return out;
}
