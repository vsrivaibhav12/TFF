import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ServiceError } from '@/lib/actions/result';
import { buildClientRows, CLIENT_FIELD, clientColumns, sheetYears } from '@/lib/services/client-sheet';
import { makeClientSheetService, type ClientSheetDeps } from '@/lib/services/client-sheet-service';
import { ownId, readOwnId } from '@/lib/services/sheet/library';
import { lockOf } from '@/lib/services/sheet/rows';
import { buildTaskRows, taskColumns, taskFieldProblem, type SheetTask } from '@/lib/services/task-sheet';
import { makeTaskSheetService, type Task, type TaskSheetDeps } from '@/lib/services/task-sheet-service';
import type { TrackerColumn } from '@/lib/services/tracker-rules';

const COL = '11111111-1111-4111-8111-111111111111', COL2 = '22222222-2222-4222-8222-222222222222';
const column = (over: Partial<TrackerColumn> = {}) => ({ id: COL, name: 'Papers', kind: 'text', scope: 'job', options: [], is_archived: false, task_field: null, ...over }) as TrackerColumn;
const T: Task = { id: 't1', title: 'GSTR-1', status: 'in_progress', priority: 'medium', due_date: '2026-12-11', assigned_to: 'u1', sub_service_id: 's1', arn_reference: null, bill_reference: null, bill_amount: null, assignees: [{ id: 'u1' }] };
const ALL = { edit: true, assign: true, complete: true };
const ME = { id: 'me', isAdmin: false };

function tasks(over: Partial<Task> = {}, deps: Partial<TaskSheetDeps> = {}) {
  const log: string[] = [];
  const told: Array<{ userId: string }> = [];
  const svc = makeTaskSheetService({
    getTask: async (id) => (id === 'gone' ? null : { ...T, id, ...over }), listColumns: async () => [column(), column({ id: COL2, name: 'Fees', kind: 'amount' })], trackerColumns: async () => new Set([COL2]),
    listValues: async () => [], listPeopleIds: async () => ['u1', 'u2', 'me'],
    update: async (_id, f) => { log.push(`update ${JSON.stringify(f)}`); }, setPerson: async (_i, u) => { log.push(`person ${u}`); }, setStatus: async (_i, s) => { log.push(`status ${s}`); },
    saveValue: async (_i, _c, v) => { log.push(`own ${v}`); }, saveTrackerValue: async (_i, _c, v) => { log.push(`tracker ${v}`); },
    activity: async () => undefined, auditClosed: async (t) => { if (t.status === 'completed') log.push('audit'); }, auditAssign: async () => undefined, tell: async (g) => { told.push(...g); }, ...deps,
  });
  return { svc, log, told };
}
const e = (columnId: string, seen: string | number | null, value: string | number | null) => ({ columnId, seen, value });

describe('saving the tasks sheet', () => {
  it('writes the fields in one go and the status last', async () => {
    const { svc, log } = tasks();
    const [r] = await svc.saveRows(ME, ALL, [{ id: 't1', edits: [e('status', 'in_progress', 'completed'), e('bill_ref', null, 'B-1'), e('title', 'GSTR-1', ' GSTR-1 Nov ')] }]);
    assert.deepEqual(log, ['update {"bill_reference":"B-1","title":"GSTR-1 Nov"}', 'status completed']);
    assert.deepEqual([r.problems, r.clashed, r.now], [[], [], { bill_ref: 'B-1', title: 'GSTR-1 Nov', status: 'completed' }]);
  });
  it('never writes over a newer value, and still saves the rest', async () => {
    const { svc, log } = tasks({ priority: 'urgent' });
    const [r] = await svc.saveRows(ME, ALL, [{ id: 't1', edits: [e('priority', 'medium', 'low'), e('arn', null, 'A1')] }]);
    assert.deepEqual([r.clashed, r.now], [['priority'], { priority: 'urgent', arn: 'A1' }]);
    assert.deepEqual(log, ['update {"arn_reference":"A1"}']);
  });
  it('needs the permission for each kind of change', async () => {
    const { svc, log } = tasks();
    const [r] = await svc.saveRows(ME, { edit: false, assign: false, complete: false }, [{ id: 't1', edits: [e('title', 'GSTR-1', 'New'), e('person', 'u1', 'u2'), e('status', 'in_progress', 'pending'), e(ownId({ id: COL }), null, 'x')] }]);
    assert.equal(r.problems.length, 4);
    assert.deepEqual(log, []);
  });
  it('leaves a finished task to admins, records what they correct, and never reopens it', async () => {
    const team = tasks({ status: 'completed' });
    const [a] = await team.svc.saveRows(ME, ALL, [{ id: 't1', edits: [e('title', 'GSTR-1', 'New')] }]);
    assert.equal(a.problems.length, 1); assert.deepEqual(team.log, []);
    const admin = tasks({ status: 'completed' });
    const [b] = await admin.svc.saveRows({ id: 'me', isAdmin: true }, ALL, [{ id: 't1', edits: [e('title', 'GSTR-1', 'New'), e('status', 'completed', 'in_progress')] }]);
    assert.deepEqual(admin.log, ['update {"title":"New"}', 'audit']);
    assert.match(b.problems[0].error, /reopen/);
  });
  it('sends one notice for many tasks and none for yourself', async () => {
    const { svc, told } = tasks();
    await svc.saveRows(ME, ALL, [{ id: 't1', edits: [e('person', 'u1', 'u2')] }, { id: 't2', edits: [e('person', 'u1', 'u2')] }, { id: 't3', edits: [e('person', 'u1', 'me')] }]);
    assert.deepEqual(told.map((t) => t.userId), ['u2', 'u2']);
  });
  it('does not change people when several are on the task, or to someone who left', async () => {
    const several = tasks({ assignees: [{ id: 'u1' }, { id: 'u2' }] });
    assert.match((await several.svc.saveRows(ME, ALL, [{ id: 't1', edits: [e('person', 'u1', 'u2')] }]))[0].problems[0].error, /Several people/);
    assert.match((await tasks().svc.saveRows(ME, ALL, [{ id: 't1', edits: [e('person', 'u1', 'left')] }]))[0].problems[0].error, /works here/);
  });
  it('sends a column of the service tracker through its rules, and passes on a refusal', async () => {
    const { svc, log } = tasks({}, { saveTrackerValue: async () => { throw new ServiceError('Sign off Prepared first'); } });
    const [r] = await svc.saveRows(ME, ALL, [{ id: 't1', edits: [e(ownId({ id: COL }), null, 'here'), e(ownId({ id: COL2 }), null, 500)] }]);
    assert.deepEqual(log, ['own here']);
    assert.deepEqual(r.problems, [{ columnId: ownId({ id: COL2 }), error: 'Sign off Prepared first' }]);
  });
  it('one row that fails does not stop the others, and a raw error is not shown', async () => {
    const { svc } = tasks({}, { update: async () => { throw new Error('duplicate key value violates'); } });
    const [gone, bad] = await svc.saveRows(ME, ALL, [{ id: 'gone', edits: [e('title', 'x', 'yy')] }, { id: 't1', edits: [e('title', 'GSTR-1', 'yy')] }]);
    assert.match(gone.problems[0].error, /not found/); assert.equal(bad.problems[0].error, 'Could not save. Try again');
  });
  it('refuses a cell that is only shown, and the same row twice', async () => {
    const { svc } = tasks();
    const [r] = await svc.saveRows(ME, ALL, [{ id: 't1', edits: [e('client', null, 'Other')] }]);
    assert.equal(r.now.client, undefined);
    assert.equal(r.problems.length, 1);
    await assert.rejects(svc.saveRows(ME, ALL, [{ id: 't1', edits: [e('title', 'a', 'bb')] }, { id: 't1', edits: [e('title', 'a', 'cc')] }]), /twice/);
  });
});

describe('the tasks sheet', () => {
  const task: SheetTask = { ...T, task_number: 'T-1', completed_date: null, period_key: '2026-11', period_year: 2026, period_month: 11, period_quarter: null, also: [], is_blocked_on_client: false, client: 'Example Traders', service: 'GST', gst: '' };
  it('locks cells by row, whatever the column allows', () => {
    const cols = taskColumns([], [], ALL);
    const col = (id: string) => cols.find((c) => c.id === id)!;
    const [open, shared, done] = buildTaskRows([task, { ...task, id: 't2', also: ['u2'] }, { ...task, id: 't3', status: 'completed' }], [], [], new Map([['u2', 'Asha']]), false);
    assert.equal(lockOf(open, col('person')), null);
    assert.match(lockOf(shared, col('person'))!, /Several/); assert.equal(shared.values.also, 'Asha');
    assert.match(lockOf(done, col('title'))!, /Only an admin/);
    assert.notEqual(lockOf(open, col('client')), null);
  });
  it('shows own columns once, without the ones that repeat a field of the task', () => {
    const cols = taskColumns([column({ name: 'Due' }), column({ id: COL2, name: 'ARN', task_field: 'arn_reference' } as Partial<TrackerColumn>)], [], ALL);
    assert.deepEqual(cols.filter((c) => readOwnId(c.id)).map((c) => c.label), ['Due (own)']);
  });
  it('checks the task fields', () => {
    assert.equal(taskFieldProblem('title', 'a') === null, false);
    assert.equal(taskFieldProblem('bill_amount', -1) === null, false);
    assert.equal(taskFieldProblem('due', null), null);
  });
});

describe('the clients sheet', () => {
  const make = (over: Partial<ClientSheetDeps> = {}) => {
    const log: unknown[] = [];
    const svc = makeClientSheetService({
      getClient: async (id) => ({ id, business_name: 'Example Traders', pan: 'AAAAA0000A', city: 'Coimbatore', primary_contact_email: null }), listColumns: async () => [column({ scope: 'client_year', kind: 'amount', name: 'Turnover' }), column({ id: COL2, scope: 'client', name: 'Risk' })],
      listValues: async () => [], listPeopleIds: async () => ['u1'], update: async (_i, f) => { log.push(f); }, saveValue: async (_c, _k, fy, v) => { log.push([fy, v]); }, audit: async (_c, _b, d) => { log.push(d.fields); }, ...over,
    });
    return { svc, log };
  };
  it('never takes a name, group, PAN or GSTIN', async () => {
    assert.ok(!Object.values(CLIENT_FIELD).some((f) => ['business_name', 'group_id', 'pan', 'gstin'].includes(f)));
    assert.ok(clientColumns([], [], true, []).filter((c) => ['client', 'group', 'pan', 'gstin'].includes(c.id)).every((c) => c.locked));
    const { svc, log } = make();
    const [r] = await svc.saveRows({ id: 'me' }, [{ id: 'c1', edits: [e('client', null, 'Other'), e('pan', null, 'BBBBB0000B')] }]);
    assert.equal(r.problems.length, 2); assert.deepEqual(log, []);
  });
  it('writes only the fields that changed, and records them', async () => {
    const { svc, log } = make();
    const [r] = await svc.saveRows({ id: 'me' }, [{ id: 'c1', edits: [e('city', 'Coimbatore', 'Erode'), e('email', null, 'not an email'), e(ownId({ id: COL }, 'FY2026-27'), null, 100)] }]);
    assert.deepEqual(log, [{ city: 'Erode' }, ['FY2026-27', '100'], ['city', 'Turnover FY2026-27']]);
    assert.deepEqual(r.problems.map((p) => p.columnId), ['email']);
  });
  it('keeps yearly values with their year', async () => {
    const { svc } = make();
    const [r] = await svc.saveRows({ id: 'me' }, [{ id: 'c1', edits: [e(ownId({ id: COL }), null, 5), e(ownId({ id: COL2 }, 'FY2026-27'), null, 'x')] }]);
    assert.equal(r.problems.length, 2);
    assert.deepEqual(sheetYears('2026-12-25'), ['FY2026-27', 'FY2025-26']);
    assert.deepEqual(sheetYears('2026-03-31'), ['FY2025-26', 'FY2024-25']);
    const rows = buildClientRows([{ id: 'c1', business_name: 'A', client_groups: null }], [{ client_id: 'c1', column_id: COL, fy: 'FY2026-27', value: '12.5' }], [column({ scope: 'client_year', kind: 'amount' })]);
    assert.equal(rows[0].values[ownId({ id: COL }, 'FY2026-27')], 12.5);
  });
});

it('the sheet services keep the rules the task page has', () => {
  const src = readFileSync('lib/services/task-sheet-service.ts', 'utf8');
  assert.match(src, /canEditTaskFields\(/);
  assert.match(readFileSync('lib/services/task-sheet-wired.ts', 'utf8'), /transitionTaskStatus\(/);
});
