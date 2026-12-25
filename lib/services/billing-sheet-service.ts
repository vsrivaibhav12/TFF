import { ServiceError } from '@/lib/actions/result';
import type { BillRow } from '@/lib/services/billing-service';
import type { TrackingRow } from '@/lib/repositories/billing';
import {
  fromStored, isTracking, NO_TRACKING, planRowEdit, rowId, TRACKING_FIELD, valueProblem,
  type BillColumn, type CellProblem, type Edit, type RowPlan, type TrackingField, type TrackingValues,
} from '@/lib/services/billing-sheet';
import type { CellValue } from '@/lib/services/sheet/cells';

// Saving what people type in the billing sheet. One bill is saved at a time, all of it or none of it, and one bill
// failing never stops the others. The database refuses a save over somebody else's newer change.

export type SaveReply = { status: 'saved' } | { status: 'clash'; tracking: TrackingValues; values: Record<string, string>; by: string | null };

export interface SheetDeps {
  /** Days from sending a bill to the first call it plans. */
  followUpDays?: () => Promise<number>;
  repo: {
    getBill: (ledgerGuid: string, reference: string) => Promise<BillRow | null>;
    getTracking: (ledgerGuid: string, reference: string) => Promise<TrackingRow | null>;
    listEligibleAssignees: (clientId: string) => Promise<Array<{ userId: string }>>;
    listBillColumns: () => Promise<BillColumn[] | null>;
    listPeopleIds: () => Promise<string[]>;
    saveBillRow: (ledgerGuid: string, reference: string, plan: RowPlan) => Promise<SaveReply>;
    findSheetEdit: (ledgerGuid: string, reference: string, editId: string, performedBy: string) => Promise<{ before: Partial<TrackingValues>; after: Partial<TrackingValues> } | null>;
  };
  today: () => string;
  newId: () => string;
}

export interface RowInput { ledgerGuid: string; reference: string; edits: Edit[] }
export interface UndoInput { ledgerGuid: string; reference: string; editId: string; tracking: boolean; values: Edit[] }
export interface RowResult {
  id: string;
  status: 'saved' | 'clash' | 'refused';
  /** Hand this back to undo the change. */
  editId: string | null;
  /** Whether follow-up columns changed, and not only the firm's own. */
  tracking: boolean;
  /** The cells as they are now: after a save, or as somebody else left them. */
  now: Record<string, CellValue>;
  problems: CellProblem[];
  by: string | null;
  /** The server's clock once this was answered. */
  at: number;
}

const COLUMN_OF = Object.fromEntries(Object.entries(TRACKING_FIELD).map(([c, f]) => [f, c])) as Record<TrackingField, string>;
const toValues = (t: TrackingRow | null): TrackingValues => (t
  ? { assigned_to: t.assignedTo, sent_on: t.sentOn, next_follow_up_date: t.nextFollowUpDate, promise_date: t.promiseDate, promise_amount: t.promiseAmount }
  : NO_TRACKING);
const asCells = (tracking: Partial<TrackingValues>): Record<string, CellValue> => Object.fromEntries(Object.entries(tracking).map(([f, v]) => [COLUMN_OF[f as TrackingField], v]));

export function makeBillingSheetService({ repo, today, newId, followUpDays = async () => 7 }: SheetDeps) {
  async function columnsOrThrow(): Promise<BillColumn[]> {
    const columns = await repo.listBillColumns();
    if (!columns) throw new ServiceError('The billing sheet needs a database update first. Ask a super admin', 'NOT_APPLIED');
    return columns;
  }

  function reply(id: string, r: SaveReply, plan: RowPlan, editId: string, problems: CellProblem[], columns: BillColumn[]): RowResult {
    const kind = new Map(columns.map((c) => [c.id, c.kind]));
    const own = (v: Record<string, string | null>) => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x === null || x === undefined ? null : fromStored(kind.get(k) ?? 'text', x)]));
    const tracking = Object.keys(plan.tracking).length > 0;
    if (r.status === 'saved') return { id, status: 'saved', editId, tracking, now: { ...asCells(plan.tracking), ...own(plan.values) }, problems, by: null, at: Date.now() };
    const wanted = Object.fromEntries(Object.keys(plan.values).map((k) => [k, r.values[k] ?? null]));
    return { id, status: 'clash', editId: null, tracking, now: { ...asCells(r.tracking), ...own(wanted) }, problems, by: r.by, at: Date.now() };
  }

  /** Run over the bills a few at a time. A bill that fails says why and the rest go on. */
  async function each<T extends { ledgerGuid: string; reference: string }>(list: T[], cellsOf: (t: T) => string[], work: (t: T) => Promise<RowResult>): Promise<RowResult[]> {
    const out: RowResult[] = [];
    for (let i = 0; i < list.length; i += 5) {
      out.push(...await Promise.all(list.slice(i, i + 5).map(async (t) => {
        try { return await work(t); } catch (e: unknown) {
          const error = e instanceof ServiceError ? e.message : 'Could not save. Try again';
          return { id: rowId(t.ledgerGuid, t.reference), status: 'refused' as const, editId: null, tracking: false, now: {}, problems: cellsOf(t).map((columnId) => ({ columnId, error })), by: null, at: Date.now() };
        }
      })));
    }
    return out;
  }

  async function openBill(key: { ledgerGuid: string; reference: string }): Promise<BillRow> {
    const b = await repo.getBill(key.ledgerGuid, key.reference);
    if (!b) throw new ServiceError('Bill not found', 'NOT_FOUND');
    if (b.status === 'cleared') throw new ServiceError('This bill was cleared in Tally, so it can no longer be changed', 'BILL_CLEARED');
    return b;
  }

  async function saveRows(rows: RowInput[]): Promise<RowResult[]> {
    const ids = rows.map((r) => rowId(r.ledgerGuid, r.reference));
    if (new Set(ids).size !== ids.length) throw new ServiceError('The same bill was sent twice', 'VALIDATION');
    const columns = await columnsOrThrow();
    const personColumns = new Set(columns.filter((c) => c.kind === 'person').map((c) => c.id));
    const people = new Set(rows.some((r) => r.edits.some((e) => personColumns.has(e.columnId))) ? await repo.listPeopleIds() : []);
    // Who may hold a client's bills is looked up once for each client, however many of its bills are pasted.
    const eligible = new Map<string, Promise<Set<string>>>();
    const eligibleFor = (clientId: string) => {
      if (!eligible.has(clientId)) eligible.set(clientId, repo.listEligibleAssignees(clientId).then((l) => new Set(l.map((p) => p.userId))));
      return eligible.get(clientId)!;
    };
    return each(rows, (r) => r.edits.map((e) => e.columnId), async (r) => {
      const [bill, row] = await Promise.all([openBill(r), r.edits.some((e) => isTracking(e.columnId)) ? repo.getTracking(r.ledgerGuid, r.reference) : null]);
      const editId = newId();
      const { plan, problems } = planRowEdit({
        bill, now: toValues(row), edits: r.edits, columns, people, today: today(), editId, followUpDays: await followUpDays(),
        eligible: r.edits.some((e) => e.columnId === 'person') ? await eligibleFor(bill.clientId) : new Set(),
      });
      const id = rowId(r.ledgerGuid, r.reference);
      if (!plan) return { id, status: 'refused', editId: null, tracking: false, now: {}, problems, by: null, at: Date.now() };
      return reply(id, await repo.saveBillRow(r.ledgerGuid, r.reference, plan), plan, editId, problems, columns);
    });
  }

  /**
   * Put back how things were. The follow-up fields come from the history entry the save wrote, not from the browser,
   * so an undo can restore a past date or an unassigned bill but can never be used to invent one.
   */
  async function undoRows(actor: { id: string }, rows: UndoInput[]): Promise<RowResult[]> {
    const columns = await columnsOrThrow();
    const people = new Set(rows.some((r) => r.values.length > 0) ? await repo.listPeopleIds() : []);
    return each(rows, (r) => [...r.values.map((v) => v.columnId), ...(r.tracking ? ['next_call'] : [])], async (r) => {
      await openBill(r);
      const plan: RowPlan = { expected: { tracking: {}, values: {} }, tracking: {}, values: {}, events: [] };
      if (r.tracking) {
        const edit = await repo.findSheetEdit(r.ledgerGuid, r.reference, r.editId, actor.id);
        if (!edit) throw new ServiceError('This change can no longer be undone', 'CANNOT_UNDO');
        plan.tracking = edit.before;
        plan.expected.tracking = edit.after;
        plan.events.push({ event_type: 'note', occurred_on: today(), data: { undo: 'sheet', of: r.editId } });
      }
      for (const v of r.values) {
        const problem = valueProblem(columns.find((c) => c.id === v.columnId), v.value, people);
        if (problem) throw new ServiceError(problem, 'VALIDATION');
        plan.values[v.columnId] = v.value === null ? null : String(v.value);
        plan.expected.values[v.columnId] = v.seen === null ? null : String(v.seen);
      }
      return reply(rowId(r.ledgerGuid, r.reference), await repo.saveBillRow(r.ledgerGuid, r.reference, plan), plan, r.editId, [], columns);
    });
  }

  return { saveRows, undoRows };
}
