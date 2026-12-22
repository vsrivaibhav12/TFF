import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clockIST, groupByDay, nextStart } from '../lib/services/work-done-days';

test('days keep their order and entries keep theirs, with a total per day', () => {
  const e = (id: string, work_date: string, duration_minutes: number) => ({ id, work_date, duration_minutes });
  const days = groupByDay([e('a', '2026-12-22', 30), e('b', '2026-12-22', 45), e('c', '2026-12-21', 10)]);
  assert.deepEqual(days.map((d) => [d.date, d.minutes, d.entries.map((x) => x.id)]), [['2026-12-22', 75, ['a', 'b']], ['2026-12-21', 10, ['c']]]);
});
test('every work done list is ordered by day, then start time, with entries without a time last', () => {
  const src = readFileSync('lib/repositories/work-done.ts', 'utf-8');
  const byDay = src.match(/\.order\('work_date'/g)?.length ?? 0;
  const full = src.match(/\.order\('work_date', \{ ascending: false \}\)\.order\('started_at', \{ ascending: true, nullsFirst: false \}\)/g)?.length ?? 0;
  assert.ok(byDay > 0);
  assert.equal(full, byDay);
});
test('the next entry starts where the last one ended, else at check-in, else nine', () => {
  const at = (t: string | null) => ({ started_at: null, ended_at: t, duration_minutes: 10 });
  assert.equal(nextStart([{ started_at: '2026-12-22T04:30:00+00:00', ended_at: null, duration_minutes: 45 }], null), '10:45');
  assert.equal(nextStart([at('2026-12-22T05:45:00+00:00'), at('2026-12-22T04:30:00+00:00'), at(null)], '2026-12-22T04:00:00'), '11:15');
  assert.equal(nextStart([at(null)], '2026-12-22T04:16:00.000'), '09:46');
  assert.equal(nextStart([], null), '09:00');
  assert.equal(clockIST(new Date('2026-12-22T20:00:00Z')), '01:30');
});
