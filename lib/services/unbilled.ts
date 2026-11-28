// Finds clients where work was completed but Tally shows no (recent) invoice. Pure: no database, no HTTP.
//
// TFF's own billing fields (is_billable, billed) are barely used, so this compares completed tasks
// with Tally's sales invoices per client instead. It is a prompt to check, not a verdict: a client may be
// billed yearly, or on retainer, or for work done outside TFF.
import { daysBetween } from '@/lib/services/collections-math';

export interface WorkFact { clientId: string; completedDate: string }
export interface InvoiceFact { clientId: string; date: string; amount: number }
export interface UnbilledClient { id: string; name: string; groupName: string | null }

export type UnbilledFlag = 'never_invoiced' | 'work_after_last_invoice';

export interface UnbilledRow {
  clientId: string;
  name: string;
  groupName: string | null;
  flag: UnbilledFlag;
  tasksCompleted: number;
  lastCompleted: string;
  invoicesCount: number;
  lastInvoice: string | null;
  invoicedTotal: number;
  tasksSinceLastInvoice: number;
  daysSinceLastInvoice: number | null;
}

/**
 * Defaults tuned on the firm's own books: most clients have one task after their last invoice, so a loose
 * rule flags almost everyone. Over 90 days and at least two tasks since the last invoice leaves a short list.
 */
export const DEFAULT_GAP_DAYS = 90;
export const DEFAULT_MIN_TASKS = 2;

export function findUnbilled(input: {
  clients: UnbilledClient[];
  work: WorkFact[];
  invoices: InvoiceFact[];
  today: string;
  /** Only clients linked to a Tally ledger can be judged; for the rest we do not know what was invoiced. */
  linkedClientIds: Set<string>;
  gapDays?: number;
  minTasksSince?: number;
}): UnbilledRow[] {
  const gap = input.gapDays ?? DEFAULT_GAP_DAYS;
  const minTasks = input.minTasksSince ?? DEFAULT_MIN_TASKS;
  const workBy = new Map<string, string[]>();
  for (const w of input.work) workBy.set(w.clientId, [...(workBy.get(w.clientId) ?? []), w.completedDate]);
  const invBy = new Map<string, InvoiceFact[]>();
  for (const i of input.invoices) invBy.set(i.clientId, [...(invBy.get(i.clientId) ?? []), i]);

  const rows: UnbilledRow[] = [];
  for (const c of input.clients) {
    if (!input.linkedClientIds.has(c.id)) continue;
    const dates = workBy.get(c.id);
    if (!dates || dates.length === 0) continue;
    const invoices = invBy.get(c.id) ?? [];
    const lastInvoice = invoices.reduce<string | null>((m, i) => (m === null || i.date > m ? i.date : m), null);
    const invoicedTotal = Math.round(invoices.reduce((s, i) => s + i.amount * 100, 0)) / 100;
    const lastCompleted = [...dates].sort().pop()!;
    const base = { clientId: c.id, name: c.name, groupName: c.groupName, tasksCompleted: dates.length, lastCompleted, invoicesCount: invoices.length, lastInvoice, invoicedTotal };

    if (lastInvoice === null) {
      // Work that has only just been completed has not been waiting for an invoice yet. Without this, early in
      // the financial year every client with a completed task would be listed.
      const oldest = [...dates].sort()[0];
      if (daysBetween(oldest, input.today) >= gap) rows.push({ ...base, flag: 'never_invoiced', tasksSinceLastInvoice: dates.length, daysSinceLastInvoice: null });
      continue;
    }
    const since = dates.filter((d) => d > lastInvoice).length;
    const days = daysBetween(lastInvoice, input.today);
    if (since >= Math.max(1, minTasks) && days >= gap) rows.push({ ...base, flag: 'work_after_last_invoice', tasksSinceLastInvoice: since, daysSinceLastInvoice: days });
  }

  return rows.sort((a, b) => {
    if (a.flag !== b.flag) return a.flag === 'never_invoiced' ? -1 : 1;
    if (a.flag === 'never_invoiced') return b.tasksCompleted - a.tasksCompleted || a.name.localeCompare(b.name);
    return (b.daysSinceLastInvoice ?? 0) - (a.daysSinceLastInvoice ?? 0) || b.tasksSinceLastInvoice - a.tasksSinceLastInvoice || a.name.localeCompare(b.name);
  });
}
