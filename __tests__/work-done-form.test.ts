import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formTimes, minutesBetween, workDoneFormSchema } from '../lib/validation/work-done-form';

const base = { work_date: '2026-12-22', start_time: '10:00', end_time: '', duration_minutes: '', note: 'Filed GSTR-1' };

test('no end time and no minutes is refused with a message, never saved as zero', () => {
  const r = workDoneFormSchema.safeParse(base);
  assert.equal(r.success, false);
  assert.deepEqual(r.error?.issues.map((i) => [i.path[0], i.message]), [['duration_minutes', 'Add an end time or the minutes']]);
});
test('minutes alone are enough, and an empty end time is not sent', () => {
  const r = workDoneFormSchema.safeParse({ ...base, duration_minutes: '30' });
  assert.equal(r.success && r.data.duration_minutes, 30);
  assert.deepEqual(formTimes(r.data!), { started_at: '2026-12-22T10:00:00+05:30', ended_at: undefined });
});
test('start and end give the minutes and both times', () => {
  assert.equal(minutesBetween('10:00', '11:15'), 75);
  assert.equal(minutesBetween('10:00', ''), 0);
  assert.equal(formTimes({ ...base, end_time: '11:15' }).ended_at, '2026-12-22T11:15:00+05:30');
});
