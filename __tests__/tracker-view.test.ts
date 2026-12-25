import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { copyItems, describe as rulesOf, moveItem, removeItem, startFromChecklist } from '@/lib/services/tracker-draft';
import { itemKey, newColumnItem, newStage, trackerProblems, type Job, type StageItem, type TrackerColumn, type TrackerItem } from '@/lib/services/tracker-rules';
import { buildRow, filterRows, inPeriod, sortRows, stageCounts, trackerPeriods, type TaskFacts } from '@/lib/services/tracker-view';
import { trackerColumns, trackerRows } from '@/lib/services/tracker-sheet';
import { buildDeadlinePlan } from '@/lib/services/deadline-plan';

const id = (n: number) => `11111111-1111-4111-8111-${String(n).padStart(12, '0')}`;
const [PREP, FILED, FEE, ANU, RAVI] = [1, 2, 11, 21, 22].map(id);
const columns = new Map<string, TrackerColumn>([[FEE, { id: FEE, name: 'Fee', kind: 'amount', scope: 'job', options: [], task_field: null, is_archived: false }]]);
const items: TrackerItem[] = [newStage(PREP, 'Prepared'), { ...newStage(FILED, 'Filed'), after: PREP, people: [RAVI] }, newColumnItem(FEE)];
const people = { [ANU]: 'Anu', [RAVI]: 'Ravi' };
const task = (n: number, more: Partial<TaskFacts> = {}): TaskFacts => ({ id: id(100 + n), title: 'T', status: 'in_progress', client_id: id(200 + n), assigned_to: ANU, due_date: '2026-12-31', target_date: null, tracker_note: null, is_billable: false, is_blocked_on_client: false, bill_reference: null, bill_amount: null, clients: { business_name: `Client ${n}`, pan: `ABCDE000${n}F` }, ...more });
const row = (t: TaskFacts, job: Job, viewer = ANU) => buildRow(t, job, items, columns, people, { id: viewer, isAdmin: false }, '2026-12-23');
const none: Job = { signed: {}, values: {} };
const prepared: Job = { signed: { [PREP]: { by: ANU, byName: 'Anu', at: '2026-12-20T20:00:00Z' } }, values: { [FEE]: '5000' } };

describe('tracker rows', () => {
  it('late goes by the target date when there is one', () => {
    assert.equal(row(task(1), none).late, false);
    assert.equal(row(task(1, { target_date: '2026-12-20' }), none).late, true);
    assert.equal(row(task(1, { target_date: '2026-12-20', status: 'completed' }), none).late, false);
  });
  it('views and filters', () => {
    const rows = [row(task(1), none), row(task(2, { assigned_to: null }), prepared), row(task(3, { status: 'completed' }), prepared)];
    assert.deepEqual(filterRows(rows, { view: 'open' }).map((r) => r.client), ['Client 1', 'Client 2']);
    assert.deepEqual(filterRows(rows, { view: 'all', person: 'none' }).map((r) => r.client), ['Client 2']);
    assert.deepEqual(filterRows(rows, { view: 'open', stage: FILED }).map((r) => r.client), ['Client 2']);
    assert.deepEqual(filterRows(rows, { view: 'all', q: 'abcde0001f' }).map((r) => r.client), ['Client 1']);
    assert.deepEqual(filterRows(rows, { view: 'mine' }).map((r) => r.client), ['Client 1'], 'Prepared is for the person on the task');
    assert.equal(row(task(2), prepared, RAVI).mine, true, 'Filed names Ravi');
    assert.deepEqual(stageCounts(rows, items), { [PREP]: { signed: 2, needed: 3 }, [FILED]: { signed: 0, needed: 3 } });
  });
  it('sorts by the date that matters, finished work last', () => {
    const rows = [row(task(1, { status: 'completed', due_date: '2026-01-01' }), none), row(task(2), none), row(task(3, { target_date: '2026-12-24' }), none)];
    assert.deepEqual(sortRows(rows).map((r) => r.client), ['Client 3', 'Client 2', 'Client 1']);
  });
  it('shows the same on the sheet, with the date the person saw in India', () => {
    const [r] = trackerRows([row(task(1), prepared)], items, columns, { fill: true, sign: true }, false);
    const cols = trackerColumns(items, columns, [], { fill: true, sign: true });
    const at = (label: string) => r.values[cols.find((c) => c.label === label)!.id];
    assert.equal(at('Fee'), 5000);
    assert.match(String(at('Prepared')), /^Anu, .*21/);
    assert.doesNotMatch(String(at('Filed')), /^Anu/);
  });
});

describe('tracker periods', () => {
  it('offers both kinds for a GST service', () => {
    const p = trackerPeriods('gst_frequency', '2026-12-23');
    assert.deepEqual(p.types, ['monthly', 'quarterly']);
    assert.equal(p.start, '2026-11');
  });
  it('places a task by its own period, and an older one by its due date', () => {
    const t = ['monthly', 'quarterly'] as const;
    assert.equal(inPeriod({ period_key: 'FY2026-27-Q2', due_date: '2026-10-22' }, '2026-09', [...t]), false, 'a quarterly task is not also a monthly one');
    assert.equal(inPeriod({ period_key: null, due_date: '2026-12-11' }, '2026-11', [...t]), true);
    assert.equal(inPeriod({ period_key: 'FY2025-26', due_date: null }, 'FY2025-26', ['yearly']), true);
  });
});

describe('designing a tracker', () => {
  let n = 500;
  const next = () => id((n += 1));
  it('starts from the checklist and remembers where each stage came from', () => {
    const s = startFromChecklist([{ id: id(31), title: 'Data received' }, { id: id(32), title: 'data received ' }, { id: id(33), title: 'Filed' }], next) as StageItem[];
    assert.deepEqual(s.map((x) => [x.name, x.templateStepId]), [['Data received', id(31)], ['Filed', id(33)]]);
  });
  it('a copy has stages of its own that still point at each other', () => {
    const c = copyItems(items, next) as StageItem[];
    assert.notEqual(c[0].id, PREP);
    assert.equal(c[1].after, c[0].id);
    assert.deepEqual(trackerProblems(c, [...columns.values()]), []);
  });
  it('hides what tasks may carry, and drops what was never published', () => {
    assert.equal(removeItem(items, PREP, new Set([PREP])).find((i) => itemKey(i) === PREP)?.hidden, true);
    assert.equal(removeItem(items, PREP, new Set()).length, 2);
    assert.equal(removeItem([newStage(PREP, 'A', id(31))], PREP, new Set())[0].hidden, true, 'a checklist step is on open tasks already');
  });
  it('a stage without a name stops publishing', () => {
    assert.deepEqual(trackerProblems([newStage(PREP, ' ')], []), ['A stage has no name']);
  });
  it('moves an item and says its rules in words', () => {
    assert.deepEqual(moveItem(items, FEE, PREP).map(itemKey), [FEE, PREP, FILED]);
    assert.deepEqual(rulesOf(items[1], items, () => 'Fee', (p) => people[p]), ['Only Ravi', 'After Prepared']);
  });
});

describe('clients who do not need a service', () => {
  it('get no task from the deadline screens or the nightly job, but one that exists is left alone', () => {
    const c = { business_name: 'A', group_name: null, default_assignee_id: null, gst_filing_frequency: null, profile: null, not_needed_reason: 'Files it themselves' };
    const r = buildDeadlinePlan({ subService: { id: id(9), code: 'X', name: 'X', frequency: 'annually', period_type: 'yearly', due_day_of_month: null, due_day_of_quarter: null, due_month: null } as never, periodKey: 'FY2025-26', clients: [{ ...c, client_id: '1', existing_task_id: null }, { ...c, client_id: '2', existing_task_id: 't' }] });
    assert.ok(r.ok);
    assert.deepEqual(r.plan.clients.map((x) => x.status), ['not_applicable', 'exists']);
  });
});

describe('one set of rules', () => {
  it('the task checklist and the completion gate use the tracker rules too', () => {
    assert.match(readFileSync('lib/actions/task-steps.ts', 'utf8'), /tracker_stage_id[\s\S]*signStage/);
    assert.match(readFileSync('lib/services/task-service.ts', 'utf8'), /trackerHoldsBack\(task\)/);
  });
});
