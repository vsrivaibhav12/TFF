import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canGroupBy, fitWidths, fromLayout, sortBy, toLayout, type ListColumn } from '../lib/services/list-layout';
import { arrange, filterText, tally, type Filter } from '../lib/services/sheet/arrange';
import { normalizeLayout } from '../lib/services/saved-views';
import { dropEdit, shownStatus, taskListRows, undoOf, type ListTask } from '../lib/services/task-list';

const cols: ListColumn[] = [
  { id: 'name', label: 'Name', kind: 'text', width: 100, fixed: true, grow: true },
  { id: 'stage', label: 'Stage', kind: 'choice', width: 80, options: [{ value: 'z', label: 'New' }, { value: 'a', label: 'Done' }] },
  { id: 'due', label: 'Due', kind: 'date', width: 80 },
  { id: 'sum', label: 'Sum', kind: 'amount', width: 60, total: true, off: true },
];
const rows = [
  { id: '1', name: 'Birch', stage: 'a', due: '2026-12-02', sum: 5 },
  { id: '2', name: 'Alder', stage: 'z', due: '2026-12-01', sum: 0.1 },
  { id: '3', name: 'Cedar', stage: 'a', due: null, sum: 0.2 },
  { id: '4', name: 'Alder', stage: 'a', due: '2026-12-02', sum: null },
] as Array<{ id: string } & Record<string, string | number | null>>;
const at = (r: { id: string }, c: string) => (r as Record<string, any>)[c];
type Row = (typeof rows)[number];
const run = (over: Partial<Omit<Parameters<typeof arrange<Row>>[0], 'valueOf' | 'orderOf'>>) => arrange<Row>({ rows, columns: cols.map((c) => ({ ...c, locked: false })), valueOf: at, orderOf: at, search: '', searchIn: ['name'], filters: [], sort: null, groupBy: null, ...over });
const ids = (over: Parameters<typeof run>[0]) => run(over).rows.map((r) => r.id);

test('ticked values and ranges narrow a list; an unfinished one hides nothing', () => {
  const f = (x: Partial<Filter>): Filter[] => [{ columnId: 'stage', op: 'any', value: '', ...x }];
  assert.deepEqual(ids({ filters: f({ values: ['New'] }) }), ['2']);
  assert.equal(ids({ filters: f({ values: [] }) }).length, 4);
  assert.deepEqual(ids({ filters: f({ columnId: 'due', values: [''] }) }), ['3']);
  assert.deepEqual(ids({ filters: f({ columnId: 'sum', op: 'between', values: ['0.2', '5'] }) }), ['1', '3']);
  assert.deepEqual(ids({ filters: f({ columnId: 'due', op: 'between', values: ['02/12/2026', ''] }) }), ['1', '4']);
  assert.equal(ids({ filters: f({ columnId: 'due', op: 'between', values: ['', ''] }) }).length, 4);
});
test('a second sort settles ties, and blanks stay last either way', () => {
  assert.deepEqual(ids({ sort: { columnId: 'name', dir: 'asc' }, then: { columnId: 'stage', dir: 'desc' } }), ['2', '4', '1', '3']);
  assert.deepEqual(ids({ sort: { columnId: 'due', dir: 'desc' } }).at(-1), '3');
});
test('days group latest first unless sorted the other way; choices keep the order they are listed in', () => {
  const days = (dir?: 'asc' | 'desc') => run({ groupBy: 'due', sort: dir ? { columnId: 'due', dir } : null }).groups!.map((g) => g.key);
  assert.deepEqual(days(), ['2026-12-02', '2026-12-01', '']);
  assert.deepEqual(days('asc'), ['2026-12-01', '2026-12-02', '']);
  const g = run({ groupBy: 'stage' }).groups!;
  assert.deepEqual(g.map((x) => [x.label, x.rows.length, x.totals.sum]), [['New', 1, 0.1], ['Done', 3, 5.2]]);
});
test('the values to tick come with their counts, blanks last, and a filter reads as words', () => {
  const valueOf = (r: (typeof rows)[number], c: string) => r[c];
  assert.deepEqual(tally(rows, { ...cols[1], locked: false }, valueOf), [{ text: 'New', count: 1 }, { text: 'Done', count: 3 }]);
  assert.deepEqual(tally(rows, { ...cols[2], locked: false }, valueOf).map((t) => t.count), [1, 2, 1]);
  assert.equal(filterText(cols[1], { columnId: 'stage', op: 'any', value: '', values: ['New', '', 'Done'] }), 'Stage: New, blank and 1 more');
});
test('a layout survives being saved, and an old one from before lists could sort still opens', () => {
  const start = { sort: { columnId: 'due', dir: 'asc' as const } };
  const mine = { ...toLayout({ order: [], visible: {} }, cols, start), widths: { name: 240 }, groupBy: 'stage', then: { columnId: 'name', dir: 'desc' as const }, order: ['stage', 'name', 'due', 'sum'] };
  assert.deepEqual(toLayout(normalizeLayout(JSON.parse(JSON.stringify(fromLayout(mine, cols)))), cols, start), mine);
  const old = toLayout({ order: ['select', 'stage', 'name', 'actions'], visible: { stage: false, name: false } }, cols, start);
  assert.deepEqual([old.order, old.hidden, old.sort], [['stage', 'name'], ['stage', 'sum'], start.sort]);
  const gone = toLayout({ order: [], visible: {}, list: { widths: {}, sort: null, then: null, filters: [{ columnId: 'gone', op: 'has', value: 'x' }], groupBy: 'gone', frozen: 0 } }, cols);
  assert.deepEqual([gone.filters, gone.groupBy], [[], null]);
});
test('headings flip the sort, Shift adds a second one, and spare room goes to the columns that grow', () => {
  const one = sortBy({ sort: null, then: null }, 'name', false);
  assert.equal(sortBy(one, 'name', false).sort!.dir, 'desc');
  assert.deepEqual(sortBy(one, 'due', true), { sort: { columnId: 'name', dir: 'asc' }, then: { columnId: 'due', dir: 'asc' } });
  assert.deepEqual(fitWidths(cols, {}, 400), [180, 80, 80, 60]);
  assert.deepEqual(fitWidths(cols, { name: 90 }, 400), [90, 80, 80, 60]);
  assert.deepEqual(cols.map(canGroupBy), [true, true, false, false]);
});

const task = (over: Partial<ListTask> = {}): ListTask => ({ id: 't', task_number: null, title: 'Return', status: 'pending', priority: 'medium', due_date: null, assigned_to: 'ann', ...over });
test('dropping a task sends one checked change, or says why it cannot', () => {
  assert.deepEqual(dropEdit(task(), { columnId: 'owner', value: 'bob' }), { edit: { columnId: 'person', seen: 'ann', value: 'bob' } });
  assert.deepEqual(dropEdit(task(), { columnId: 'status', value: 'in_progress' }), { edit: { columnId: 'status', seen: 'pending', value: 'in_progress' } });
  assert.ok('problem' in dropEdit(task(), { columnId: 'status', value: 'pending' }));
  assert.ok('problem' in dropEdit(task({ is_stuck: true }), { columnId: 'status', value: 'completed' }));
});
test('undo puts back only what was saved, and never reopens a finished task', () => {
  const e = (columnId: string, value: string) => ({ columnId, seen: 'old', value });
  const sent = [{ id: 'a', edits: [e('person', 'bob')] }, { id: 'b', edits: [e('person', 'bob')] }, { id: 'c', edits: [e('status', 'completed')] }, { id: 'd', edits: [e('person', 'bob')] }];
  const answer = (id: string, over = {}): any => ({ id, now: { person: 'bob', status: 'completed' }, clashed: [], problems: [], ...over });
  assert.deepEqual(undoOf(sent, [answer('a'), answer('b', { clashed: ['person'] }), answer('c')]), [{ id: 'a', edits: [{ columnId: 'person', seen: 'bob', value: 'old' }] }]);
});
test('what needs attention shows before the plain status, and periods sort by when they end', () => {
  assert.deepEqual([shownStatus(task({ is_stuck: true })), shownStatus(task({ is_blocked_on_client: true })), shownStatus(task({ status: 'completed', verification_status: 'pending' })), shownStatus(task({ status: 'completed', is_stuck: true }))], ['stuck', 'waiting', 'to_check', 'completed']);
  const at = (period_month: number) => taskListRows([task({ period_year: 2026, period_month })])[0].sorts!.period as number;
  assert.ok(at(9) < at(10));
});
