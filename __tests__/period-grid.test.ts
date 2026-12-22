import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildGrid, columnProgress, gridColumns, needsAction, taskPeriodKey, trackingStart } from '../lib/services/period-grid';

const TODAY = '2026-12-22';

test('a year of months runs April to March with this month marked', () => {
  const c = gridColumns('monthly', 2026, TODAY);
  assert.equal(c.length, 12);
  assert.deepEqual([c[0].key, c[8].key, c[9].key, c[11].key], ['2026-04', '2026-12', '2027-01', '2027-03']);
  assert.deepEqual(c.filter((x) => x.current).map((x) => x.key), ['2026-12']);
  assert.deepEqual([c[7].ended, c[8].ended], [true, false]);
  assert.deepEqual(gridColumns('quarterly', 2026, TODAY).map((x) => x.label), ['Q1', 'Q2', 'Q3', 'Q4']);
  assert.equal(gridColumns('yearly', 2026, TODAY).length, 5);
});

test('each cell says what is true for that client and period', () => {
  const columns = gridColumns('monthly', 2026, TODAY);
  const t = (id: string, periodKey: string, status: string, dueDate: string, isStuck = false) => ({ id, clientId: 'a', periodKey, status, isStuck, dueDate, owner: null });
  const rows = buildGrid({
    columns, todayIso: TODAY, firstKey: '2026-06',
    clients: [{ id: 'a', name: 'A', group: null }, { id: 'q', name: 'Quarterly filer', group: null }],
    needs: (id) => id === 'a',
    tasks: [t('1', '2026-06', 'completed', '2026-07-11'), t('2', '2026-07', 'in_progress', '2026-08-11'), t('3', '2026-08', 'pending', '2027-01-01'), t('4', '2026-08', 'completed', '2026-09-11'), t('5', '2026-09', 'pending', '2027-01-01', true)],
  });
  const s = rows[0].cells.map((c) => c.status);
  assert.deepEqual(s.slice(0, 9), ['none', 'none', 'done', 'overdue', 'not_started', 'stuck', 'missing', 'missing', 'later']);
  assert.equal(rows[0].cells[4].taskId, '3');
  assert.ok(rows[1].cells.every((c) => c.status === 'none'));
  assert.deepEqual([needsAction(rows[0]), needsAction(rows[1])], [true, false]);
  assert.deepEqual(columnProgress(rows, 2), { done: 1, of: 1 });
  assert.equal(columnProgress(rows, 0), null);
});

test('an old task with no period is placed by its due date', () => {
  assert.deepEqual(taskPeriodKey('yearly', null, '2026-07-31'), { key: 'FY2025-26', guessed: true });
  assert.deepEqual(taskPeriodKey('yearly', '2026-03', '2026-12-31'), { key: 'FY2025-26', guessed: true });
  assert.deepEqual(taskPeriodKey('quarterly', null, '2026-10-31'), { key: 'FY2026-27-Q2', guessed: true });
  assert.deepEqual(taskPeriodKey('monthly', null, '2027-01-11'), { key: '2026-12', guessed: true });
  assert.deepEqual(taskPeriodKey('monthly', '2026-06', '2026-11-20'), { key: '2026-06', guessed: false });
  assert.equal(taskPeriodKey('monthly', null, null), null);
});

test('one stray old task does not make every client look late', () => {
  const many = (k: string, n: number) => Array.from({ length: n }, () => ({ periodKey: k }));
  assert.equal(trackingStart([...many('2026-05', 1), ...many('2026-06', 40), ...many('2026-07', 41)]), '2026-06');
  assert.equal(trackingStart([]), null);
});
