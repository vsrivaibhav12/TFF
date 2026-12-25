// What rules can look at: the same columns the sheets have, and which of them a rule may fill in. Pure.
import { clientColumns, sheetYears } from '@/lib/services/client-sheet';
import type { RuleColumn } from '@/lib/services/rules';
import type { SheetColumn } from '@/lib/services/sheet/cells';
import { OWN, readOwnId, type Option } from '@/lib/services/sheet/library';
import { registerColumns, type Register, type RegisterColumn } from '@/lib/services/registers';
import { sheetColumns, type BillColumn } from '@/lib/services/billing-sheet';
import { STATUS_LABEL, taskColumns } from '@/lib/services/task-sheet';
import type { TrackerColumn } from '@/lib/services/tracker-rules';

export interface Library { tracker: TrackerColumn[]; bill: BillColumn[]; register: RegisterColumn[] }
export const SOURCE_NOUN: Record<string, { one: string; many: string }> = { bills: { one: 'bill', many: 'bills' }, tasks: { one: 'task', many: 'tasks' }, clients: { one: 'client', many: 'clients' } };
export const nounOf = (source: string) => SOURCE_NOUN[source] ?? { one: 'row', many: 'rows' };

/** Bill columns a rule leaves alone: they are worked out for the page, or follow from columns that are here. */
const BILL_SKIP = new Set(['overdue', 'band', 'stage', 'tag']);
const usable = (c: SheetColumn) => c.kind !== 'action' && !c.id.startsWith('client:');

/**
 * The columns of a source. A rule may fill in the firm's own columns, a task's due date and a bill's next call, and
 * nothing else: not a status, a payment, a sign-off, a name or anything that comes from Tally.
 */
export function columnsFor(source: string, lib: Library, people: Option[], today: string, register: Register | null): RuleColumn[] {
  if (source === 'tasks') {
    return taskColumns(lib.tracker, people, { edit: true, assign: true, complete: true }).filter(usable).map((c) => ({ ...c, set: c.id === 'due' || c.id.startsWith(OWN), ...(c.id === 'status' ? { options: Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label })) } : {}) }));
  }
  if (source === 'clients') return clientColumns(lib.tracker, people, true, sheetYears(today)).filter(usable).map((c) => ({ ...c, set: readOwnId(c.id) !== null }));
  if (source === 'bills') {
    const own = new Set(lib.bill.filter((c) => !c.formula).map((c) => c.id));
    const calculated = new Set(lib.bill.filter((c) => c.formula).map((c) => c.id));
    const states: Record<string, string> = { open: 'Open', cleared: 'Cleared' };
    return [
      { id: 'status', label: 'Status in Tally', kind: 'choice', width: 0, locked: true, labels: states, options: Object.entries(states).map(([value, label]) => ({ value, label })) },
      ...sheetColumns(lib.bill, [], people, true).filter((c) => usable(c) && !BILL_SKIP.has(c.id) && !calculated.has(c.id)).map((c) => ({ ...c, set: c.id === 'next_call' || own.has(c.id) })),
    ];
  }
  if (!register) return [];
  const own = new Set(lib.register.filter((c) => !c.formula).map((c) => c.id));
  const calculated = new Set(lib.register.filter((c) => c.formula).map((c) => c.id));
  return registerColumns(register, lib.register, people, true).filter((c) => usable(c) && !calculated.has(c.id)).map((c) => ({ ...c, set: own.has(c.id) }));
}
