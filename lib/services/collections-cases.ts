// Rules for follow-up cases on overdue amounts. Pure: no database, no HTTP.
import { daysBetween, type Summary } from '@/lib/services/collections-math';
import type { ClientOutstanding } from '@/lib/services/collections-view';

export type CaseStatus = 'open' | 'promised' | 'escalated' | 'closed';
export type Outcome = 'no_answer' | 'promised' | 'paid' | 'disputed' | 'will_pay_later' | 'wrong_contact' | 'other';
export type Channel = 'call' | 'whatsapp' | 'email' | 'visit' | 'other';
export type ClosedReason = 'paid' | 'written_off' | 'disputed' | 'other';
export type Priority = 'high' | 'medium' | 'low' | 'none';
export type DueState = 'overdue' | 'today' | 'upcoming' | 'none';

export const OUTCOMES: Array<{ value: Outcome; label: string }> = [
  { value: 'no_answer', label: 'No answer' },
  { value: 'promised', label: 'Promised to pay' },
  { value: 'will_pay_later', label: 'Will pay later' },
  { value: 'paid', label: 'Says it is paid' },
  { value: 'disputed', label: 'Disputes the bill' },
  { value: 'wrong_contact', label: 'Wrong contact' },
  { value: 'other', label: 'Other' },
];
export const CHANNELS: Array<{ value: Channel; label: string }> = [
  { value: 'call', label: 'Call' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'email', label: 'Email' },
  { value: 'visit', label: 'Visit' },
  { value: 'other', label: 'Other' },
];
export const CLOSED_REASONS: Array<{ value: ClosedReason; label: string }> = [
  { value: 'paid', label: 'Paid' },
  { value: 'written_off', label: 'Written off' },
  { value: 'disputed', label: 'Disputed' },
  { value: 'other', label: 'Other' },
];

/** Days overdue at which a client is worth a follow-up. */
export const DEFAULT_MIN_OVERDUE_DAYS = 15;

export function priorityFor(summary: Pick<Summary, 'oldestOverdueDays' | 'buckets' | 'owed'>): Priority {
  if (summary.owed <= 0) return 'none';
  if (summary.oldestOverdueDays >= 60 || summary.buckets.d90_plus > 0) return 'high';
  if (summary.oldestOverdueDays >= 30) return 'medium';
  if (summary.oldestOverdueDays >= DEFAULT_MIN_OVERDUE_DAYS) return 'low';
  return 'none';
}

const RANK: Record<Priority, number> = { high: 3, medium: 2, low: 1, none: 0 };

export interface Suggestion { clientId: string; name: string; owed: number; oldestOverdueDays: number; priority: Priority }

/** Clients that are overdue enough and have no open case, most urgent first. */
export function suggestCases(clients: ClientOutstanding[], hasOpenCase: (clientId: string) => boolean, minOverdueDays = DEFAULT_MIN_OVERDUE_DAYS): Suggestion[] {
  return clients
    .filter((c) => c.summary.owed > 0 && c.summary.oldestOverdueDays >= minOverdueDays && !hasOpenCase(c.clientId))
    .map((c) => ({ clientId: c.clientId, name: c.name, owed: c.summary.owed, oldestOverdueDays: c.summary.oldestOverdueDays, priority: priorityFor(c.summary) }))
    .sort((a, b) => RANK[b.priority] - RANK[a.priority] || b.owed - a.owed || a.name.localeCompare(b.name));
}

/**
 * The case status after an attempt is logged. A "paid" claim does not close the case: the next Tally sync
 * closes it when the money shows up, or a reviewer closes it.
 */
export function statusAfterAttempt(current: CaseStatus, outcome: Outcome): CaseStatus {
  if (current === 'closed') return 'closed';
  if (outcome === 'promised') return 'promised';
  if (outcome === 'disputed') return 'escalated';
  if (outcome === 'paid') return current;
  if (current === 'promised') return 'open'; // a promise that is not repeated is no longer holding
  return current;
}

export function followUpState(nextDate: string | null, today: string): DueState {
  if (!nextDate) return 'none';
  const d = daysBetween(today, nextDate);
  if (d < 0) return 'overdue';
  if (d === 0) return 'today';
  return 'upcoming';
}

export function promiseBroken(c: { status: CaseStatus; promiseDate: string | null }, today: string): boolean {
  return c.status === 'promised' && !!c.promiseDate && daysBetween(c.promiseDate, today) > 0;
}

export interface AttemptInput {
  channel: string;
  outcome: string;
  note: string;
  promiseDate: string | null;
  promiseAmount: number | null;
  nextFollowUpDate: string | null;
}

export function validateAttempt(input: AttemptInput): { ok: true } | { ok: false; error: string } {
  if (!CHANNELS.some((c) => c.value === input.channel)) return { ok: false, error: 'Choose how you got in touch' };
  if (!OUTCOMES.some((o) => o.value === input.outcome)) return { ok: false, error: 'Choose an outcome' };
  if (input.note.length > 1000) return { ok: false, error: 'Keep the note under 1,000 characters' };
  if (input.promiseAmount !== null && input.promiseAmount < 0) return { ok: false, error: 'The promised amount cannot be negative' };
  if (input.outcome === 'promised' && !input.promiseDate) return { ok: false, error: 'Add the date the client promised to pay' };
  if (input.outcome !== 'paid' && !input.nextFollowUpDate) return { ok: false, error: 'Set the next follow-up date' };
  return { ok: true };
}
