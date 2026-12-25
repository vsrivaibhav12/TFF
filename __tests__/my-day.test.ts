import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMyDay } from '../lib/services/my-day';

const task = (id: string, due_date: string | null, status = 'pending', client = 'c1') => ({ id, title: id, status, due_date, client_id: client, clients: [{ id: client, business_name: 'Acme' }] });
const bill = (reference: string, over: Record<string, unknown> = {}): any => ({ ledgerGuid: 'L', reference, status: 'open', assignedTo: 'me', stage: 'not_sent', clientId: 'c1', clientName: 'Acme', openAmount: 5, promiseMissed: false, followUpState: 'today', nextFollowUpDate: '2026-12-22', ...over });
const base = { userId: 'me', todayIso: '2026-12-22', tasks: [], bills: [], approvals: 0 };

test('tasks due within a week, earliest first; undated, later and finished ones are left out', () => {
  const d = buildMyDay({ ...base, tasks: [task('soon', '2026-12-23'), task('late', '2026-12-19'), task('far', '2026-12-30'), task('none', null), task('done', '2026-12-20', 'completed'), task('today', '2026-12-22')] });
  assert.deepEqual(d.clients[0].tasks.map((t) => [t.id, t.when, t.late]), [['late', '3 days late', true], ['today', 'due today', false], ['soon', 'due tomorrow', false]]);
  assert.equal(d.clients[0].tasks[0].client, 'Acme');
});
test('one client, one sitting: tasks and bills together, matched by id and never by name', () => {
  const d = buildMyDay({ ...base, tasks: [task('t', '2026-12-23'), task('other', '2026-12-24', 'pending', 'c2')], bills: [bill('A'), bill('B', { openAmount: 7.25 })] });
  assert.deepEqual(d.clients.map((c) => [c.clientId, c.tasks.length, c.bills.length, c.open]), [['c1', 1, 2, 12.25], ['c2', 1, 0, 0]]);
  assert.deepEqual([d.clientCount, d.taskCount, d.billCount], [2, 2, 2]);
});
test('my own due bills, missed promises first; bills nobody holds are kept apart and other people\'s are not shown', () => {
  const d = buildMyDay({ ...base, bills: [bill('A'), bill('B', { promiseMissed: true, followUpState: 'none', stage: 'promised' }), bill('C', { assignedTo: 'other' }), bill('D', { assignedTo: null }), bill('G', { assignedTo: null, clientId: 'c2', openAmount: 90 }), bill('E', { followUpState: 'later' }), bill('F', { status: 'cleared' })] });
  assert.deepEqual(d.clients.flatMap((c) => c.bills).map((b) => [b.reference, b.when, b.sent]), [['B', 'promise missed', true], ['A', 'follow-up due today', false]]);
  assert.deepEqual(d.pickUp.map((c) => [c.clientId, c.open]), [['c2', 90], ['c1', 5]]);
  assert.deepEqual([d.unheld, d.pickUpCount], [2, 2]);
});
test('a stuck task is marked, so Home does not offer to start it', () => {
  const d = buildMyDay({ ...base, tasks: [{ ...task('s', '2026-12-22'), is_stuck: true }, task('t', '2026-12-22')] });
  assert.deepEqual(d.clients[0].tasks.map((t) => t.stuck), [true, false]);
});
test('the list of clients is short but the count is complete', () => {
  const d = buildMyDay({ ...base, limit: 5, tasks: Array.from({ length: 9 }, (_, i) => task(`t${i}`, '2026-12-22', 'pending', `c${i}`)) });
  assert.deepEqual([d.clients.length, d.clientCount, d.taskCount], [5, 9, 9]);
});
