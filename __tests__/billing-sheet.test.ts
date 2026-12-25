import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildSheetRows, checkPlanned, describeSheetEvent, NO_TRACKING, planRowEdit, sheetColumns, withValues, type BillColumn, type Edit, type TrackingValues } from '../lib/services/billing-sheet';
import { makeBillingSheetService, type SaveReply } from '../lib/services/billing-sheet-service';
import { BILLING_LAYOUT, normalizeSheetLayout } from '../lib/services/billing-sheet-layout';
import { BILL_IMPORT } from '../lib/services/billing-sheet-import';
import { guessColumns, planFile } from '../lib/services/sheet/import';
import { emptyLayout, placeColumns } from '../lib/services/sheet/layout';
import { mergeRows } from '../lib/services/sheet/rows';

const TODAY = '2026-12-25';
const ASHA = '00000000-0000-4000-8000-000000000001';
const RAVI = '00000000-0000-4000-8000-000000000002';
const REMARK = '00000000-0000-4000-8000-00000000000a';
const LIST = '00000000-0000-4000-8000-00000000000b';
const CALC = '00000000-0000-4000-8000-00000000000c';
const EDIT = '00000000-0000-4000-8000-0000000000ee';
const columns: BillColumn[] = [
  { id: REMARK, name: 'Remark', kind: 'text', options: [], formula: null, is_archived: false },
  { id: LIST, name: 'Mood', kind: 'choice', options: ['Good', 'Bad'], formula: null, is_archived: false },
  { id: CALC, name: 'Interest', kind: 'amount', options: [], formula: '[#open]*0.1', is_archived: false },
];
const bill = (over: object = {}): any => ({ ledgerGuid: 'L1', reference: 'B1', clientId: 'c1', clientName: 'Sample', billDate: '2026-12-01', dueDate: '2026-12-10', originalAmount: 1000, openAmount: 800, status: 'open', ...over });
const plan = (edits: Edit[], now: Partial<TrackingValues> = {}, over: object = {}) => planRowEdit({
  bill: bill(), now: { ...NO_TRACKING, ...now }, edits, columns, eligible: new Set([ASHA]), people: new Set([ASHA, RAVI]), today: TODAY, editId: EDIT, ...over,
});
const e = (columnId: string, value: any, seen: any = null): Edit => ({ columnId, value, seen });

describe('what an edit may do', () => {
  it('sent on plans the next call a week later, never in the past, and never over a typed one', () => {
    assert.deepEqual(plan([e('sent_on', '2026-12-24')]).plan!.tracking, { sent_on: '2026-12-24', next_follow_up_date: '2026-12-31' });
    assert.equal(plan([e('sent_on', '2026-12-02')]).plan!.tracking.next_follow_up_date, TODAY);
    assert.equal(plan([e('sent_on', '2026-12-24'), e('next_call', '2026-12-28')]).plan!.tracking.next_follow_up_date, '2026-12-28');
    assert.deepEqual(plan([e('sent_on', '2026-12-24')], { next_follow_up_date: '2026-12-26' }).plan!.tracking, { sent_on: '2026-12-24' });
  });
  it('refuses what the Billing buttons refuse, and says why', () => {
    for (const [x, m] of [[e('sent_on', '2026-12-26'), /future/], [e('sent_on', '2026-11-30'), /before its bill date/], [e('sent_on', null), /cannot be cleared/], [e('person', RAVI), /cannot be given/], [e('person', null), /someone else/],
      [e('next_call', '2026-12-24'), /past/], [e('promise_date', '2026-12-01'), /past/], [e('promise_amount', 100), /Add the date/], [e('open', 5), /cannot be changed/], [e('client', 'x'), /cannot be changed/],
      [e(CALC, 5), /worked out/], [e(LIST, 'Fine'), /no longer one/], [e('sent_on', '2026-02-31'), /Enter a date/]] as const) {
      const r = plan([x]);
      assert.equal(r.plan, null, x.columnId);
      assert.match(r.problems[0].error, m);
    }
    assert.match(plan([e('promise_amount', 801), e('promise_date', '2026-12-30')]).problems[0].error, /more than what is still open/);
  });
  it('a wrong cell does not stop the right ones on the same bill', () => {
    const r = plan([e('next_call', '2026-12-01'), e(REMARK, 'hello')]);
    assert.deepEqual([r.plan!.values, r.problems.map((p) => p.columnId)], [{ [REMARK]: 'hello' }, ['next_call']]);
    const bad = plan([e('promise_date', '2026-12-01'), e('promise_amount', 100)]);
    assert.equal(bad.plan, null);
    assert.equal(bad.problems.length, 2);
  });
  it('a promise is one thing: clearing the date clears the amount', () => {
    const now = { promise_date: '2026-12-30', promise_amount: 500 };
    const cleared = plan([e('promise_date', null, '2026-12-30')], now).plan!;
    assert.deepEqual(cleared.tracking, { promise_date: null, promise_amount: null });
    assert.deepEqual(cleared.expected.tracking, { promise_date: '2026-12-30', promise_amount: 500 });
    assert.deepEqual(plan([e('promise_amount', null, 500)], now).plan!.tracking, { promise_amount: null });
    assert.deepEqual(plan([e('promise_date', '2027-01-02', '2026-12-30')], now).plan!.events[0].promise_amount, 500);
  });
  it('only edited cells are compared with what the person saw', () => {
    const p = plan([e(REMARK, 'x', 'old')], { next_follow_up_date: '2026-12-29' }).plan!;
    assert.deepEqual(p.expected, { tracking: {}, values: { [REMARK]: 'old' } });
    assert.equal(p.events.length, 0);
  });
  it('the first history entry remembers what undo puts back', () => {
    const p = plan([e('person', ASHA, RAVI), e('next_call', '2026-12-30')], { assigned_to: RAVI }).plan!;
    assert.deepEqual(p.events.map((x) => x.event_type), ['assign', 'note']);
    assert.deepEqual([p.events[0].data.edit, p.events[0].data.before, p.events[0].data.after], [EDIT, { assigned_to: RAVI, next_follow_up_date: null }, { assigned_to: ASHA, next_follow_up_date: '2026-12-30' }]);
    assert.equal(describeSheetEvent({ eventType: 'sent', promiseDate: null, promiseAmount: null, data: {} }), null);
  });
});

function service(over: Record<string, any> = {}) {
  const saved: any[] = [];
  const repo: any = {
    getBill: async (g: string, r: string) => bill({ ledgerGuid: g, reference: r }), getTracking: async () => null, listEligibleAssignees: async () => [{ userId: ASHA }],
    listBillColumns: async () => columns, listPeopleIds: async () => [ASHA], findSheetEdit: async () => null,
    saveBillRow: async (_g: string, r: string, p: any): Promise<SaveReply> => { saved.push([r, p]); return { status: 'saved' }; }, ...over,
  };
  return { saved, s: makeBillingSheetService({ repo, today: () => TODAY, newId: () => EDIT }) };
}
const row = (reference: string, ...edits: Edit[]) => ({ ledgerGuid: 'L1', reference, edits });

describe('saving and undoing', () => {
  it('one bill failing does not stop the others, and nothing technical is shown', async () => {
    const { s, saved } = service({ getBill: async (_g: string, r: string) => { if (r === 'gone') return null; if (r === 'done') return bill({ status: 'cleared' }); if (r === 'boom') throw new Error('secret detail'); return bill({ reference: r }); } });
    const out = await s.saveRows(['gone', 'done', 'boom', 'B1'].map((r) => row(r, e(REMARK, 'x'))));
    assert.deepEqual(out.map((o) => o.status), ['refused', 'refused', 'refused', 'saved']);
    assert.match(out[1].problems[0].error, /cleared in Tally/);
    assert.equal(out[2].problems[0].error, 'Could not save. Try again');
    assert.equal(saved.length, 1);
  });
  it('tells the sheet every cell that changed, the planned next call too', async () => {
    const [o] = await service().s.saveRows([row('B1', e('sent_on', '2026-12-24'), e(REMARK, 'x'))]);
    assert.deepEqual(o.now, { sent_on: '2026-12-24', next_call: '2026-12-31', [REMARK]: 'x' });
    assert.deepEqual([o.editId, o.tracking], [EDIT, true]);
  });
  it('a clash saves nothing and shows what is there now, for the edited own columns only', async () => {
    const { s } = service({ saveBillRow: async () => ({ status: 'clash', tracking: { ...NO_TRACKING, sent_on: '2026-12-03' }, values: { [REMARK]: 'theirs', [LIST]: 'Good' }, by: RAVI }) });
    const [o] = await s.saveRows([row('B1', e(REMARK, 'mine'))]);
    assert.equal(o.status, 'clash');
    assert.equal(o.by, RAVI);
    assert.equal(o.now[REMARK], 'theirs');
    assert.equal(o.now.sent_on, '2026-12-03');
    assert.equal(LIST in o.now, false);
  });
  it('looks up who may hold bills once for each client, and refuses the same bill twice', async () => {
    let n = 0;
    const { s } = service({ listEligibleAssignees: async () => { n += 1; return [{ userId: ASHA }]; } });
    await s.saveRows(['1', '2', '3'].map((r) => row(r, e('person', ASHA))));
    assert.equal(n, 1);
    await assert.rejects(s.saveRows([row('1', e(REMARK, 'a')), row('1', e(REMARK, 'b'))]), /twice/);
  });
  it('undo uses what the history says, never the browser, and only the person who made the change', async () => {
    const asked: any[] = [];
    const { s, saved } = service({ findSheetEdit: async (...a: any[]) => { asked.push(a); return a[3] === ASHA ? { before: { assigned_to: null, next_follow_up_date: '2026-01-01' }, after: { assigned_to: ASHA, next_follow_up_date: '2026-12-30' } } : null; } });
    const undo = { ledgerGuid: 'L1', reference: 'B1', editId: EDIT, tracking: true, values: [e(REMARK, null, 'x')] };
    const [o] = await s.undoRows({ id: ASHA }, [undo]);
    assert.deepEqual(o.now, { person: null, next_call: '2026-01-01', [REMARK]: null });
    assert.deepEqual(saved[0][1].expected, { tracking: { assigned_to: ASHA, next_follow_up_date: '2026-12-30' }, values: { [REMARK]: 'x' } });
    const [no] = await s.undoRows({ id: RAVI }, [undo]);
    assert.match(no.problems[0].error, /no longer be undone/);
    assert.equal(saved.length, 1);
  });
  it('says what is missing before the database update', async () => {
    await assert.rejects(service({ listBillColumns: async () => null }).s.saveRows([row('B1', e(REMARK, 'x'))]), /database update/);
  });
});

const item = (over: object = {}): any => ({ ledgerGuid: 'L1', reference: 'B1', clientId: 'c1', clientName: 'Sample One', groupName: 'Office', billDate: '2026-12-01', dueDate: '2026-12-10', originalAmount: 1000, openAmount: 800, daysOverdue: 15, bucket: '1-30', stage: 'not_sent', tag: 'none', status: 'open', assignedTo: null, sentOn: null, nextFollowUpDate: null, promiseDate: null, promiseAmount: null, ...over });
const rowsOf = (items: any[], values: any[] = []) => buildSheetRows({ items, followedUp: new Set(), values, clientValues: [{ clientId: 'c1', columnId: 'f1', value: '250' }], custom: columns, client: [{ id: 'f1', name: 'Turnover', kind: 'amount', options: [] }] });

describe('fresh rows arriving while someone works', () => {
  const [r] = rowsOf([item({ nextFollowUpDate: '2026-12-26' })]);
  const saved = (at: number) => new Map([[r.id, { savedAt: at, now: { next_call: '2026-12-30' } }]]);
  it('a read older than a save does not bring the old value back; a newer one wins', () => {
    assert.equal(mergeRows([r], 10_000, saved(9_500), new Map(), withValues).base[0].values.next_call, '2026-12-30');
    assert.equal(mergeRows([r], 10_000, saved(12_000), new Map(), withValues).base[0].values.next_call, '2026-12-30');
    assert.equal(mergeRows([r], 20_000, saved(12_000), new Map(), withValues).base[0].values.next_call, '2026-12-26');
  });
  it('an edit on its way stays on screen but is not taken for what the server has', () => {
    const m = mergeRows([r], 1, new Map(), new Map([[r.id, { sent_on: TODAY }]]), withValues);
    assert.deepEqual([m.shown[0].values.sent_on, m.shown[0].values.stage, m.base[0].values.sent_on], [TODAY, 'sent', null]);
  });
});

describe('the preview', () => {
  it('says beforehand what the server would refuse, and leaves the rest alone', () => {
    const rows = rowsOf([item(), item({ reference: 'B2' })]);
    const cells = [['L1~B1', 'next_call', '2026-01-01'], ['L1~B1', REMARK, 'ok'], ['L1~B2', 'promise_amount', 50], ['L1~B2', 'promise_date', '2026-12-30']].map(([rowId, columnId, value]) => ({ rowId: String(rowId), columnId: String(columnId), value: value as any }));
    const out = checkPlanned([...cells, { rowId: 'L1~B1', columnId: 'open', value: null, error: 'from Tally' }], rows, columns, [ASHA], TODAY);
    assert.deepEqual(out.map((c: any) => !!c.error), [true, false, false, false, true]);
  });
});

describe('rows, columns and layout', () => {
  it('Tally columns are locked for everybody, the rest for people who may only look', () => {
    const locked = (manage: boolean) => sheetColumns(columns, [], [], manage).filter((c) => !c.locked).map((c) => c.id);
    assert.deepEqual(locked(true), ['person', 'sent_on', 'next_call', 'promise_date', 'promise_amount', REMARK, LIST]);
    assert.deepEqual(locked(false), []);
  });
  it('cleared bills are left out; own and client values land on the right row', () => {
    const rows = rowsOf([item(), item({ reference: 'B2', status: 'cleared' })], [{ ledgerGuid: 'L1', reference: 'B1', columnId: REMARK, value: 'hi' }, { ledgerGuid: 'L9', reference: 'B1', columnId: REMARK, value: 'other' }]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].values[REMARK], 'hi');
    assert.equal(rows[0].values['client:f1'], 250);
  });
  it('the stage follows an edit, except where a payment is claimed', () => {
    const [r] = rowsOf([item()]);
    assert.equal(withValues(r, { sent_on: TODAY }).values.stage, 'sent');
    assert.equal(withValues(r, { sent_on: TODAY, promise_date: '2026-12-30' }).values.stage, 'promised');
    assert.equal(withValues({ ...r, claimed: true }, { sent_on: TODAY }).values.stage, 'claimed');
  });
  it('a saved layout is cleaned, keeps custom columns, and new columns still appear', () => {
    const l = normalizeSheetLayout({ order: ['bill', REMARK, 'bill', 5, '<x>'], hidden: ['client'], widths: { bill: 9999, x: 'wide' }, frozen: 99, sort: { columnId: 'open', dir: 'up' }, filters: [{ columnId: 'open', op: 'drop' }, { columnId: 'open', op: 'above', value: 5 }], groupBy: 'reference' });
    assert.deepEqual(l, { order: ['bill', REMARK], hidden: ['client'], widths: { bill: 600 }, frozen: 5, sort: { columnId: 'open', dir: 'asc' }, filters: [{ columnId: 'open', op: 'above', value: '5' }], groupBy: null });
    const c = placeColumns(sheetColumns(columns, [{ id: 'f1', name: 'Turnover', kind: 'amount', options: [] }], [], true), l, BILLING_LAYOUT);
    assert.deepEqual(c.slice(0, 2).map((x) => x.id), ['bill', REMARK]);
    assert.equal(c.find((x) => x.id === LIST)!.hidden, false);
    assert.equal(c.find((x) => x.id === 'client:f1')!.hidden, true);
    assert.deepEqual(normalizeSheetLayout(null), emptyLayout(BILLING_LAYOUT));
  });
});

describe('bringing in an Excel file', () => {
  const cols = sheetColumns(columns, [], [{ value: ASHA, label: 'Asha Sample' }], true);
  const rows = rowsOf([item(), item({ ledgerGuid: 'L2', clientId: 'c2', clientName: 'Sample Two' }), item({ reference: 'B7' })]);
  const valueOf = (r: any, c: string) => r.values[c] ?? null;
  it('finds columns by name and never uses one twice', () => {
    assert.deepEqual(guessColumns(['Invoice No', 'Party Name', 'remark', 'Remark', 'Other'], cols, BILL_IMPORT), ['bill', 'client', REMARK, '', '']);
  });
  it('never guesses a bill: unknown, doubtful and repeated lines are listed, and blanks change nothing', () => {
    const p = planFile({ rules: BILL_IMPORT, rows, columns: cols, valueOf, mapping: ['bill', 'client', REMARK, 'open'], lines: [['B1', 'sample two', 'hi', ''], ['B1', '', 'x', ''], ['B7', '', '', '800'], ['b7', '', 'again', ''], ['ZZ', '', 'x', ''], ['', '', 'x', ''], ['', '', '', '']] });
    assert.deepEqual(p.cells.map((c) => [c.rowId, c.value]), [['L2~B1', 'hi']]);
    assert.equal(p.same, 1);
    assert.deepEqual(p.skipped.map((s) => s.line), [3, 5, 6, 7]);
    const locked = planFile({ rules: BILL_IMPORT, rows, columns: cols, valueOf, mapping: ['bill', 'open'], lines: [['B7', '5']] });
    assert.match(locked.cells[0].error!, /Tally/);
  });
});
