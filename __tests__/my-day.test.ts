import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMyDay } from '../lib/services/my-day';

const task = (id: string, due_date: string | null, status = 'pending') => ({ id, title: id, status, due_date, clients: [{ business_name: 'Acme' }] });
const bill = (reference: string, over: Record<string, unknown> = {}): any => ({ ledgerGuid: 'L', reference, status: 'open', assignedTo: 'me', stage: 'not_sent', clientName: 'Acme', openAmount: 5, promiseMissed: false, followUpState: 'today', nextFollowUpDate: '2026-12-22', ...over });
const base = { userId: 'me', todayIso: '2026-12-22', tasks: [], bills: [], approvals: 0 };

test('tasks due within a week, earliest first; undated, later and finished ones are left out', () => {
  const d = buildMyDay({ ...base, tasks: [task('soon', '2026-12-23'), task('late', '2026-12-19'), task('far', '2026-12-30'), task('none', null), task('done', '2026-12-20', 'completed'), task('today', '2026-12-22')] });
  assert.deepEqual(d.tasks.map((t) => [t.id, t.when, t.late]), [['late', '3 days late', true], ['today', 'due today', false], ['soon', 'due tomorrow', false]]);
  assert.equal(d.tasks[0].client, 'Acme');
});
test('only my own due bills, missed promises first; bills nobody holds are counted, not listed', () => {
  const d = buildMyDay({ ...base, bills: [bill('A'), bill('B', { promiseMissed: true, followUpState: 'none', stage: 'promised' }), bill('C', { assignedTo: 'other' }), bill('D', { assignedTo: null }), bill('E', { followUpState: 'later' }), bill('F', { status: 'cleared' })] });
  assert.deepEqual(d.bills.map((b) => [b.reference, b.when, b.sent]), [['B', 'promise missed', true], ['A', 'follow-up due today', false]]);
  assert.equal(d.unheld, 1);
});
test('a stuck task is marked, so Home does not offer to start it', () => {
  const d = buildMyDay({ ...base, tasks: [{ ...task('s', '2026-12-22'), is_stuck: true }, task('t', '2026-12-22')] });
  assert.deepEqual(d.tasks.map((t) => t.stuck), [true, false]);
});
test('the list is short but the count is complete', () => {
  const d = buildMyDay({ ...base, tasks: Array.from({ length: 9 }, (_, i) => task(`t${i}`, '2026-12-22')) });
  assert.deepEqual([d.tasks.length, d.taskCount], [5, 9]);
});
