import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cleanValue, columnState, conditionHolds, dependentSigned, jobYear, missingFor, newColumnItem, newStage, stageState, trackerItemsSchema, trackerProblems, unfinishedReason, waitsFor, type Job, type StageItem, type TrackerColumn, type TrackerItem } from '@/lib/services/tracker-rules';

const id = (n: number) => `11111111-1111-4111-8111-${String(n).padStart(12, '0')}`;
const [PREP, CHECK, AUDIT, FILED] = [1, 2, 3, 4].map(id);
const [TURN, ARN, READY] = [11, 12, 13].map(id);
const [ANU, RAVI, BOSS] = [21, 22, 23].map(id);
const col = (cid: string, name: string, kind: TrackerColumn['kind'], options: string[] = []): TrackerColumn => ({ id: cid, name, kind, options, scope: 'job', task_field: null, is_archived: false });
const columns = [col(TURN, 'Turnover', 'amount'), col(ARN, 'ARN', 'reference'), col(READY, 'Data', 'choice', ['Received', 'Password needed'])];
const names = { columns: new Map(columns.map((c) => [c.id, c])), people: { [ANU]: 'Anu', [RAVI]: 'Ravi' } };
const stage = (sid: string, name: string, more: Partial<StageItem> = {}): StageItem => ({ ...newStage(sid, name), ...more });

const items: TrackerItem[] = [
  newColumnItem(TURN), newColumnItem(ARN), newColumnItem(READY),
  stage(PREP, 'Prepared'),
  stage(CHECK, 'Checked', { after: PREP, notSameAs: PREP, people: [RAVI, ANU] }),
  stage(AUDIT, 'Reconciled', { after: CHECK, onlyIf: { columnId: TURN, op: 'above', value: '50000000' } }),
  stage(FILED, 'Filed', { after: AUDIT, requires: [ARN] }),
];
const at = (sid: string) => items.find((i): i is StageItem => i.type === 'stage' && i.id === sid)!;
const by = (who: string) => ({ by: who, byName: null, at: '2026-12-01' });
const job = (signed: Job['signed'] = {}, values: Job['values'] = {}): Job => ({ signed, values });
const state = (sid: string, j: Job, who = ANU, isAdmin = false) => stageState(at(sid), items, j, { id: who, isAdmin }, names);

describe('tracker stages', () => {
  it('open in order', () => {
    assert.equal(state(PREP, job()).state, 'ready');
    assert.deepEqual(state(CHECK, job()), { state: 'waiting', why: 'After Prepared' });
  });
  it('the second look must be by somebody else, admins included', () => {
    const j = job({ [PREP]: by(ANU) });
    assert.equal(state(CHECK, j, ANU).state, 'others');
    assert.equal(state(CHECK, j, ANU, true).state, 'others');
    assert.equal(state(CHECK, j, RAVI).state, 'ready');
  });
  it('chosen people only, with admins allowed to step in', () => {
    const j = job({ [PREP]: by(ANU) });
    assert.deepEqual(state(CHECK, j, BOSS), { state: 'others', people: [RAVI, ANU], why: 'For Ravi, Anu' });
    assert.equal(state(CHECK, j, BOSS, true).state, 'ready');
  });
  it('a condition on a blank value asks for the value instead of guessing', () => {
    const j = job({ [PREP]: by(ANU), [CHECK]: by(RAVI) });
    assert.deepEqual(state(AUDIT, j), { state: 'waiting', why: 'Fill in Turnover first' });
    assert.equal(state(AUDIT, { ...j, values: { [TURN]: '50000000' } }).state, 'not_needed');
    assert.equal(state(AUDIT, { ...j, values: { [TURN]: '50000001' } }).state, 'ready');
  });
  it('a stage that does not apply is passed over, back to the one before it', () => {
    const small = { [TURN]: '100' };
    assert.deepEqual(state(FILED, job({ [PREP]: by(ANU) }, small)), { state: 'waiting', why: 'After Checked' });
    assert.deepEqual(state(FILED, job({ [PREP]: by(ANU), [CHECK]: by(RAVI) }, small)), { state: 'ready', missing: [ARN] });
    assert.deepEqual(missingFor(at(FILED), items, job({}, { ...small, [ARN]: 'AA1' })), []);
  });
  it('the task finishes only when every stage that applies is signed', () => {
    const both = { [PREP]: by(ANU), [CHECK]: by(RAVI), [FILED]: by(ANU) };
    assert.match(unfinishedReason(items, job(both), names)!, /Fill in Turnover first/);
    assert.equal(unfinishedReason(items, job(both, { [TURN]: '100' }), names), null);
    assert.equal(unfinishedReason(items, job(both, { [TURN]: '90000000' }), names), 'Not signed off yet: Reconciled');
  });
  it('an earlier stage stays signed while a later one depends on it', () => {
    assert.equal(dependentSigned(PREP, items, job({ [PREP]: by(ANU), [CHECK]: by(RAVI) }))?.name, 'Checked');
    assert.equal(dependentSigned(PREP, items, job({ [PREP]: by(ANU) })), null);
  });
  it('knows whose turn it is', () => {
    const j = job({ [PREP]: by(ANU) });
    assert.equal(waitsFor(at(CHECK), items, j, { id: RAVI, isAdmin: false }, [ANU], names), true);
    assert.equal(waitsFor(at(CHECK), items, j, { id: BOSS, isAdmin: true }, [ANU], names), false, 'an admin who may step in is not being waited for');
    assert.equal(waitsFor(at(PREP), items, job(), { id: RAVI, isAdmin: false }, [ANU, RAVI], names), true, 'it waits for everyone on the task, not only the main person');
    assert.equal(waitsFor(at(PREP), items, job(), { id: ANU, isAdmin: false }, [ANU], names), true);
  });
});

describe('tracker columns', () => {
  it('cleans what is typed and refuses the wrong kind', () => {
    assert.deepEqual(cleanValue(columns[0], ' ₹ 5,00,000 '), { ok: true, value: '500000' });
    assert.equal(cleanValue(columns[0], 'five').ok, false);
    assert.equal(cleanValue(columns[2], 'Maybe').ok, false);
    assert.equal(cleanValue({ name: 'D', kind: 'date', options: [] }, '2026-02-30').ok, false);
    assert.deepEqual(cleanValue(columns[0], ''), { ok: true, value: '' });
  });
  it('a filled column stays open for correction even if its condition no longer holds', () => {
    const c = { ...newColumnItem(ARN), onlyIf: { columnId: READY, op: 'is' as const, value: 'Received' } };
    const v = { id: ANU, isAdmin: false };
    assert.equal(columnState(c, job({}, { [READY]: 'Password needed' }), v, names).state, 'not_needed');
    assert.equal(columnState(c, job({}, { [READY]: 'Password needed', [ARN]: 'x' }), v, names).state, 'open');
    assert.equal(columnState({ ...c, onlyIf: null, people: [RAVI] }, job(), v, names).state, 'locked');
  });
  it('a yearly fact belongs to the year of the period, not of the filing date', () => {
    assert.equal(jobYear({ period_key: '2027-02' }), 'FY2026-27');
    assert.equal(jobYear({ period_key: 'FY2025-26', due_date: '2026-12-31' }), 'FY2025-26');
    assert.equal(jobYear({ period_key: 'FY2025-26-Q4' }), 'FY2025-26');
    assert.equal(jobYear({ due_date: '2026-03-31' }), 'FY2025-26');
    assert.equal(jobYear({}), '');
  });
  it('conditions', () => {
    assert.equal(conditionHolds({ columnId: ARN, op: 'filled', value: '' }, {}), 'no');
    assert.equal(conditionHolds({ columnId: READY, op: 'is', value: 'received' }, { [READY]: 'Received' }), 'yes');
  });
});

describe('publishing a tracker', () => {
  it('accepts a sound one', () => {
    assert.deepEqual(trackerProblems(items, columns), []);
    assert.equal(trackerItemsSchema.safeParse(items).success, true);
  });
  const bad = (change: (i: TrackerItem[]) => TrackerItem[]) => trackerProblems(change(items), columns).join(' | ');
  it('refuses stages that wait for each other', () => {
    assert.match(bad((x) => x.map((i) => (i.type === 'stage' && i.id === PREP ? { ...i, after: FILED } : i))), /circle/);
  });
  it('refuses rules that point at something removed', () => {
    assert.match(bad((x) => x.map((i) => (i.type === 'column' && i.columnId === TURN ? { ...i, hidden: true } : i))), /Reconciled: the column its condition reads/);
    assert.match(bad((x) => x.map((i) => (i.type === 'stage' && i.id === CHECK ? { ...i, hidden: true } : i))), /Reconciled: the stage it comes after/);
    assert.match(bad((x) => x.map((i) => (i.type === 'column' && i.columnId === ARN ? { ...i, hidden: true } : i))), /Filed: a column it needs/);
  });
  it('refuses a comparison that can never be true', () => {
    assert.match(bad((x) => x.map((i) => (i.type === 'stage' && i.id === AUDIT ? { ...i, onlyIf: { columnId: ARN, op: 'above', value: '5' } } : i))), /amount column/);
    assert.match(bad((x) => x.map((i) => (i.type === 'column' && i.columnId === READY ? { ...i, waitingWhen: 'Gone' } : i))), /not one of its choices/);
  });
});
