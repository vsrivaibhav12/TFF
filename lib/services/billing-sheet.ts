// The billing sheet: its columns, its rows, and what an edit to a bill may do. Pure.
// Tally's own figures are locked here and again on the server; follow-up columns keep the rules of the Billing buttons.
import type { CellKind, CellValue, SheetColumn } from '@/lib/services/sheet/cells';
import { MAX_TEXT, showAmount } from '@/lib/services/sheet/cells';
import type { CellProblem, Edit } from '@/lib/services/sheet/rows';
import { daysBetween } from '@/lib/services/collections-math';
import { chaseAfter } from '@/lib/services/billing-followup';
import { bandLabels } from '@/lib/services/firm-settings';
import { deriveStage } from '@/lib/services/billing-claims';
import type { BillItem } from '@/lib/services/billing-view';
import type { BillRow } from '@/lib/services/billing-service';
import { formatDateIST } from '@/lib/utils';

export type { CellProblem, Edit, Recent } from '@/lib/services/sheet/rows';
export const BILL_COLUMN_KINDS = ['text', 'amount', 'date', 'choice', 'yesno', 'person', 'reference'] as const satisfies readonly CellKind[];
export interface BillColumn { id: string; name: string; kind: (typeof BILL_COLUMN_KINDS)[number]; options: string[]; formula: string | null; is_archived: boolean }
export interface ClientColumn { id: string; name: string; kind: CellKind; options: string[] }

/** The follow-up columns and the field each one keeps. */
export const TRACKING_FIELD = { person: 'assigned_to', sent_on: 'sent_on', next_call: 'next_follow_up_date', promise_date: 'promise_date', promise_amount: 'promise_amount' } as const;
export type TrackingColumn = keyof typeof TRACKING_FIELD;
export type TrackingField = (typeof TRACKING_FIELD)[TrackingColumn];
export type TrackingValues = Record<TrackingField, string | number | null>;
export const isTracking = (id: string): id is TrackingColumn => Object.hasOwn(TRACKING_FIELD, id);
export const NO_TRACKING: TrackingValues = { assigned_to: null, sent_on: null, next_follow_up_date: null, promise_date: null, promise_amount: null };

const STAGE_LABELS = { not_sent: 'Not sent', sent: 'Sent', following_up: 'Following up', promised: 'Promised', claimed: 'Payment claimed', closed: 'Cleared' };
const TAG_LABELS = { none: '', payment_received: 'Payment received', claim_unposted: 'Not in Tally yet', claim_mismatch: 'Check with a super admin' };
const FROM_TALLY = 'This comes from Tally and is changed there';
const WORKED_OUT = 'This is worked out from the other columns';
/** Left out of the sheet until someone adds them from Columns. */
export const HIDDEN_AT_FIRST = ['group', 'bill_date', 'original', 'band', 'tag'];

export function sheetColumns(custom: BillColumn[], client: ClientColumn[], people: Array<{ value: string; label: string }>, canManage: boolean, bands: Record<string, string> = bandLabels()): SheetColumn[] {
  const readOnly = canManage ? undefined : 'You can look at bills but not change them';
  const tally = (id: string, label: string, kind: CellKind, width: number, total = false): SheetColumn => ({ id, label, kind, width, total, locked: true, why: FROM_TALLY });
  const worked = (id: string, label: string, kind: CellKind, width: number, labels?: Record<string, string>): SheetColumn => ({ id, label, kind, width, labels, locked: true, why: WORKED_OUT });
  const edit = (id: string, label: string, kind: CellKind, width: number, over: Partial<SheetColumn> = {}): SheetColumn => ({ id, label, kind, width, locked: !canManage, why: readOnly, ...over });
  const choices = (o: string[]) => o.map((x) => ({ value: x, label: x }));
  const own: SheetColumn[] = [
    tally('client', 'Client', 'text', 230), tally('group', 'Group', 'text', 150), tally('bill', 'Bill', 'reference', 120),
    tally('bill_date', 'Bill date', 'date', 115), tally('due_date', 'Due date', 'date', 115), tally('original', 'Billed', 'amount', 115, true), tally('open', 'Open amount', 'amount', 125, true),
    worked('overdue', 'Days overdue', 'amount', 115), worked('band', 'Age', 'text', 120, bands), worked('stage', 'Stage', 'text', 130, STAGE_LABELS), worked('tag', 'From Tally', 'text', 150, TAG_LABELS),
    edit('person', 'Person', 'person', 150, { options: people }), edit('sent_on', 'Sent on', 'date', 115), edit('next_call', 'Next call', 'date', 115),
    edit('promise_date', 'Promised on', 'date', 120), edit('promise_amount', 'Promised amount', 'amount', 140, { total: true }),
    ...custom.filter((c) => !c.is_archived).map((c): SheetColumn => (c.formula
      ? { id: c.id, label: c.name, kind: 'amount', width: 130, total: true, locked: true, why: WORKED_OUT }
      : edit(c.id, c.name, c.kind, c.kind === 'text' ? 200 : 130, { total: c.kind === 'amount', options: c.kind === 'choice' ? choices(c.options) : c.kind === 'person' ? people : undefined }))),
  ];
  // A fact about the client may share its name with a column here; two headings alike would be unclear.
  const names = new Set(own.map((c) => c.label.toLowerCase()));
  return [
    ...own,
    ...client.map((c): SheetColumn => ({ id: `client:${c.id}`, label: names.has(c.name.toLowerCase()) ? `${c.name} (client)` : c.name, kind: c.kind, width: 140, locked: true, why: 'This is about the client and is changed on the trackers', options: c.kind === 'person' ? people : undefined })),
  ];
}

export { makeValueOf, usableInFormulas } from '@/lib/services/sheet/own-formula';

export interface SheetRow {
  id: string;
  ledgerGuid: string;
  reference: string;
  clientId: string;
  values: Record<string, CellValue>;
  /** For working the stage out again after an edit. */
  claimed: boolean;
  followedUp: boolean;
}
export const rowId = (ledgerGuid: string, reference: string) => `${ledgerGuid}~${reference}`;

export function buildSheetRows(input: {
  items: BillItem[]; followedUp: Set<string>;
  values: Array<{ ledgerGuid: string; reference: string; columnId: string; value: string }>;
  clientValues: Array<{ clientId: string; columnId: string; value: string }>;
  custom: BillColumn[]; client: ClientColumn[];
}): SheetRow[] {
  const kinds = new Map(input.custom.filter((c) => !c.formula).map((c) => [c.id, c.kind as CellKind]));
  const clientKinds = new Map(input.client.map((c) => [c.id, c.kind]));
  const own = new Map<string, Record<string, CellValue>>();
  for (const v of input.values) {
    const kind = kinds.get(v.columnId);
    if (kind) (own.get(rowId(v.ledgerGuid, v.reference)) ?? own.set(rowId(v.ledgerGuid, v.reference), {}).get(rowId(v.ledgerGuid, v.reference))!)[v.columnId] = fromStored(kind, v.value);
  }
  const about = new Map<string, Record<string, CellValue>>();
  for (const v of input.clientValues) {
    const kind = clientKinds.get(v.columnId);
    if (kind) (about.get(v.clientId) ?? about.set(v.clientId, {}).get(v.clientId)!)[`client:${v.columnId}`] = fromStored(kind, v.value);
  }
  return input.items.filter((i) => i.status === 'open').map((i) => {
    const id = rowId(i.ledgerGuid, i.reference);
    return {
      id, ledgerGuid: i.ledgerGuid, reference: i.reference, clientId: i.clientId, claimed: i.stage === 'claimed', followedUp: input.followedUp.has(id),
      values: {
        client: i.clientName, group: i.groupName, bill: i.reference, bill_date: i.billDate, due_date: i.dueDate, original: i.originalAmount, open: i.openAmount,
        overdue: Math.max(0, i.daysOverdue), band: i.bucket, stage: i.stage, tag: i.tag === 'none' ? null : i.tag,
        person: i.assignedTo, sent_on: i.sentOn, next_call: i.nextFollowUpDate, promise_date: i.promiseDate, promise_amount: i.promiseAmount,
        ...about.get(i.clientId), ...own.get(id),
      },
    };
  });
}

export function fromStored(kind: CellKind, value: string): CellValue {
  if (kind !== 'amount') return value;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** A row with new values, and its stage worked out again. */
export function withValues(row: SheetRow, changed: Record<string, CellValue>): SheetRow {
  const values = { ...row.values, ...changed };
  const text = (v: CellValue) => (v === null ? null : String(v));
  values.stage = row.claimed ? 'claimed' : deriveStage(
    { status: 'open', originalAmount: Number(values.original), openAmount: Number(values.open) },
    { sentOn: text(values.sent_on), followUps: row.followedUp ? 1 : 0, promiseDate: text(values.promise_date) }, [],
  );
  return { ...row, values };
}

// What an edit does -------------------------------------------------------------------------------

export interface SheetEvent {
  event_type: 'sent' | 'assign' | 'promise' | 'note'; occurred_on: string; channel?: string; promise_date?: string | null; promise_amount?: number | null; data: Record<string, unknown>;
}
export interface RowPlan {
  expected: { tracking: Partial<TrackingValues>; values: Record<string, string | null> };
  tracking: Partial<TrackingValues>;
  values: Record<string, string | null>;
  events: SheetEvent[];
}

const isDay = (v: CellValue): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);
const isId = (v: CellValue): v is string => typeof v === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
const isMoney = (v: CellValue): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e12;

/** Why a value does not fit one of the firm's own columns, or null. */
export function valueProblem(c: BillColumn | undefined, value: CellValue, people: Set<string>): string | null {
  if (!c || c.is_archived) return 'This column is no longer in the sheet. Refresh the page';
  if (c.formula) return WORKED_OUT;
  if (value === null) return null;
  switch (c.kind) {
    case 'amount': return isMoney(value) ? null : 'Enter an amount';
    case 'date': return isDay(value) ? null : 'Enter a date';
    case 'yesno': return value === 'Yes' || value === 'No' ? null : 'Choose Yes or No';
    case 'choice': return c.options.includes(String(value)) ? null : `"${value}" is no longer one of the choices`;
    case 'person': return isId(value) && people.has(value) ? null : 'Choose someone who works here';
    default: return typeof value === 'string' && value.trim() !== '' && value.length <= MAX_TEXT ? null : `Enter up to ${MAX_TEXT} characters`;
  }
}

/**
 * Everything one person changed on one bill in one go. Cells that cannot be saved are returned with the reason and the
 * others still go ahead. The order is fixed: person, sent, promise, next call, own columns. So a next call typed or
 * pasted together with "Sent on" wins over the one that sending a bill plans by itself.
 */
export function planRowEdit(input: {
  bill: BillRow; now: TrackingValues; edits: Edit[]; columns: BillColumn[]; eligible: Set<string>; people: Set<string>; today: string; editId: string; followUpDays?: number;
}): { plan: RowPlan | null; problems: CellProblem[] } {
  const { bill, now, today, editId } = input;
  const problems: CellProblem[] = [];
  const plan: RowPlan = { expected: { tracking: {}, values: {} }, tracking: {}, values: {}, events: [] };
  const edits = new Map(input.edits.map((e) => [e.columnId, e]));
  const refuse = (columnId: string, error: string) => { problems.push({ columnId, error }); };
  const past = (d: string) => daysBetween(today, d) < 0;
  const set = (column: TrackingColumn, value: string | number | null, seen: CellValue) => {
    plan.tracking[TRACKING_FIELD[column]] = value;
    plan.expected.tracking[TRACKING_FIELD[column]] = seen;
  };

  const person = edits.get('person');
  if (person) {
    if (person.value === null) refuse('person', 'Choose someone else. A bill cannot be left with nobody here');
    else if (!isId(person.value) || !input.eligible.has(person.value)) refuse('person', 'That person cannot be given this bill: they need access to manage billing for this client');
    else {
      set('person', person.value, person.seen);
      plan.events.push({ event_type: 'assign', occurred_on: today, data: { from: now.assigned_to, to: person.value } });
    }
  }

  const sent = edits.get('sent_on');
  if (sent) {
    if (sent.value === null) refuse('sent_on', 'A sent date cannot be cleared. Use undo, or type the right date');
    else if (!isDay(sent.value)) refuse('sent_on', 'Enter a date');
    else if (daysBetween(sent.value, today) < 0) refuse('sent_on', 'The date sent cannot be in the future');
    else if (daysBetween(bill.billDate, sent.value) < 0) refuse('sent_on', 'The bill cannot have been sent before its bill date');
    else {
      set('sent_on', sent.value, sent.seen);
      plan.events.push({ event_type: 'sent', occurred_on: sent.value, channel: 'other', data: {} });
      if (now.next_follow_up_date === null && !edits.has('next_call')) {
        const chase = chaseAfter(sent.value, input.followUpDays);
        set('next_call', past(chase) ? today : chase, null);
      }
    }
  }

  const date = edits.get('promise_date');
  const amount = edits.get('promise_amount');
  if (date || amount) {
    const to = date ? date.value : (now.promise_date as string | null);
    let dateOk = true;
    let amountOk = true;
    if (date && to !== null && !isDay(to)) { refuse('promise_date', 'Enter a date'); dateOk = false; }
    else if (date && to !== null && past(to as string)) { refuse('promise_date', 'The promised date cannot be in the past'); dateOk = false; }
    if (amount && amount.value !== null) {
      if (!isMoney(amount.value) || amount.value <= 0) { refuse('promise_amount', 'Enter an amount above zero'); amountOk = false; }
      else if (amount.value > bill.openAmount) { refuse('promise_amount', 'The promised amount cannot be more than what is still open on the bill'); amountOk = false; }
      else if (to === null || !dateOk) { refuse('promise_amount', 'Add the date the client promised to pay'); amountOk = false; }
    }
    const newDate = !!date && dateOk;
    const newAmount = !!amount && amountOk;
    if (newDate || newAmount) {
      const promiseDate = newDate ? (to as string | null) : (now.promise_date as string | null);
      const promiseAmount = promiseDate === null ? null : newAmount ? (amount!.value as number | null) : (now.promise_amount as number | null);
      if (newDate) set('promise_date', promiseDate, date!.seen);
      if (newAmount || promiseAmount !== now.promise_amount) set('promise_amount', promiseAmount, amount && newAmount ? amount.seen : now.promise_amount);
      plan.events.push(promiseDate === null
        ? { event_type: 'note', occurred_on: today, data: { field: 'promise', from: now.promise_date, to: null } }
        : { event_type: 'promise', occurred_on: today, promise_date: promiseDate, promise_amount: promiseAmount, data: {} });
    }
  }

  const next = edits.get('next_call');
  if (next) {
    if (next.value !== null && !isDay(next.value)) refuse('next_call', 'Enter a date');
    else if (next.value !== null && past(next.value)) refuse('next_call', 'The next call cannot be in the past');
    else {
      set('next_call', next.value, next.seen);
      plan.events.push({ event_type: 'note', occurred_on: today, data: { field: 'next_call', from: now.next_follow_up_date, to: next.value } });
    }
  }

  const byId = new Map(input.columns.map((c) => [c.id, c]));
  for (const e of edits.values()) {
    if (isTracking(e.columnId)) continue;
    const c = byId.get(e.columnId);
    const problem = c ? valueProblem(c, e.value, input.people) : 'This cell cannot be changed here';
    if (problem) { refuse(e.columnId, problem); continue; }
    plan.values[e.columnId] = e.value === null ? null : String(e.value);
    plan.expected.values[e.columnId] = e.seen === null ? null : String(e.seen);
  }

  const fields = Object.keys(plan.tracking) as TrackingField[];
  if (fields.length === 0 && Object.keys(plan.values).length === 0) return { plan: null, problems };
  // The first history entry remembers how the follow-up fields were, which is what undo puts back.
  if (plan.events.length > 0) {
    plan.events[0].data.edit = editId;
    plan.events[0].data.before = Object.fromEntries(fields.map((f) => [f, now[f]]));
    plan.events[0].data.after = { ...plan.tracking };
  }
  return { plan, problems };
}

/**
 * The same rules on a paste or a file before it is saved, so the preview can say what would be refused. Who may be given
 * a client's bills, and whether Tally has cleared one meanwhile, only the server knows; it checks everything again.
 */
export function checkPlanned<T extends { rowId: string; columnId: string; value: CellValue; error?: string }>(cells: T[], rows: SheetRow[], columns: BillColumn[], people: string[], today: string): T[] {
  const byRow = new Map<string, T[]>();
  for (const c of cells) if (!c.error) byRow.set(c.rowId, [...(byRow.get(c.rowId) ?? []), c]);
  const everyone = new Set(people);
  const why = new Map<string, string>();
  for (const r of rows) {
    const mine = byRow.get(r.id);
    if (!mine) continue;
    const v = r.values;
    const text = (x: CellValue) => (x === null || x === undefined ? null : String(x));
    const { problems } = planRowEdit({
      bill: { ledgerGuid: r.ledgerGuid, reference: r.reference, clientId: r.clientId, billDate: String(v.bill_date), dueDate: String(v.due_date), originalAmount: Number(v.original), openAmount: Number(v.open), status: 'open' },
      now: { assigned_to: text(v.person), sent_on: text(v.sent_on), next_follow_up_date: text(v.next_call), promise_date: text(v.promise_date), promise_amount: typeof v.promise_amount === 'number' ? v.promise_amount : null },
      edits: mine.map((c) => ({ columnId: c.columnId, seen: v[c.columnId] ?? null, value: c.value })), columns, eligible: everyone, people: everyone, today, editId: '',
    });
    for (const p of problems) why.set(`${r.id}|${p.columnId}`, p.error);
  }
  return cells.map((c) => { const error = c.error ?? why.get(`${c.rowId}|${c.columnId}`); return error ? { ...c, error } : c; });
}

/** One plain line for a history entry made in the sheet, or null for every other kind. */
export function describeSheetEvent(e: { eventType: string; promiseDate: string | null; promiseAmount: number | null; data: Record<string, unknown> }): string | null {
  const day = (v: unknown) => (typeof v === 'string' ? formatDateIST(v) : 'blank');
  if (e.eventType === 'promise' && e.promiseDate) return `Promised to pay${e.promiseAmount ? ` ${showAmount(e.promiseAmount)}` : ''} by ${formatDateIST(e.promiseDate)}`;
  if (e.eventType !== 'note') return null;
  if (e.data.field === 'next_call') return `Next call changed from ${day(e.data.from)} to ${day(e.data.to)}`;
  if (e.data.field === 'promise') return `Promise for ${day(e.data.from)} removed`;
  if (e.data.undo === 'sheet') return 'Undone: a change made in the sheet';
  return null;
}
